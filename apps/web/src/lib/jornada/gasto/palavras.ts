import "server-only";

import { z } from "zod";

import { dayBR } from "@/lib/date-br";
import { ErroGoogleAds, pesquisar } from "@/lib/google-ads/api";
import { tokenDaLoja, type TokenDaLoja } from "@/lib/google-ads/token";
import { semContato } from "@/lib/jornada/sem-contato";
import type { ContextoDaTarefa, ResultadoDaTarefa, Tarefa } from "@/lib/jornada/vendas/rodada";
import { dataValida } from "@/lib/resultados/periodo-anuncios";
import { marcarReautorizar } from "@/lib/stores/googleads-conexoes";
import { marcarConta, palavrasDosCliques } from "@/lib/stores/jornada-gasto";
import {
  cliquesRecentes, ESPERA_DO_CLIQUE_MS, gravarCliques, preencherPalavras, trocarDias, type Clique,
} from "@/lib/stores/jornada-palavras";

import { abrir, consultar, id, inteiro, RECONECTAR, registrar, type Aberta } from "./google";
import { diasDeCliques, fatias, lerEstado } from "./ritmo";

/**
 * Tarefa `google_palavras`: a palavra comprada de cada clique (um dia por consulta) e o custo por palavra e por termo
 * pesquisado, nas mesmas fatias do gasto. O custo vai sem imposto. Erro daqui não marca a conta como `erro`: o gasto,
 * que é de outra tarefa, segue valendo. Nada do Google vai para log ou tela.
 */

/** O formato que `motivoSemDado` deixa passar para a tela. */
const semCodigo = () => new Error("google_palavras: sem código");

export const DEPS = {
  token: tokenDaLoja as (tenantId: string) => Promise<TokenDaLoja>,
  pesquisar, marcarReautorizar, marcarConta, cliquesRecentes, palavrasDosCliques, gravarCliques, preencherPalavras, trocarDias,
};
export type DepsDasPalavras = typeof DEPS;

const dia = z.string().refine(dataValida);
const comId = z.object({ id });
const linhaDoClique = z.object({
  clickView: z.object({
    gclid: z.string(),
    adGroupAd: z.string().optional(),
    keywordInfo: z.object({ text: z.string().optional(), matchType: z.string().optional() }).optional(),
  }),
  campaign: comId.optional(),
  adGroup: comId.optional(),
  segments: z.object({ date: dia }),
});
const doDia = z.object({
  segments: z.object({ date: dia }),
  campaign: comId,
  adGroup: comId,
  metrics: z.object({ costMicros: inteiro, impressions: inteiro, clicks: inteiro }).optional(),
});
const linhaDaPalavra = doDia.extend({ adGroupCriterion: z.object({ keyword: z.object({ text: z.string(), matchType: z.string() }) }) });
const linhaDoTermo = doDia.extend({ searchTermView: z.object({ searchTerm: z.string().optional() }) });

const NUMEROS = "metrics.cost_micros, metrics.impressions, metrics.clicks";
const CLIQUES =
  "SELECT click_view.gclid, click_view.ad_group_ad, click_view.keyword_info.text, click_view.keyword_info.match_type, " +
  "campaign.id, ad_group.id, segments.date FROM click_view WHERE segments.date = ";
const PALAVRAS =
  "SELECT segments.date, campaign.id, ad_group.id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, " +
  `${NUMEROS} FROM keyword_view WHERE segments.date BETWEEN `;
const TERMOS = `SELECT segments.date, campaign.id, ad_group.id, search_term_view.search_term, ${NUMEROS} FROM search_term_view WHERE segments.date BETWEEN `;

async function lerCliques(deps: DepsDasPalavras, a: Aberta, conta: string, data: string): Promise<Clique[]> {
  if (!dataValida(data)) throw semCodigo();
  const linhas = await consultar(deps, a, conta, linhaDoClique, `${CLIQUES}'${data}'`);
  return linhas.map(({ clickView, campaign, adGroup, segments }) => ({
    gclid: clickView.gclid,
    dia: segments.date,
    campanhaId: campaign?.id ?? null,
    conjuntoId: adGroup?.id ?? null,
    // "customers/…/adGroupAds/<conjunto>~<anúncio>"
    anuncioId: clickView.adGroupAd?.split("~")[1] ?? null,
    palavra: clickView.keywordInfo?.text || null,
    correspondencia: clickView.keywordInfo?.text ? (clickView.keywordInfo.matchType ?? null) : null,
  }));
}

/** Uma linha por chave, somando em micros e arredondando só no fim. Linha toda zerada sai. */
function somar<C extends object>(linhas: { chave: C; metrics?: z.output<typeof doDia>["metrics"] }[]) {
  const grupos = new Map<string, { chave: C; micros: number; impressoes: number; cliques: number }>();
  for (const { chave, metrics } of linhas) {
    const k = JSON.stringify(chave);
    const g = grupos.get(k) ?? { chave, micros: 0, impressoes: 0, cliques: 0 };
    g.micros += metrics?.costMicros ?? 0;
    g.impressoes += metrics?.impressions ?? 0;
    g.cliques += metrics?.clicks ?? 0;
    grupos.set(k, g);
  }
  return [...grupos.values()]
    .filter((g) => g.micros !== 0 || g.impressoes !== 0 || g.cliques !== 0)
    .map(({ chave, micros, impressoes, cliques }) => ({ ...chave, custo: Math.round(micros / 10_000) / 100, impressoes, cliques }));
}

const onde = (l: z.output<typeof doDia>) => ({ dia: l.segments.date, campanhaId: l.campaign.id, conjuntoId: l.adGroup.id });

async function lerCustos(deps: DepsDasPalavras, a: Aberta, conta: string, de: string, ate: string) {
  if (!dataValida(de) || !dataValida(ate)) throw semCodigo();
  const nosDias = `'${de}' AND '${ate}'`;
  const palavras = await consultar(deps, a, conta, linhaDaPalavra, PALAVRAS + nosDias);
  const termos = await consultar(deps, a, conta, linhaDoTermo, `${TERMOS}${nosDias} AND metrics.clicks > 0`);
  return {
    palavras: somar(palavras.map((l) => ({
      chave: { ...onde(l), palavra: l.adGroupCriterion.keyword.text, correspondencia: l.adGroupCriterion.keyword.matchType },
      metrics: l.metrics,
    }))),
    // As pessoas digitam nome e telefone na busca: limpa antes de somar.
    termos: somar(termos.flatMap((l) => {
      const termo = semContato(l.searchTermView.searchTerm ?? "").trim();
      return termo && l.metrics?.clicks ? [{ chave: { ...onde(l), termo }, metrics: l.metrics }] : [];
    })),
  };
}

async function rodar(deps: DepsDasPalavras, c: ContextoDaTarefa): Promise<ResultadoDaTarefa> {
  const { tenantId } = c;
  let a = await abrir(deps, tenantId, semCodigo);
  if (!a.ok) return { feitas: 0, aviso: a.aviso };
  const conta = a.conexao.customerId;
  if (!conta) return { feitas: 0, aviso: null };

  // Só banco: o que o Google já contou e a visita que chegou depois ainda não tem.
  const recentes = await deps.cliquesRecentes(tenantId, new Date(c.agora.getTime() - ESPERA_DO_CLIQUE_MS));
  const sabidas = await deps.palavrasDosCliques(tenantId, recentes);
  await deps.preencherPalavras(tenantId, new Map([...sabidas].map(([gclid, p]) => [gclid, p.palavra])));

  let usada = a;
  let feitas = 0;
  /** O token de agora. Falso = parar: a loja desconectou ou trocou de conta. */
  const reabrir = async () => {
    a = await abrir(deps, tenantId, semCodigo);
    if (!a.ok || a.conexao.customerId !== conta) return false;
    usada = a;
    return true;
  };
  const parou = () => ({ feitas, aviso: a.ok ? null : a.aviso });

  // Outra conta: os dois ritmos começam do zero.
  let estado: Record<string, unknown> = c.estado.conta === conta ? { ...c.estado } : { conta };
  let cursor = c.cursor;
  const hoje = dayBR(c.agora);
  try {
    for (const d of diasDeCliques(estado.cliques, hoje)) {
      if (c.acabou()) return { feitas, aviso: null };
      if (!(await reabrir())) return parou();
      const cliques = await lerCliques(deps, usada, conta, d.dia);
      await deps.preencherPalavras(tenantId, await deps.gravarCliques(tenantId, cliques));
      // Só agora o dia conta: se caiu antes, é refeito.
      estado = { ...estado, cliques: d.depois };
      await c.avancar(cursor, estado);
      feitas += cliques.length;
    }
    for (const f of fatias(lerEstado(estado, conta), hoje)) {
      if (c.acabou()) break;
      if (!(await reabrir())) return parou();
      const { palavras, termos } = await lerCustos(deps, usada, conta, f.de, f.ate);
      await deps.trocarDias(tenantId, "ad_keywords_daily", conta, f.de, f.ate, palavras);
      await deps.trocarDias(tenantId, "search_terms_daily", conta, f.de, f.ate, termos);
      estado = { ...estado, ...f.depois };
      cursor = f.depois.ultimo;
      await c.avancar(cursor, estado);
      feitas += palavras.length + termos.length;
    }
    return { feitas, aviso: null };
  } catch (e) {
    if (!(e instanceof ErroGoogleAds)) throw e;
    registrar(tenantId, e);
    if (e.tipo !== "nao_autenticado") throw semCodigo();
    await deps.marcarReautorizar(tenantId, "api_401", usada.conexao.refreshTokenEnc);
    await deps.marcarConta(tenantId, "google", conta, { status: "reautorizar", erro: RECONECTAR });
    return { feitas, aviso: RECONECTAR };
  }
}

export function criarTarefaPalavras(deps: DepsDasPalavras = DEPS): Tarefa {
  return { fonte: "google_palavras", prazoMs: 100_000, rodar: (c) => rodar(deps, c) };
}
