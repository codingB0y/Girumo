import "server-only";

import { tamanhoQueFalta } from "@/lib/billing/fora-do-plano";
import { contasDeAnuncio } from "@/lib/stores/jornada-gasto";
import { conexaoDaMeta } from "@/lib/stores/jornada-gasto-meta";
import { listarPublicos } from "@/lib/stores/jornada-publicos";
import { lerSite } from "@/lib/stores/jornada-sites";
import { getMetaAdsEnabled } from "@/lib/stores/tenant-settings";

import { publicoNaTela, type MetaNosPublicos, type PublicosDaLoja } from "./painel";

/** Só o que está no banco: abrir a tela não chama a Zernio. */
export async function metaNosPublicos(tenantId: string): Promise<MetaNosPublicos> {
  if (!(await getMetaAdsEnabled(tenantId))) return { conexao: "nao_liberada", conta: null, contas: [] };
  const conexao = await conexaoDaMeta(tenantId);
  if (!conexao || conexao.status === "pendente") return { conexao: "sem_conexao", conta: null, contas: [] };
  const contas = (await contasDeAnuncio(tenantId)).filter((c) => c.plataforma === "meta").map((c) => ({ id: c.id, nome: c.nome }));
  const conta = contas.find((c) => c.id === conexao.contaDosPublicos) ?? null;
  // Só leitura antes de caída: conectar de novo já pede a escrita.
  return { conexao: !conexao.escreve ? "so_leitura" : conexao.status === "reautorizar" ? "reconectar" : conta ? "pronta" : "sem_conta", conta, contas };
}

/** O corpo que as rotas de públicos devolvem. */
export async function publicosDaLoja(
  tenantId: string,
  podeMudar: boolean,
  /** Para a resposta de quem já gravou um desligar, parar ou apagar: o plano ilegível só tira `foraDoPlano`. */
  { planoOpcional = false }: { planoOpcional?: boolean } = {},
): Promise<PublicosDaLoja> {
  const plano = () =>
    tamanhoQueFalta(tenantId, "audiences").catch((e: unknown) => {
      if (!planoOpcional) throw e;
      console.error(`[publicos] ${tenantId}: plano: ${(e as Error).message}`);
      return null;
    });
  const [publicos, { aviso }, meta, falta] = await Promise.all([
    listarPublicos(tenantId), lerSite(tenantId), metaNosPublicos(tenantId), plano(),
  ]);
  return {
    publicos: publicos.map((p) => publicoNaTela(p, podeMudar ? (meta.conta?.id ?? null) : null)),
    listaDeclaradaEm: aviso.declarado_em ?? null,
    termosDoGoogleEm: aviso.termos_google_em ?? null,
    termosDaMetaEm: aviso.termos_meta_em ?? null,
    // A conta de anúncios é de quem mexe na conexão, como em `/api/anuncios/meta`.
    meta: podeMudar ? meta : { ...meta, conta: null, contas: [] },
    podeMudar,
    ...(falta === "g" ? { foraDoPlano: falta } : {}),
  };
}
