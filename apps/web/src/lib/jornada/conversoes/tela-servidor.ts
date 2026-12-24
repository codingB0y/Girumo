import "server-only";

import { z } from "zod";

import { opcoesDePixel, type CampanhaComMetadata } from "@/lib/bling/eventos-meta";
import { GRAPH_API_VERSION } from "@/lib/campaigns/meta-capi";
import { ErroGoogleAds, pesquisar } from "@/lib/google-ads/api";
import { tokenDaLoja } from "@/lib/google-ads/token";
import { listCampaignGroups } from "@/lib/stores/campaign-groups";
import { conexaoDaLoja } from "@/lib/stores/googleads-conexoes";
import { conversoesDaLoja } from "@/lib/stores/jornada-conversoes";
import { linhasDaTela, ultimoErroDoEnvio } from "@/lib/stores/jornada-conversoes-tela";

import { pixelDaLoja } from "./enviar";
import { fraseDoProblema, resumirLinhas, type OpcoesDasConversoes, type ResumoDasConversoes } from "./painel";

/** O que a tela dos avisos de venda lê: a fila, a conexão, as opções de destino e a nota que a Meta dá ao Lead. */

const DIA_MS = 24 * 3_600_000;
const TEMPO_DA_NOTA_MS = 4_000;

export const DEPS_DA_TELA = {
  agora: (): Date => new Date(),
  conversoes: conversoesDaLoja,
  conexao: conexaoDaLoja,
  linhas: linhasDaTela,
  problema: ultimoErroDoEnvio,
  campanhas: async (tenantId: string): Promise<CampanhaComMetadata[]> =>
    (await listCampaignGroups(tenantId)).map(({ id, name, metadata }) => ({ id, name, metadata })),
  fetch: ((entrada, init) => fetch(entrada, init)) as typeof fetch,
  token: (tenantId: string) => tokenDaLoja(tenantId),
  pesquisar,
};
export type DepsDaTela = typeof DEPS_DA_TELA;

const qualidade = z.object({
  web: z.array(z.object({ event_name: z.string(), event_match_quality: z.object({ composite_score: z.number().min(0).max(10) }).optional() })),
});

/** A nota de identificação do Lead no pixel. Qualquer falha é `null`; o token vai no cabeçalho, e nada é escrito no log. */
export async function notaDaMeta(pixelId: string, token: string, pedir: typeof fetch): Promise<number | null> {
  try {
    const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/dataset_quality?dataset_id=${encodeURIComponent(pixelId)}&fields=web{event_name,event_match_quality{composite_score}}`;
    const r = await pedir(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TEMPO_DA_NOTA_MS) });
    if (!r.ok) return null;
    const lido = qualidade.safeParse(await r.json());
    return lido.success ? (lido.data.web.find((e) => e.event_name === "Lead")?.event_match_quality?.composite_score ?? null) : null;
  } catch {
    return null;
  }
}

export async function resumoDasConversoes(tenantId: string, deps: DepsDaTela = DEPS_DA_TELA): Promise<ResumoDasConversoes> {
  const desde = new Date(deps.agora().getTime() - 7 * DIA_MS);
  const [conversoes, conexao, { linhas, parcial }, erro] = await Promise.all([
    deps.conversoes(tenantId), deps.conexao(tenantId), deps.linhas(tenantId, desde), deps.problema(tenantId),
  ]);
  let nota: number | null = null;
  if (conversoes) {
    // A nota é um extra: sem as campanhas, a tela sai sem ela.
    const pixel = pixelDaLoja(await deps.campanhas(tenantId).catch(() => []), conversoes, null);
    if (pixel) nota = await notaDaMeta(pixel.pixelId, pixel.token, deps.fetch);
  }
  return {
    google: { conexao: conexao?.status ?? "sem_conexao", temConta: !!conexao?.customerId },
    ligado: conversoes !== null,
    desde: desde.toISOString(),
    ...resumirLinhas(linhas),
    parcial,
    problema: fraseDoProblema(erro),
    notaDaMeta: nota,
  };
}

const ACOES =
  "SELECT conversion_action.id, conversion_action.name FROM conversion_action WHERE conversion_action.type = 'UPLOAD_CLICKS' AND conversion_action.status = 'ENABLED'";
const linhaDaAcao = z.object({ conversionAction: z.object({ id: z.coerce.string(), name: z.string() }) });

async function doGoogle(tenantId: string, deps: DepsDaTela): Promise<OpcoesDasConversoes["google"]> {
  const nada = (situacao: OpcoesDasConversoes["google"]["situacao"], conta: string | null = null) => ({ situacao, conta, acoes: [] });
  const conexao = await deps.conexao(tenantId);
  if (conexao?.status !== "ativa") return nada("sem_conexao");
  if (!conexao.customerId) return nada("sem_conta");
  const t = await deps.token(tenantId);
  if (!t.ok) return nada(t.motivo === "sem_conexao" || t.motivo === "reautorizar" ? "sem_conexao" : "sem_resposta", conexao.customerId);
  // A conta pode ter sido trocada entre as duas leituras: vale a do token.
  const conta = t.conexao.customerId;
  if (!conta) return nada("sem_conta");
  try {
    const linhas = await deps.pesquisar(t.token, { conta, loginConta: t.conexao.loginCustomerId, query: ACOES });
    const acoes = linhas.flatMap((l) => {
      const lida = linhaDaAcao.safeParse(l);
      return lida.success ? [{ id: lida.data.conversionAction.id, nome: lida.data.conversionAction.name }] : [];
    });
    return { situacao: "ok", conta, acoes };
  } catch (e) {
    if (e instanceof ErroGoogleAds) return nada("sem_resposta", conta);
    throw e;
  }
}

/** Para onde a loja pode mandar. O código de acesso do pixel e o de teste nunca saem. */
export async function opcoesDasConversoes(tenantId: string, deps: DepsDaTela = DEPS_DA_TELA): Promise<OpcoesDasConversoes> {
  const [campanhas, google] = await Promise.all([deps.campanhas(tenantId), doGoogle(tenantId, deps)]);
  const pixels = opcoesDePixel(campanhas).map((o) => ({
    campanhaId: o.campaignId,
    nome: campanhas.find((c) => c.id === o.campaignId)?.name ?? "",
    pixelId: o.pixelId,
    temCodigoDeTeste: o.testCode !== null,
  }));
  return { pixels, google };
}
