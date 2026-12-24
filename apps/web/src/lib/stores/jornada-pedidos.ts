import "server-only";

import type { TipoPedido } from "@/lib/bling/tipos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * O que o cron da Jornada lê de `bling_orders`, `orders` e `journey_sales`. Só leitura. Service-role passa por cima do
 * RLS: o `.eq("tenant_id")` de cada consulta é a proteção real. Erro do banco sobe só com o código.
 */

/** 100 UUIDs numa URL dão ~4 KB; o servidor aceita ~8 KB. */
const LOTE = 100;
/** O PostgREST corta em 1.000 linhas sem erro. */
const PAGINA = 1000;

export type PedidoDoBling = {
  id: number;
  /** `null` = guardado e ainda não classificado. */
  tipo: TipoPedido | null;
  situacaoId: number | null;
  /** `YYYY-MM-DD`. */
  dia: string | null;
  total: number | null;
  contatoId: number | null;
  orderId: string | null;
  vistoEm: string;
  vendaEm: string | null;
  /** `updated_at` no texto exato do banco: em `Date` os microssegundos se perdem, e o cursor pularia linha. */
  mudouEm: string;
};
export type PontoDaLeitura = { em: string; id: number };
export type VendaEmOrders = { valor: number; em: Date; leadId: string | null; telefone: string };
export type PontoDaVenda = { id: string; em: string };

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

/** bigint e numeric podem chegar do PostgREST em texto. */
type Numerico = number | string;
const numero = (v: Numerico | null): number | null => (v === null ? null : Number(v));

const COLUNAS = "bling_order_id, kind, situacao_id, order_date, total, bling_contact_id, order_id, first_seen_at, sale_at, updated_at";
type Linha = {
  bling_order_id: Numerico; kind: TipoPedido | null; situacao_id: Numerico | null; order_date: string | null; total: Numerico | null;
  bling_contact_id: Numerico | null; order_id: string | null; first_seen_at: string; sale_at: string | null; updated_at: string;
};

function paraPedido(l: Linha): PedidoDoBling {
  return {
    id: Number(l.bling_order_id), tipo: l.kind, situacaoId: numero(l.situacao_id), dia: l.order_date, total: numero(l.total),
    contatoId: numero(l.bling_contact_id), orderId: l.order_id, vistoEm: l.first_seen_at, vendaEm: l.sale_at, mudouEm: l.updated_at,
  };
}

/** Os classificados que mudaram depois do ponto e até `ate`, em ordem de mudança; empate, por id. */
export async function pedidosDoBlingDepois(tenantId: string, depois: PontoDaLeitura | null, ate: Date, limite: number): Promise<PedidoDoBling[]> {
  let q = getSupabaseAdmin()
    .from("bling_orders")
    .select(COLUNAS)
    .eq("tenant_id", tenantId)
    .not("kind", "is", null)
    .lte("updated_at", ate.toISOString());
  if (depois) q = q.or(`updated_at.gt."${depois.em}",and(updated_at.eq."${depois.em}",bling_order_id.gt.${depois.id})`);
  const { data, error } = await q.order("updated_at", { ascending: true }).order("bling_order_id", { ascending: true }).limit(limite);
  if (error) throw falha("bling_orders", error);
  return ((data ?? []) as Linha[]).map(paraPedido);
}

function emLotes<T>(ids: readonly T[]): T[][] {
  return Array.from({ length: Math.ceil(ids.length / LOTE) }, (_, i) => ids.slice(i * LOTE, (i + 1) * LOTE));
}

export async function pedidosDoBlingPorId(tenantId: string, ids: readonly number[]): Promise<PedidoDoBling[]> {
  const achados: PedidoDoBling[] = [];
  for (const lote of emLotes(ids)) {
    const { data, error } = await getSupabaseAdmin().from("bling_orders").select(COLUNAS).eq("tenant_id", tenantId).in("bling_order_id", lote);
    if (error) throw falha("bling_orders", error);
    achados.push(...((data ?? []) as Linha[]).map(paraPedido));
  }
  return achados;
}

/** Valor e data de uma venda são sempre lidos daqui: `orders` não diz quando mudou, então cópia envelhece calada. */
export async function vendasEmOrders(tenantId: string, ids: readonly string[]): Promise<Map<string, VendaEmOrders>> {
  const achadas = new Map<string, VendaEmOrders>();
  for (const lote of emLotes(ids)) {
    const { data, error } = await getSupabaseAdmin().from("orders").select("id, value, created_at, lead_id, phone").eq("tenant_id", tenantId).in("id", lote);
    if (error) throw falha("orders", error);
    type Venda = { id: string; value: Numerico; created_at: string; lead_id: string | null; phone: string | null };
    for (const v of (data ?? []) as Venda[]) {
      achadas.set(v.id, { valor: Number(v.value), em: new Date(v.created_at), leadId: v.lead_id, telefone: v.phone ?? "" });
    }
  }
  return achadas;
}

/** Quem pediu para ser esquecida, pelo que ainda a apontaria: os pedidos, as vendas de `orders` e o contato do Bling. */
export type Esquecimentos = {
  pedidos: ReadonlySet<number>;
  orders: ReadonlySet<string>;
  /** Contato → a hora do último esquecimento. */
  contatos: ReadonlyMap<number, string>;
};

/** Pedido antigo do mesmo contato, que só chegou agora: é da história que ela mandou apagar. Compra nova é outra. */
export function pedidoEsquecido(p: { id: number; orderId: string | null; contatoId: number | null }, em: Date, e: Esquecimentos): boolean {
  const contato = p.contatoId === null ? undefined : e.contatos.get(p.contatoId);
  return e.pedidos.has(p.id) || (p.orderId !== null && e.orders.has(p.orderId)) || (contato !== undefined && em.getTime() <= Date.parse(contato));
}

export async function lerEsquecimentos(tenantId: string): Promise<Esquecimentos> {
  type Esquecida = { bling_order_id: Numerico | null; order_id: string | null; forgotten_at: string };
  const vendas: Esquecida[] = [];
  for (;;) {
    const { data, error } = await getSupabaseAdmin()
      .from("journey_sales")
      .select("bling_order_id, order_id, forgotten_at")
      .eq("tenant_id", tenantId)
      .not("forgotten_at", "is", null)
      .order("id", { ascending: true })
      .range(vendas.length, vendas.length + PAGINA - 1);
    if (error) throw falha("journey_sales", error);
    const pagina = (data ?? []) as Esquecida[];
    vendas.push(...pagina);
    if (pagina.length < PAGINA) break;
  }
  const quando = new Map(vendas.flatMap((v) => (v.bling_order_id === null ? [] : [[Number(v.bling_order_id), v.forgotten_at] as const])));
  const contatos = new Map<number, string>();
  for (const p of await pedidosDoBlingPorId(tenantId, [...quando.keys()])) {
    const em = quando.get(p.id);
    const antes = p.contatoId === null ? undefined : contatos.get(p.contatoId);
    if (p.contatoId !== null && em && (!antes || Date.parse(em) > Date.parse(antes))) contatos.set(p.contatoId, em);
  }
  return { pedidos: new Set(quando.keys()), orders: new Set(vendas.flatMap((v) => v.order_id ?? [])), contatos };
}

/** As vendas da Jornada com data de `desde` em diante, da mais antiga para a mais nova; empate, por id. */
export async function vendasDesde(tenantId: string, desde: Date, depois: PontoDaVenda | null, limite: number): Promise<PontoDaVenda[]> {
  let q = getSupabaseAdmin()
    .from("journey_sales")
    .select("id, sold_at")
    .eq("tenant_id", tenantId)
    .is("forgotten_at", null)
    .gte("sold_at", desde.toISOString());
  if (depois) q = q.or(`sold_at.gt."${depois.em}",and(sold_at.eq."${depois.em}",id.gt.${depois.id})`);
  const { data, error } = await q.order("sold_at", { ascending: true }).order("id", { ascending: true }).limit(limite);
  if (error) throw falha("journey_sales", error);
  return ((data ?? []) as { id: string; sold_at: string }[]).map((l) => ({ id: l.id, em: l.sold_at }));
}
