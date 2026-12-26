import "server-only";

import { O_QUE_FAZ, planoQueTem, type ForaDoPlano, type RecursoComTrava, type TamanhoQueFalta } from "./fora-do-plano-texto";
import { planShortLabel } from "./plan-catalog";
import { tenantHasFeature } from "./tenant-features";

/** O tamanho que falta para a loja ter o recurso; `null` = o plano dá. Erro de leitura lança. */
export async function tamanhoQueFalta(tenantId: string, recurso: RecursoComTrava): Promise<TamanhoQueFalta | null> {
  return (await tenantHasFeature(tenantId, recurso)) ? null : (planoQueTem(recurso).size as TamanhoQueFalta);
}

/** 403, e não 402: o 402 abre o paywall de quem não tem plano. */
export function respostaForaDoPlano(recurso: RecursoComTrava, size: TamanhoQueFalta): Response {
  const corpo: ForaDoPlano = {
    code: "fora_do_plano",
    size,
    error: `${O_QUE_FAZ[recurso].titulo} vem no ${planShortLabel(planoQueTem(recurso))}.`,
  };
  return Response.json(corpo, { status: 403, headers: { "cache-control": "no-store" } });
}

/** A recusa pronta, ou `null` quando o plano dá o recurso. */
export async function recusaForaDoPlano(tenantId: string, recurso: RecursoComTrava): Promise<Response | null> {
  const size = await tamanhoQueFalta(tenantId, recurso);
  return size ? respostaForaDoPlano(recurso, size) : null;
}
