import "server-only";

import { anuncioDoCodigo, type CodigoDeAnuncio } from "@/lib/jornada/anuncio-codigo";
import { creditosDaPessoa, type Credito, type Creditos, type VendaDaPessoa, type VisitaParaCredito } from "@/lib/jornada/credito";
import type { SituacaoDaVenda } from "@/lib/jornada/situacao";
import { certezaDaVia, type Certeza, type TipoDaEntrada, type ViaDaLigacao } from "@/lib/jornada/tipos";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * As vendas da Jornada (`journey_sales` e `journey_sale_credits`). Service-role passa por cima do RLS: o filtro
 * `tenant_id` de cada consulta é a proteção real. Nenhuma função aqui olha `journey_enabled`: quem confere é quem chama.
 */

/** 100 UUIDs numa URL dão ~4 KB; o servidor aceita ~8 KB. */
const LOTE = 100;
/** O PostgREST corta em 1.000 linhas sem erro. */
const PAGINA = 1000;
/** `journey_sites.window_days` quando a loja ainda não tem linha. */
const JANELA_PADRAO = 90;

export type ItemDaVenda = { nome: string | null; sku: string | null; quantidade: number | null; preco: number | null };
/** Quem fala: um pedido do Bling, um da Yampi ou uma venda lançada à mão. */
export type FonteDaVenda =
  | { blingOrderId: number; orderId?: string | null; numeroDaLoja?: string | null }
  /** `em` = o `updated_at` do pedido na Yampi: aviso mais velho que o último aplicado é ignorado. */
  | { yampiOrderId: string; numero?: string | null; em: Date }
  | { orderId: string };
/**
 * Ausente ou nulo = não mexe no que a linha tem. Linha nova só nasce com `situacao`, `em` e `valor`: sem os três, a
 * chamada só atualiza.
 */
export type VendaParaGravar = {
  fonte: FonteDaVenda;
  situacao?: SituacaoDaVenda;
  em?: Date;
  pagaEm?: Date | null;
  valor?: number;
  /** Como veio da fonte. Só a chave (DDD + 8 finais) sai daqui. */
  telefone?: string | null;
  pessoaId?: string | null;
  /**
   * O pedido do Bling, ou a venda à mão, não tem cliente ("Consumidor final"): tira a pessoa e o telefone que a linha
   * tinha. Não vale com `pessoaId`, nem em linha com par na Yampi, onde a pessoa veio de outra prova.
   */
  semPessoa?: boolean;
  itens?: ItemDaVenda[] | null;
  visitante?: { id: string; via: ViaDaLigacao } | null;
  detalhePendente?: boolean;
  /** O código fixo de um anúncio desta loja, colado no pedido. Grava por cima e refaz o crédito. */
  codigoDeAnuncio?: string | null;
};

function idsDaFonte(f: FonteDaVenda): Record<string, unknown> {
  if ("yampiOrderId" in f) return { yampi_order_id: f.yampiOrderId, yampi_number: f.numero, yampi_at: f.em.toISOString() };
  if ("blingOrderId" in f) return { bling_order_id: f.blingOrderId, order_id: f.orderId, store_number: f.numeroDaLoja };
  return { order_id: f.orderId };
}

/** Grava o pedido, juntando as fontes numa linha só. Devolve o id da linha; null = não havia o que atualizar. */
export async function gravarVenda(tenantId: string, v: VendaParaGravar): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().rpc("journey_sale_upsert", {
    p_tenant: tenantId,
    p_venda: {
      ...idsDaFonte(v.fonte),
      status: v.situacao,
      sold_at: v.em?.toISOString(),
      paid_at: v.pagaEm?.toISOString(),
      value: v.valor,
      phone_key: v.telefone ? chaveDoTelefone(v.telefone) : undefined,
      person_id: v.pessoaId,
      sem_pessoa: v.semPessoa,
      items: v.itens,
      visitor_id: v.visitante?.id,
      visitor_via: v.visitante?.via,
      detail_pending: v.detalhePendente,
      ad_code: v.codigoDeAnuncio,
    },
  });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

export type VendaSemLinha = {
  orderId: string; blingOrderId: number | null; telefone: string; leadId: string | null; valor: number; em: Date; origem: string;
};

/** As vendas de `orders` que a Jornada ainda não tem, das mais antigas para as mais novas (até 1.000). */
export async function vendasSemLinha(tenantId: string, desde: Date, limite: number): Promise<VendaSemLinha[]> {
  const { data, error } = await getSupabaseAdmin().rpc("journey_orders_missing", {
    p_tenant: tenantId,
    p_desde: desde.toISOString(),
    p_limite: limite,
  });
  if (error) throw new Error(error.message);
  type Linha = {
    order_id: string; bling_order_id: number | null; phone: string; lead_id: string | null; value: number | string;
    created_at: string; source: string;
  };
  return ((data ?? []) as Linha[]).map((l) => ({
    orderId: l.order_id, blingOrderId: l.bling_order_id, telefone: l.phone, leadId: l.lead_id, valor: Number(l.value),
    em: new Date(l.created_at), origem: l.source,
  }));
}

/** Vendas novas ou mudadas, à espera do crédito. */
export async function vendasParaCreditar(tenantId: string, limite: number): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("journey_sales")
    .select("id")
    .eq("tenant_id", tenantId)
    .is("credited_at", null)
    .is("forgotten_at", null)
    .order("sold_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(limite);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string }[]).map((l) => l.id);
}

// --- Crédito -----------------------------------------------------------------------------------

type LinhaDaVenda = {
  id: string; person_id: string | null; order_id: string | null; bling_order_id: number | null; yampi_order_id: string | null;
  status: SituacaoDaVenda; sold_at: string; paid_at: string | null; visitor_id: string | null; visitor_via: ViaDaLigacao | null; declared: string | null;
  first_purchase: boolean | null; credited_at: string | null; updated_at: string; ad_code: string | null;
};
type LinhaDaVisita = {
  id: string; visitor_id: string; person_id: string | null; person_via: ViaDaLigacao | null; started_at: string;
  kind: TipoDaEntrada | null; channel: string | null; campaign: string | null; adset: string | null; ad: string | null;
  ad_id: string | null; keyword: string | null; landing_host: string | null; landing_path: string | null; surface: string;
};
type LinhaDoCredito = {
  sale_id: string; model: keyof Creditos; via: Credito["via"]; certainty: Certeza; visit_id: string | null;
  kind: TipoDaEntrada | null; channel: string | null; campaign: string | null; adset: string | null; ad: string | null;
  ad_id: string | null; keyword: string | null; landing: string | null;
};
type LinhaDoLead = { id: string; entered_at: string; source_group_id: string | null; source_group_name: string | null };

const COLUNAS_DA_VENDA =
  "id, person_id, order_id, bling_order_id, yampi_order_id, status, sold_at, paid_at, visitor_id, visitor_via, declared, first_purchase, credited_at, updated_at, ad_code";
const COLUNAS_DA_VISITA =
  "id, visitor_id, person_id, person_via, started_at, kind, channel, campaign, adset, ad, ad_id, keyword, landing_host, landing_path, surface";
const COLUNAS_DO_CREDITO =
  "sale_id, model, via, certainty, visit_id, kind, channel, campaign, adset, ad, ad_id, keyword, landing";

/** As linhas da loja com `coluna` entre `valores`: em lotes, e cada lote em páginas de ordem estável. */
async function buscar<T>(tenantId: string, tabela: string, colunas: string, coluna: string, valores: (string | null)[], ordem: string[] = ["id"]): Promise<T[]> {
  const unicos = [...new Set(valores.filter((v): v is string => v !== null))];
  const linhas: T[] = [];
  for (let i = 0; i < unicos.length; i += LOTE) {
    for (let de = 0; ; de += PAGINA) {
      let consulta = getSupabaseAdmin().from(tabela).select(colunas).eq("tenant_id", tenantId).in(coluna, unicos.slice(i, i + LOTE));
      if (tabela === "journey_sales") consulta = consulta.is("forgotten_at", null);
      for (const o of ordem) consulta = consulta.order(o, { ascending: true });
      const { data, error } = await consulta.range(de, de + PAGINA - 1);
      if (error) throw new Error(error.message);
      const pagina = (data ?? []) as unknown as T[];
      linhas.push(...pagina);
      if (pagina.length < PAGINA) break;
    }
  }
  return linhas;
}

/** Das vendas pedidas, as de quem estava num grupo da loja quando comprou, pela lista de membros. */
async function compradasNoGrupo(tenantId: string, ids: string[]): Promise<Set<string>> {
  const { data, error } = await getSupabaseAdmin().rpc("journey_sales_in_group", { p_tenant: tenantId, p_vendas: ids });
  if (error) throw new Error(error.message);
  return new Set((data ?? []) as string[]);
}

async function janelaDaLoja(tenantId: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin().from("journey_sites").select("window_days").eq("tenant_id", tenantId).limit(1);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { window_days: number }[])[0]?.window_days ?? JANELA_PADRAO;
}

/** As visitas que contam para a venda: as da pessoa e as do navegador achado pelo código, menos as de outra pessoa. */
function visitasDaVenda(v: LinhaDaVenda, visitas: LinhaDaVisita[]): VisitaParaCredito[] {
  return visitas.flatMap((x) => {
    const doNavegador = v.visitor_id !== null && x.visitor_id === v.visitor_id;
    const daPessoa = v.person_id !== null && x.person_id === v.person_id;
    if (!daPessoa && !(doNavegador && (v.person_id === null || x.person_id === null))) return [];
    return [{
      id: x.id, em: new Date(x.started_at),
      // Sem entrada lida não se sabe de onde veio: não pode tomar o lugar de um anúncio.
      tipo: x.kind ?? "direto", canal: x.channel ?? "Direto",
      via: certezaDaVia(x.person_via) === "confirmada" ? x.person_via : (doNavegador ? v.visitor_via : null) ?? x.person_via,
      campanha: x.campaign, conjunto: x.adset, anuncio: x.ad, anuncioId: x.ad_id, palavra: x.keyword,
      pagina: x.landing_host === null ? null : x.landing_host + (x.landing_path ?? "/"),
      conversa: x.surface === "whatsapp",
    }];
  });
}

function lerCredito(l: LinhaDoCredito): Credito {
  return {
    via: l.via, certeza: l.certainty, visitaId: l.visit_id, tipo: l.kind, canal: l.channel, campanha: l.campaign,
    conjunto: l.adset, anuncio: l.ad, anuncioId: l.ad_id, palavra: l.keyword, pagina: l.landing,
  };
}

function linhaDoCredito(model: keyof Creditos, c: Credito): Omit<LinhaDoCredito, "sale_id"> {
  return {
    model, via: c.via, certainty: c.certeza, visit_id: c.visitaId, kind: c.tipo, channel: c.canal, campaign: c.campanha,
    adset: c.conjunto, ad: c.anuncio, ad_id: c.anuncioId, keyword: c.palavra, landing: c.pagina,
  };
}

const igual = (a: Credito, b: Credito | undefined): boolean =>
  b !== undefined && (Object.keys(a) as (keyof Credito)[]).every((k) => a[k] === b[k]);

/**
 * Calcula e grava o crédito destas vendas e das outras das mesmas pessoas (a recompra herda da primeira, e cancelar a
 * primeira, ou nunca pagar, faz da segunda a primeira). Devolve quantas gravou. A venda que mudou durante a conta continua na fila.
 */
export async function creditarVendas(tenantId: string, ids: string[]): Promise<number> {
  const janela = await janelaDaLoja(tenantId);
  let gravadas = 0;
  for (let i = 0; i < ids.length; i += LOTE) gravadas += await creditarLote(tenantId, ids.slice(i, i + LOTE), janela);
  return gravadas;
}

async function creditarLote(tenantId: string, ids: string[], janela: number): Promise<number> {
  const pedidas = await buscar<LinhaDaVenda>(tenantId, "journey_sales", COLUNAS_DA_VENDA, "id", ids);
  const pessoas = pedidas.map((v) => v.person_id);
  const vendas = [
    ...pedidas.filter((v) => v.person_id === null),
    ...(await buscar<LinhaDaVenda>(tenantId, "journey_sales", COLUNAS_DA_VENDA, "person_id", pessoas)),
  ];
  const [daPessoa, doNavegador, creditos, gente, pedidos, noGrupo] = await Promise.all([
    buscar<LinhaDaVisita>(tenantId, "journey_visits", COLUNAS_DA_VISITA, "person_id", pessoas),
    buscar<LinhaDaVisita>(tenantId, "journey_visits", COLUNAS_DA_VISITA, "visitor_id", vendas.map((v) => v.visitor_id)),
    buscar<LinhaDoCredito>(tenantId, "journey_sale_credits", COLUNAS_DO_CREDITO, "sale_id", vendas.map((v) => v.id), ["sale_id", "model"]),
    buscar<{ id: string; lead_id: string | null }>(tenantId, "journey_people", "id, lead_id", "id", pessoas),
    buscar<{ id: string; lead_id: string | null }>(tenantId, "orders", "id, lead_id", "id", vendas.map((v) => v.order_id)),
    compradasNoGrupo(tenantId, vendas.map((v) => v.id)),
  ]);
  // Também o arquivado: o código continua valendo.
  const anuncios = await buscar<CodigoDeAnuncio>(tenantId, "journey_ad_codes", "code, platform, campaign, adset, ad, ad_id", "code",
    vendas.map((v) => v.ad_code), ["code"]);
  const anuncioPorCodigo = new Map(anuncios.map((a) => [a.code, anuncioDoCodigo(a)]));
  const leads = await buscar<LinhaDoLead>(tenantId, "leads", "id, entered_at, source_group_id, source_group_name", "id",
    [...gente, ...pedidos].map((l) => l.lead_id));

  const porId = <T extends { id: string }>(linhas: T[]) => new Map(linhas.map((l) => [l.id, l]));
  const visitas = [...porId([...daPessoa, ...doNavegador]).values()];
  const [pessoaPorId, pedidoPorId, leadPorId] = [porId(gente), porId(pedidos), porId(leads)];
  const gravados = new Map<string, Partial<Creditos>>();
  for (const c of creditos) gravados.set(c.sale_id, { ...gravados.get(c.sale_id), [c.model]: lerCredito(c) });

  const entrada = (v: LinhaDaVenda): VendaDaPessoa["entradaNoGrupo"] => {
    const ids = [v.person_id && pessoaPorId.get(v.person_id)?.lead_id, v.order_id && pedidoPorId.get(v.order_id)?.lead_id];
    for (const id of ids) {
      const lead = id ? leadPorId.get(id) : undefined;
      const grupo = lead?.source_group_name || lead?.source_group_id;
      if (lead && grupo) return { em: new Date(lead.entered_at), grupo };
    }
    return null;
  };
  // Venda sem pessoa é sozinha.
  const grupos = Map.groupBy(vendas, (v) => v.person_id ?? `venda:${v.id}`);
  const paraGravar = [...grupos.values()].flatMap((dela) => {
    const linhas = porId(dela);
    const visitasDela = visitas.filter((x) => dela.some((v) => x.person_id === v.person_id || x.visitor_id === v.visitor_id));
    const feitas = creditosDaPessoa(dela.map((v) => {
      const { ultimo, primeiro } = gravados.get(v.id) ?? {};
      return {
        id: v.id, em: new Date(v.sold_at), pagaEm: v.paid_at ? new Date(v.paid_at) : null,
        visitas: visitasDaVenda(v, visitasDela), entradaNoGrupo: entrada(v),
        estavaNoGrupo: noGrupo.has(v.id), declarada: v.declared,
        anuncioDoPedido: (v.ad_code && anuncioPorCodigo.get(v.ad_code)) || null,
        conta: v.status === "paga" && (v.order_id ?? v.bling_order_id ?? v.yampi_order_id) !== null,
        gravado: ultimo && primeiro ? { ultimo, primeiro } : null,
      };
    }), janela);
    return feitas.flatMap((f) => {
      const v = linhas.get(f.id);
      if (!v) return [];
      const primeiraCompra = v.person_id === null ? null : f.primeiraCompra;
      const antes = gravados.get(f.id);
      const mudou = v.credited_at === null || v.first_purchase !== primeiraCompra || !igual(f.ultimo, antes?.ultimo) || !igual(f.primeiro, antes?.primeiro);
      if (!mudou) return [];
      return [{
        sale_id: f.id, updated_at: v.updated_at, first_purchase: primeiraCompra,
        credits: [linhaDoCredito("ultimo", f.ultimo), linhaDoCredito("primeiro", f.primeiro)],
      }];
    });
  });
  if (paraGravar.length === 0) return 0;
  const { data, error } = await getSupabaseAdmin().rpc("journey_credit_save", { p_tenant: tenantId, p_creditos: paraGravar });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}
