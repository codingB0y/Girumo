import "server-only";

import { listarPublicos } from "@/lib/stores/jornada-publicos";
import { lerSite } from "@/lib/stores/jornada-sites";

import { publicoNaTela, type PublicosDaLoja } from "./painel";

/** O corpo que as rotas de públicos devolvem. */
export async function publicosDaLoja(tenantId: string, podeMudar: boolean): Promise<PublicosDaLoja> {
  const [publicos, { aviso }] = await Promise.all([listarPublicos(tenantId), lerSite(tenantId)]);
  return { publicos: publicos.map(publicoNaTela), listaDeclaradaEm: aviso.declarado_em ?? null, termosDoGoogleEm: aviso.termos_google_em ?? null, podeMudar };
}
