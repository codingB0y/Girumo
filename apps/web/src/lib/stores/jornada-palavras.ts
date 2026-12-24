import "server-only";

import { dayBR } from "@/lib/date-br";
import { somarDias } from "@/lib/resultados/periodo-anuncios";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { emLotes, GCLID } from "./jornada-gasto";

/**
 * A palavra comprada de cada clique do Google, nas visitas e nos créditos, e o custo por palavra e por termo.
 * Service-role passa por cima do RLS: o `tenant_id` de toda consulta é a proteção real. Erro do banco sobe só com o
 * código.
 */

export type Clique = {
  gclid: string;
  dia: string;
  campanhaId: string | null;
  conjuntoId: string | null;
  anuncioId: string | null;
  /** Nulo = o clique existe e a campanha não compra palavra. */
  palavra: string | null;
  correspondencia: string | null;
};
type NumerosDoDia = { dia: string; campanhaId: string; conjuntoId: string; custo: number; impressoes: number; cliques: number };
export type LinhaDaPalavra = NumerosDoDia & { palavra: string; correspondencia: string };
export type LinhaDoTermo = NumerosDoDia & { termo: string };
/** A palavra de um clique e o dia dele, que diz quais visitas podem ser do dono. */
export type PalavraDoDia = { palavra: string; dia: string };
export type Motivo = "iphone" | "sem_palavra" | "link_repetido" | "esperando" | "nao_encontrado";

const CLIQUES = "google_click_keywords";
const VISITAS = "journey_visits";
const LOTE_DE_GRAVACAO = 500;
const PAGINA = 1000;
/** O mesmo teto do ingest (`journey_visits.keyword`). */
const MAX_PALAVRA = 300;
/** Até onde a visita de um clique é procurada, por lote de gclid: visita forjada não segura a rodada. */
const PAGINAS_DE_VISITAS = 5;

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

type Pagina = { data: unknown; error: { code?: string } | null };

/** Lê tudo, além do teto de 1.000 linhas do PostgREST. A consulta tem de vir ordenada. */
async function paginar<T>(tabela: string, pagina: (de: number, ate: number) => PromiseLike<Pagina>, maximoDePaginas = Infinity): Promise<T[]> {
  const linhas: T[] = [];
  for (let n = 0; n < maximoDePaginas; n++) {
    const { data, error } = await pagina(linhas.length, linhas.length + PAGINA - 1);
    if (error) throw falha(tabela, error);
    const lidas = (data ?? []) as T[];
    linhas.push(...lidas);
    if (lidas.length < PAGINA) break;
  }
  return linhas;
}

function emBlocos<T>(linhas: readonly T[]): T[][] {
  const blocos: T[][] = [];
  for (let i = 0; i < linhas.length; i += LOTE_DE_GRAVACAO) blocos.push(linhas.slice(i, i + LOTE_DE_GRAVACAO));
  return blocos;
}

/** Devolve as palavras gravadas. gclid repetido vira uma linha; se as palavras discordam, fica sem (não se adivinha). */
export async function gravarCliques(tenantId: string, cliques: readonly Clique[]): Promise<Map<string, PalavraDoDia>> {
  const unicos = new Map<string, Clique>();
  for (const c of cliques) {
    if (!GCLID.test(c.gclid)) continue;
    const antes = unicos.get(c.gclid);
    unicos.set(c.gclid, !antes ? c : antes.palavra === c.palavra ? antes : { ...antes, palavra: null, correspondencia: null });
  }
  for (const bloco of emBlocos([...unicos.values()])) {
    const { error } = await getSupabaseAdmin().from(CLIQUES).upsert(
      bloco.map((c) => ({
        tenant_id: tenantId, gclid: c.gclid, day: c.dia, campaign_id: c.campanhaId, adset_id: c.conjuntoId, ad_id: c.anuncioId,
        keyword: c.palavra, match_type: c.correspondencia,
      })),
      { onConflict: "tenant_id,gclid" },
    );
    if (error) throw falha(CLIQUES, error);
  }
  return new Map([...unicos.values()].flatMap((c) => (c.palavra ? [[c.gclid, { palavra: c.palavra, dia: c.dia }] as const] : [])));
}

type Visita = { id: string; visitor_id: string; gclid: string; keyword: string | null; started_at: string };

/** A meia-noite do dia em São Paulo, sem horário de verão desde 2019. */
const meiaNoite = (dia: string) => `${dia}T00:00:00-03:00`;

/**
 * Preenche a palavra nas visitas que não têm (a que veio no link fica) e põe de volta na fila do crédito as vendas
 * atribuídas a elas sem palavra. Devolve quantas vendas. O valor da venda não muda.
 *
 * O link com o gclid pode ser copiado ou forjado: o clique é do navegador da visita mais velha entre a véspera e o dia
 * seguinte ao dele. Sem visita nesses dias, não é de ninguém.
 */
export async function preencherPalavras(tenantId: string, palavras: ReadonlyMap<string, PalavraDoDia>): Promise<number> {
  const banco = getSupabaseAdmin();
  const doDono: string[] = [];
  const aPreencher = new Map<string, string[]>();
  for (const lote of emLotes([...palavras.keys()].filter((g) => GCLID.test(g)))) {
    const desde = lote.map((g) => palavras.get(g)!.dia).sort()[0];
    const visitas = await paginar<Visita>(VISITAS, (de, ate) =>
      banco.from(VISITAS).select("id, visitor_id, gclid, keyword, started_at").eq("tenant_id", tenantId).in("gclid", lote)
        .gte("started_at", meiaNoite(somarDias(desde, -1))).order("started_at").order("id").range(de, ate),
    PAGINAS_DE_VISITAS);
    /** Nulo = a primeira visita chegou tarde demais. */
    const donos = new Map<string, string | null>();
    for (const v of visitas) {
      const { palavra, dia } = palavras.get(v.gclid)!;
      const em = Date.parse(v.started_at);
      if (em < Date.parse(meiaNoite(somarDias(dia, -1)))) continue;
      if (!donos.has(v.gclid)) donos.set(v.gclid, em < Date.parse(meiaNoite(somarDias(dia, 2))) ? v.visitor_id : null);
      if (donos.get(v.gclid) !== v.visitor_id) continue;
      doDono.push(v.id);
      if (v.keyword !== null) continue;
      const curta = palavra.slice(0, MAX_PALAVRA);
      const ids = aPreencher.get(curta);
      if (ids) ids.push(v.id);
      else aPreencher.set(curta, [v.id]);
    }
  }

  for (const [palavra, ids] of aPreencher) {
    for (const lote of emLotes(ids)) {
      const { error } = await banco.from(VISITAS).update({ keyword: palavra }).eq("tenant_id", tenantId).in("id", lote).is("keyword", null);
      if (error) throw falha(VISITAS, error);
    }
  }

  // Todas as do dono, e não só as de agora: a rodada que morreu entre a visita e a venda se recupera.
  const vendas = new Set<string>();
  for (const lote of emLotes(doDono)) {
    const creditos = await paginar<{ sale_id: string }>("journey_sale_credits", (de, ate) =>
      banco.from("journey_sale_credits").select("sale_id").eq("tenant_id", tenantId).in("visit_id", lote).is("keyword", null)
        .order("sale_id").order("model").range(de, ate));
    for (const c of creditos) vendas.add(c.sale_id);
  }
  // `updated_at` novo: um `journey_credit_save` que esteja no meio pula a venda, e ela é calculada de novo.
  for (const lote of emLotes([...vendas])) {
    const { error } = await banco.from("journey_sales")
      .update({ credited_at: null, updated_at: new Date().toISOString() })
      .eq("tenant_id", tenantId).in("id", lote);
    if (error) throw falha("journey_sales", error);
  }
  return vendas.size;
}

/**
 * Os cliques com palavra desde o dia: o que permite preencher a visita que chegou depois da leitura do Google. Parte da
 * tabela do Google, e não das visitas, que qualquer um inventa.
 */
export async function cliquesSabidos(tenantId: string, desdeDia: string): Promise<Map<string, PalavraDoDia>> {
  const linhas = await paginar<{ gclid: string; keyword: string; day: string }>(CLIQUES, (de, ate) =>
    getSupabaseAdmin().from(CLIQUES).select("gclid, keyword, day").eq("tenant_id", tenantId).gte("day", desdeDia)
      .not("keyword", "is", null).order("day").order("gclid").range(de, ate));
  return new Map(linhas.map((l) => [l.gclid, { palavra: l.keyword, dia: l.day }]));
}

async function campanhasDaConta(tenantId: string, conta: string): Promise<string[]> {
  const linhas = await paginar<{ external_id: string }>("ad_entities", (de, ate) =>
    getSupabaseAdmin().from("ad_entities").select("external_id").eq("tenant_id", tenantId).eq("platform", "google")
      .eq("kind", "campanha").eq("account_id", conta).order("external_id").range(de, ate));
  return linhas.map((l) => l.external_id);
}

const CHAVES = {
  ad_keywords_daily: ["day", "campaign_id", "adset_id", "keyword", "match_type"],
  search_terms_daily: ["day", "campaign_id", "adset_id", "term"],
} as const;

/**
 * Deixa os dias das campanhas desta conta iguais a `linhas`; as de outra conta da loja ficam. Grava por cima primeiro e
 * só depois apaga o que sobrou: a janela nunca fica vazia, mesmo que caia no meio.
 */
export async function trocarDias(
  tenantId: string,
  tabela: keyof typeof CHAVES,
  conta: string,
  de: string,
  ate: string,
  linhas: readonly (LinhaDaPalavra | LinhaDoTermo)[],
): Promise<void> {
  const banco = getSupabaseAdmin();
  const chave: readonly string[] = CHAVES[tabela];
  const novas = linhas.map((l) => ({
    tenant_id: tenantId, day: l.dia, campaign_id: l.campanhaId, adset_id: l.conjuntoId,
    ...("termo" in l ? { term: l.termo } : { keyword: l.palavra, match_type: l.correspondencia }),
    cost: l.custo, impressions: l.impressoes, clicks: l.cliques,
  }));
  for (const bloco of emBlocos(novas)) {
    const { error } = await banco.from(tabela).upsert(bloco, { onConflict: ["tenant_id", ...chave].join(",") });
    if (error) throw falha(tabela, error);
  }

  const chaveDe = (l: Record<string, unknown>) => JSON.stringify(chave.map((c) => l[c]));
  const ficam = new Set(novas.map(chaveDe));
  const campanhas = new Set([...(await campanhasDaConta(tenantId, conta)), ...linhas.map((l) => l.campanhaId)]);
  // Tudo lido antes de apagar: apagar no meio desloca as páginas.
  const sobram: Record<string, string>[] = [];
  for (const lote of emLotes([...campanhas])) {
    const guardadas = await paginar<Record<string, string>>(tabela, (inicio, fim) => {
      let consulta = banco.from(tabela).select(chave.join(", ")).eq("tenant_id", tenantId).gte("day", de).lte("day", ate)
        .in("campaign_id", lote);
      for (const c of chave) consulta = consulta.order(c);
      return consulta.range(inicio, fim);
    });
    sobram.push(...guardadas.filter((l) => !ficam.has(chaveDe(l))));
  }
  // Uma por vez, e raras. Palavra e termo são texto de fora: só em `.eq`, nunca numa lista `in`.
  for (const l of sobram) {
    let apaga = banco.from(tabela).delete().eq("tenant_id", tenantId);
    for (const c of chave) apaga = apaga.eq(c, l[c]);
    const { error } = await apaga;
    if (error) throw falha(tabela, error);
  }
}

type IdsDaVisita = { gclid: string | null; gbraid: string | null; wbraid: string | null };

/**
 * Por que uma visita do Google ficou sem palavra. `clique` é a linha de `google_click_keywords` do gclid dela. No iPhone
 * o Google manda gbraid ou wbraid, que não levam a um clique.
 */
export function motivoSemPalavra(v: IdsDaVisita & { em: string }, clique: { keyword: string | null } | undefined, agora: Date): Motivo {
  if (!v.gclid) return "iphone";
  if (clique) return clique.keyword === null ? "sem_palavra" : "link_repetido";
  // Sem linha: só ontem e hoje voltam a ser lidos. Antes disso, o clique não é da conta desta loja (ou passou dos 90 dias).
  return dayBR(new Date(v.em)) >= somarDias(dayBR(agora), -1) ? "esperando" : "nao_encontrado";
}

/** Visita com gclid inventado entra pelo coletor público: a tela não pode ler sem fim. */
const PAGINAS_DE_MOTIVOS = 10;

/**
 * Para a tela de Palavras: quantas visitas do Google no período estão sem palavra, por motivo. `ate` fica de fora.
 * `parcial`: passou do teto de leitura, e os números são o mínimo.
 */
export async function motivosSemPalavra(
  tenantId: string,
  desde: Date,
  ate: Date,
  agora: Date,
): Promise<Record<Motivo, number> & { parcial?: true }> {
  const visitas = await paginar<IdsDaVisita & { started_at: string }>(VISITAS, (de, fim) =>
    getSupabaseAdmin().from(VISITAS).select("gclid, gbraid, wbraid, started_at").eq("tenant_id", tenantId)
      .gte("started_at", desde.toISOString()).lt("started_at", ate.toISOString()).is("keyword", null)
      .or("gclid.not.is.null,gbraid.not.is.null,wbraid.not.is.null").order("started_at").order("id").range(de, fim),
  PAGINAS_DE_MOTIVOS);

  const cliques = new Map<string, { keyword: string | null }>();
  const gclids = new Set(visitas.flatMap((v) => (v.gclid && GCLID.test(v.gclid) ? [v.gclid] : [])));
  for (const lote of emLotes([...gclids])) {
    const { data, error } = await getSupabaseAdmin().from(CLIQUES).select("gclid, keyword").eq("tenant_id", tenantId).in("gclid", lote);
    if (error) throw falha(CLIQUES, error);
    for (const l of (data ?? []) as { gclid: string; keyword: string | null }[]) cliques.set(l.gclid, l);
  }

  const total: Record<Motivo, number> & { parcial?: true } = { iphone: 0, sem_palavra: 0, link_repetido: 0, esperando: 0, nao_encontrado: 0 };
  for (const v of visitas) total[motivoSemPalavra({ ...v, em: v.started_at }, v.gclid ? cliques.get(v.gclid) : undefined, agora)] += 1;
  if (visitas.length >= PAGINAS_DE_MOTIVOS * PAGINA) total.parcial = true;
  return total;
}
