import "server-only";

import { recusaForaDoPlano, tamanhoQueFalta } from "@/lib/billing/fora-do-plano";
import type { TamanhoQueFalta } from "@/lib/billing/fora-do-plano-texto";

import { modeloLivre } from "./modelo-livre";

/** O tamanho que falta para a loja mexer no que este modelo põe no ar; `null` = pode. Erro de leitura lança. */
export async function faltaParaOModelo(tenantId: string, modelo: string): Promise<TamanhoQueFalta | null> {
  return modeloLivre(modelo) ? null : tamanhoQueFalta(tenantId, "full_site");
}

/** A recusa pronta, ou `null`. */
export async function recusaDoModelo(tenantId: string, modelo: string): Promise<Response | null> {
  return modeloLivre(modelo) ? null : recusaForaDoPlano(tenantId, "full_site");
}
