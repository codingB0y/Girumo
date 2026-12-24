import "server-only";

import { sendCapiEvent, type CapiPayload } from "@/lib/campaigns/meta-capi";

import { caminhoDaLoja, insistir, motivoSemDado, obedeceAoAviso, podeMandar, type Caminho } from "./troca";

/**
 * O Lead do link de campanha (`/r/`, `/c/`) pelo servidor. Sai direto, sem fila, em toda loja: é um clique, sem cadastro nem
 * venda para ler depois. Só dentro de um `after()`: quem clicou já foi para o grupo.
 *
 * O cookie deste navegador a rota já leu, para saber se a tela leva o pixel. Aqui entra o que só o banco sabe: a pessoa disse
 * "só medir" noutro aparelho, saiu da lista ou pediu para ser esquecida (`podeMandar`, que é `podeSair`).
 */

const DEPS = { caminho: (tenantId: string): Promise<Caminho> => caminhoDaLoja(tenantId), pode: podeMandar, enviar: sendCapiEvent };
export type DepsDoLink = typeof DEPS;

export type LeadDoLink = {
  tenantId: string;
  slug: string;
  pixelId: string;
  token: string;
  payload: CapiPayload;
  /** A chave do navegador na Jornada. */
  navegador: string | null;
  /** O `?cid=` já conferido. */
  cadastroId: string | null;
};

async function pode(l: LeadDoLink, deps: DepsDoLink): Promise<boolean> {
  let caminho: Caminho | null = null;
  try {
    caminho = await insistir(() => deps.caminho(l.tenantId));
    const lido = caminho;
    return await insistir(() => deps.pode(l.tenantId, lido, { evento: "contato", plataforma: "meta", em: new Date(), navegador: l.navegador, cadastroId: l.cadastroId }));
  } catch (e) {
    console.warn(`[short-link/capi] ${l.slug}: permissão não lida: ${motivoSemDado(e)}`);
    // Sem saber do caminho, vale o cookie, que a rota já conferiu.
    return caminho === null || !obedeceAoAviso(caminho);
  }
}

/** Nunca lança. */
export async function leadDoLink(l: LeadDoLink, deps: DepsDoLink = DEPS): Promise<void> {
  if (!(await pode(l, deps))) return;
  const r = await deps.enviar({ pixelId: l.pixelId, token: l.token, payload: l.payload });
  if (!r.ok) console.warn(`[short-link/capi] ${l.slug}: ${r.error}`);
}
