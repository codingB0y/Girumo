import "server-only";

import { colher, conversoesDaLoja, conversoesNoCache } from "@/lib/stores/jornada-conversoes";

import type { Conversoes } from "./config";
import type { Plataforma } from "./decidir";
import { esvaziarFila } from "./enviar";

/**
 * A primeira tentativa do contato bom, logo depois de a pessoa agir. Só roda dentro de um `after()`: quem está no site não
 * espera a Meta nem o Google. O que falhar aqui, e o que não passa por aqui (voltou em outro dia, venda), é do cron.
 */

/** Só o que acabou de acontecer: o que é de antes de a loja ligar fica de fora. */
const DESDE_MS = 15 * 60_000;
const PRAZO_MS = 15_000;

export const plataformasDe = (c: Conversoes): Plataforma[] => (c.google ? ["meta", "google"] : ["meta"]);

const DEPS = { conversoes: conversoesNoCache, conferir: conversoesDaLoja, colher, esvaziar: esvaziarFila };
export type DepsDaHora = typeof DEPS;

/** Nunca lança. Loja sem `conversions`: uma leitura a cada 5 minutos, e mais nada. */
export async function conversaoNaHora(tenantId: string, pessoaId: string | null, deps: DepsDaHora = DEPS): Promise<void> {
  if (!pessoaId) return;
  try {
    const conversoes = await deps.conversoes(tenantId);
    if (!conversoes) return;
    const plataformas = plataformasDe(conversoes);
    const ids = await deps.colher(tenantId, { desde: new Date(Date.now() - DESDE_MS), plataformas, semBling: false, pessoaId, limite: 10 });
    if (ids.length === 0) return;
    // Vai sair: relê sem o cache, porque a loja pode ter desligado há um minuto.
    const agora = await deps.conferir(tenantId);
    if (!agora) return;
    const fim = Date.now() + PRAZO_MS;
    await deps.esvaziar(tenantId, { conversoes: agora, plataformas: plataformasDe(agora), ids, acabou: () => Date.now() >= fim });
  } catch (e) {
    const motivo = e instanceof Error && /^[a-z_]{1,60}: [\w ç]{1,20}$/.test(e.message) ? e.message : "erro inesperado";
    console.warn(`[jornada/conversoes] loja ${tenantId}: não saiu na hora: ${motivo}`);
  }
}
