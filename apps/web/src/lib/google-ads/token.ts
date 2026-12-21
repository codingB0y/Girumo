import "server-only";

import { abrir, chaveDeIntegracoes } from "@/lib/security/secret-box";
import {
  conexaoDaLoja,
  contextoDoRefreshGoogle,
  marcarReautorizar,
  type ConexaoGoogleAds,
} from "@/lib/stores/googleads-conexoes";

import { credenciaisGoogle, ErroOAuthGoogle, renovarToken } from "./oauth";

/**
 * O access token da loja, renovado com o refresh token guardado. Fica só em memória, por loja, até 60 s antes
 * de vencer. Nunca lança e nunca escreve token.
 */

const FOLGA_MS = 60_000;

type Guardado = { selo: string; token: string; venceEm: number };

export const DEPS_DO_TOKEN = {
  credenciais: credenciaisGoogle,
  chave: chaveDeIntegracoes,
  ler: conexaoDaLoja,
  renovar: renovarToken,
  marcarReautorizar,
  agora: (): number => Date.now(),
  cache: new Map<string, Guardado>(),
};
export type DepsDoTokenDaLoja = typeof DEPS_DO_TOKEN;

export type TokenDaLoja =
  | { ok: true; token: string; conexao: ConexaoGoogleAds }
  | { ok: false; motivo: "indisponivel" | "sem_conexao" | "reautorizar" | "falhou" };

export async function tokenDaLoja(tenantId: string, deps: DepsDoTokenDaLoja = DEPS_DO_TOKEN): Promise<TokenDaLoja> {
  try {
    const credenciais = deps.credenciais();
    const chave = deps.chave();
    if (!credenciais || !chave) return { ok: false, motivo: "indisponivel" };
    const conexao = await deps.ler(tenantId);
    if (!conexao) return { ok: false, motivo: "sem_conexao" };
    if (conexao.status === "reautorizar") return { ok: false, motivo: "reautorizar" };

    // O selo entra na chave: reconectar troca o selo e o token velho não é reaproveitado.
    const guardado = deps.cache.get(tenantId);
    if (guardado && guardado.selo === conexao.refreshTokenEnc && deps.agora() < guardado.venceEm - FOLGA_MS) {
      return { ok: true, token: guardado.token, conexao };
    }

    let refresh: string;
    try {
      refresh = abrir(conexao.refreshTokenEnc, contextoDoRefreshGoogle(tenantId), chave);
    } catch {
      return await reautorizar(conexao, "selo", deps);
    }
    try {
      const novo = await deps.renovar(refresh, credenciais);
      deps.cache.set(tenantId, { selo: conexao.refreshTokenEnc, token: novo.accessToken, venceEm: novo.expiraEm.getTime() });
      return { ok: true, token: novo.accessToken, conexao };
    } catch (e) {
      if (!(e instanceof ErroOAuthGoogle)) throw e;
      if (e.tipo === "concessao_invalida") return await reautorizar(conexao, "invalid_grant", deps);
      // Credencial do app recusada é problema do Girumo: a loja não é marcada.
      console.error(`[google-ads/token] ${tenantId}: ${e.tipo}`);
      return { ok: false, motivo: e.tipo === "cliente_invalido" ? "indisponivel" : "falhou" };
    }
  } catch (e) {
    console.error(`[google-ads/token] ${tenantId}: ${e instanceof Error ? e.name : "erro"}`);
    return { ok: false, motivo: "falhou" };
  }
}

async function reautorizar(conexao: ConexaoGoogleAds, codigo: string, deps: DepsDoTokenDaLoja): Promise<TokenDaLoja> {
  const { tenantId } = conexao;
  deps.cache.delete(tenantId);
  try {
    await deps.marcarReautorizar(tenantId, codigo, conexao.refreshTokenEnc);
  } catch {
    console.error(`[google-ads/token] ${tenantId}: não marcou reautorizar`);
  }
  return { ok: false, motivo: "reautorizar" };
}
