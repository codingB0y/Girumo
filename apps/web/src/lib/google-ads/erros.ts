import "server-only";

import type { ErroGoogleAds } from "./api";
import type { CodigoDeErroDoGoogleAds, ErroDoGoogleAds } from "./contrato";
import { TEXTO_DO_ERRO_DO_GOOGLE_ADS } from "./textos";
import type { TokenDaLoja } from "./token";

/** A tradução única de "não deu" para as rotas do Google Ads: status HTTP + corpo do contrato. */

export type RecusaDoGoogleAds = { status: number; corpo: ErroDoGoogleAds };

const STATUS: Record<CodigoDeErroDoGoogleAds, number> = {
  indisponivel: 503,
  acesso_pendente: 503,
  sem_conexao: 409,
  reautorizar: 409,
  outra_pessoa: 403,
  sem_conta: 409,
  conta_invalida: 422,
  google: 502,
};

export function recusaDoGoogleAds(code: CodigoDeErroDoGoogleAds, detalhe?: string): RecusaDoGoogleAds {
  return { status: STATUS[code], corpo: { error: TEXTO_DO_ERRO_DO_GOOGLE_ADS[code], code, ...(detalhe ? { detalhe } : {}) } };
}

export function recusaDoToken(motivo: Extract<TokenDaLoja, { ok: false }>["motivo"]): RecusaDoGoogleAds {
  return recusaDoGoogleAds(motivo === "falhou" ? "google" : motivo);
}

/**
 * O erro da Google Ads API. 401 quer dizer que a autorização guardada não vale mais: a loja é marcada para
 * conectar de novo. O log leva só a loja, o tipo e o código.
 */
export async function recusaDaApi(
  e: ErroGoogleAds,
  tenantId: string,
  origem: string,
  /** Marca a conexão usada na chamada; `null` quando a falha veio antes de haver uma. */
  marcar: (() => Promise<void>) | null,
): Promise<RecusaDoGoogleAds> {
  console.error(`[${origem}] ${tenantId}: ${e.tipo} ${e.codigo ?? ""}`.trimEnd());
  if (e.tipo === "acesso_pendente") return recusaDoGoogleAds("acesso_pendente");
  if (e.tipo === "nao_autenticado") {
    try {
      await marcar?.();
    } catch {
      console.error(`[${origem}] ${tenantId}: não marcou reautorizar`);
    }
    return recusaDoGoogleAds("reautorizar");
  }
  return recusaDoGoogleAds("google", e.codigo ?? (e.status === null ? undefined : `HTTP ${e.status}`));
}
