import "server-only";

import { tokenDaLoja, type TokenDaLoja } from "@/lib/google-ads/token";
import { conexaoDaLoja, type ConexaoGoogleAds } from "@/lib/stores/googleads-conexoes";

/**
 * Qual credencial manda a conversão de um chat ao Google, num lugar só (envio e teste):
 * - a loja conectou e a conta do chat é a conta escolhida na conexão: a autorização da própria loja. Se ela
 *   não vale mais, ninguém envia no lugar (não há queda para a conta de serviço);
 * - senão: a conta de serviço do Girumo, que a loja adicionou como usuária na conta dela.
 */

export type CredencialDoGoogle =
  | { tipo: "girumo" }
  | { tipo: "loja"; token: string; loginConta: string | null; selo: string }
  | { tipo: "reautorizar" }
  | { tipo: "sem_entrada" };

export type DepsDaCredencial = {
  ler: (tenantId: string) => Promise<ConexaoGoogleAds | null>;
  token: (tenantId: string) => Promise<TokenDaLoja>;
};

const DEPS: DepsDaCredencial = { ler: conexaoDaLoja, token: (tenantId) => tokenDaLoja(tenantId) };

/** Nunca lança. */
export async function credencialDoGoogle(
  tenantId: string,
  conta: string,
  deps: DepsDaCredencial = DEPS,
): Promise<CredencialDoGoogle> {
  try {
    const conexao = await deps.ler(tenantId);
    if (!conexao || conexao.customerId !== conta) return { tipo: "girumo" };
    if (conexao.status === "reautorizar") return { tipo: "reautorizar" };
    const r = await deps.token(tenantId);
    if (r.ok) {
      // A conta pode ter sido trocada entre as duas leituras.
      if (r.conexao.customerId !== conta) return { tipo: "sem_entrada" };
      return { tipo: "loja", token: r.token, loginConta: r.conexao.loginCustomerId, selo: r.conexao.refreshTokenEnc };
    }
    if (r.motivo === "sem_conexao") return { tipo: "girumo" };
    return { tipo: r.motivo === "reautorizar" ? "reautorizar" : "sem_entrada" };
  } catch (e) {
    console.warn(`[chat/gads] ${tenantId}: credencial não lida: ${e instanceof Error ? e.name : "erro"}`);
    return { tipo: "sem_entrada" };
  }
}
