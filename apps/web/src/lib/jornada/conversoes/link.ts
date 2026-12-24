import "server-only";

import { sendCapiEvent, type CapiPayload } from "@/lib/campaigns/meta-capi";

import { caminhoSeguro, insistir, motivoSemDado, obedeceAoAviso, podeMandar, type Caminho } from "./troca";

/**
 * O Lead do link de campanha (`/r/`, `/c/`) pelo servidor. Sai direto, sem fila, em toda loja: é um clique, sem cadastro nem
 * venda para ler depois. Só dentro de um `after()`: quem clicou já foi para o grupo.
 *
 * O cookie deste navegador a rota já leu, mas ela tem prazo e pode não ter sabido do aviso: aqui se confere de novo. E entra o que
 * só o banco sabe: a pessoa disse "só medir" noutro aparelho, saiu da lista ou pediu para ser esquecida (`podeMandar`, que é `podeSair`).
 */

const DEPS = { caminho: (tenantId: string): Promise<Caminho> => caminhoSeguro(tenantId), pode: podeMandar, enviar: sendCapiEvent };
export type DepsDoLink = typeof DEPS;

export type LeadDoLink = {
  tenantId: string;
  slug: string;
  pixelId: string;
  token: string;
  payload: CapiPayload;
  /** A chave do navegador na Jornada. */
  navegador: string | null;
  /** O cookie (e o GPC) deste navegador deixam, na versão do texto? */
  podeNoCookie: (versao: number) => boolean;
  /** O que o cookie diz deste navegador, também com a Jornada desligada. */
  noCookie: { chave: string | null; soMedir: boolean };
  /** O `?cid=` já conferido, e de há pouco. */
  cadastroId: string | null;
};

async function pode(l: LeadDoLink, deps: DepsDoLink): Promise<boolean> {
  let caminho: Caminho | null = null;
  try {
    caminho = await deps.caminho(l.tenantId);
    const lido = caminho;
    const aviso = lido.loja?.aviso;
    if (aviso?.modo === "aviso" && !l.podeNoCookie(aviso.versao)) return false;
    if (lido.guardado && l.noCookie.soMedir) return false;
    const navegador = lido.guardado ? l.noCookie.chave : l.navegador;
    return await insistir(() => deps.pode(l.tenantId, lido, { evento: "contato", plataforma: "meta", em: new Date(), navegador, cadastroId: l.cadastroId }));
  } catch (e) {
    console.warn(`[short-link/capi] ${l.slug}: permissão não lida: ${motivoSemDado(e)}`);
    // Loja sem aviso e fora da fila: não saber não muda o que sempre saiu. Sem saber nem isso, nada sai.
    return caminho !== null && !obedeceAoAviso(caminho);
  }
}

/** Nunca lança. */
export async function leadDoLink(l: LeadDoLink, deps: DepsDoLink = DEPS): Promise<void> {
  if (!(await pode(l, deps))) return;
  const r = await deps.enviar({ pixelId: l.pixelId, token: l.token, payload: l.payload });
  if (!r.ok) console.warn(`[short-link/capi] ${l.slug}: ${r.error}`);
}
