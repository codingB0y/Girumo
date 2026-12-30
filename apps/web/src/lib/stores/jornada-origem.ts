import "server-only";

import { postadoEmGrupo } from "@/lib/jornada/entrada";
import type { TipoDaEntrada } from "@/lib/jornada/tipos";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { OrigemDeclarada } from "@/lib/vendas/tipos";

/**
 * O que a origem da venda (código e "como conheceu") lê e marca. Service-role passa por cima do RLS: o
 * `.eq("tenant_id")` de cada consulta é a proteção real. Erro do banco sobe só com o código.
 */

/** 100 UUIDs numa URL dão ~4 KB; o servidor aceita ~8 KB. */
const LOTE = 100;
const VISITAS_DA_PREVIA = 20;

export type PedidoDaVenda = {
  id: string; source: string; created_by: string | null; created_at: string; value: number | string;
  phone: string; lead_id: string | null;
};
export type LinhaDaOrigem = { id: string; person_id: string | null; forgotten_at: string | null; declared: string | null; paid_at: string | null };
/** Sem telefone, e-mail, id de clique nem cidade: nada disso pode chegar à prévia. */
export type VisitaDoVisitante = {
  started_at: string; kind: TipoDaEntrada | null; channel: string | null; ad: string | null;
  landing_host: string | null; landing_path: string | null; products: string[] | null;
  did: string[] | null;
} & Partial<MarcaDoLink>;
export type MarcaDoLink = { utm_source: string | null; utm_medium: string | null };
export type CreditoDaOrigem = {
  via: string; channel: string | null; campaign?: string | null; ad: string | null; kind: TipoDaEntrada | null;
  /** Estava num grupo da loja, contou que veio de um, ou abriu um link com a marca de grupo. */
  deGrupo: boolean;
};
export type EstadoDaOrigem = { declarada: string | null; esquecida: boolean; credito: CreditoDaOrigem | null };

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

export async function lerPedidoDaVenda(tenantId: string, orderId: string): Promise<PedidoDaVenda | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("orders")
    .select("id, source, created_by, created_at, value, phone, lead_id")
    .eq("tenant_id", tenantId)
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw falha("orders", error);
  return (data as PedidoDaVenda | null) ?? null;
}

export async function blingDoPedido(tenantId: string, orderId: string): Promise<number | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("bling_orders")
    .select("bling_order_id")
    .eq("tenant_id", tenantId)
    .eq("order_id", orderId)
    .limit(1);
  if (error) throw falha("bling_orders", error);
  const id = (data as { bling_order_id: number | string }[] | null)?.[0]?.bling_order_id;
  return id === undefined ? null : Number(id);
}

export async function linhaDaVenda(tenantId: string, orderId: string): Promise<LinhaDaOrigem | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("journey_sales")
    .select("id, person_id, forgotten_at, declared, paid_at")
    .eq("tenant_id", tenantId)
    .eq("order_id", orderId)
    .limit(1);
  if (error) throw falha("journey_sales", error);
  return (data as LinhaDaOrigem[] | null)?.[0] ?? null;
}

/**
 * Quem marcou a origem. `journey_sale_upsert` ignora os campos declarados, daí o update direto. A declarada também
 * põe a venda de volta na fila do crédito; no código, o upsert já fez isso.
 */
export async function marcarOrigem(
  tenantId: string,
  saleId: string,
  userId: string,
  declarada?: OrigemDeclarada,
  /** Ligaram um código de visita à mão: o do anúncio que a linha tinha sai, e a venda volta à fila. */
  semAnuncio = false,
): Promise<void> {
  const agora = new Date().toISOString();
  const { error } = await getSupabaseAdmin()
    .from("journey_sales")
    .update({
      declared_by: userId, declared_at: agora, updated_at: agora,
      ...(declarada && { declared: declarada, credited_at: null }),
      ...(semAnuncio && { ad_code: null, credited_at: null }),
    })
    .eq("tenant_id", tenantId)
    .eq("id", saleId)
    .is("forgotten_at", null);
  if (error) throw falha("journey_sales", error);
}

export async function pessoaDoVisitante(tenantId: string, visitanteId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("journey_visitors")
    .select("person_id")
    .eq("tenant_id", tenantId)
    .eq("id", visitanteId)
    .limit(1);
  if (error) throw falha("journey_visitors", error);
  return (data as { person_id: string | null }[] | null)?.[0]?.person_id ?? null;
}

/** As visitas do navegador, da mais nova para a mais antiga, menos as que são de outra pessoa. */
export async function visitasDoVisitante(tenantId: string, visitanteId: string, pessoaId: string | null): Promise<VisitaDoVisitante[]> {
  const base = getSupabaseAdmin()
    .from("journey_visits")
    .select("started_at, kind, channel, ad, landing_host, landing_path, products, did, utm_source, utm_medium")
    .eq("tenant_id", tenantId)
    .eq("visitor_id", visitanteId);
  const dela = pessoaId === null ? base.is("person_id", null) : base.or(`person_id.is.null,person_id.eq.${pessoaId}`);
  const { data, error } = await dela.order("started_at", { ascending: false }).limit(VISITAS_DA_PREVIA);
  if (error) throw falha("journey_visits", error);
  return (data ?? []) as unknown as VisitaDoVisitante[];
}

function emLotes(ids: readonly string[]): string[][] {
  return Array.from({ length: Math.ceil(ids.length / LOTE) }, (_, i) => ids.slice(i * LOTE, (i + 1) * LOTE));
}

/** O que o link de cada uma destas visitas trazia de fonte e de meio. */
export async function marcasDasVisitas(tenantId: string, visitas: readonly string[]): Promise<Map<string, MarcaDoLink>> {
  const marcas = new Map<string, MarcaDoLink>();
  for (const lote of emLotes(visitas)) {
    const { data, error } = await getSupabaseAdmin()
      .from("journey_visits")
      .select("id, utm_source, utm_medium")
      .eq("tenant_id", tenantId)
      .in("id", lote);
    if (error) throw falha("journey_visits", error);
    for (const { id, ...marca } of (data ?? []) as ({ id: string } & MarcaDoLink)[]) marcas.set(id, marca);
  }
  return marcas;
}

/** A origem gravada de cada pedido que já tem linha na Jornada: o declarado e o crédito do último clique. */
export async function estadoDaOrigem(tenantId: string, orderIds: readonly string[]): Promise<Map<string, EstadoDaOrigem>> {
  const estados = new Map<string, EstadoDaOrigem>();
  for (const lote of emLotes(orderIds)) {
    const vendas = await getSupabaseAdmin()
      .from("journey_sales")
      .select("id, order_id, declared, forgotten_at")
      .eq("tenant_id", tenantId)
      .in("order_id", lote);
    if (vendas.error) throw falha("journey_sales", vendas.error);
    const linhas = (vendas.data ?? []) as { id: string; order_id: string; declared: string | null; forgotten_at: string | null }[];
    if (linhas.length === 0) continue;
    const creditos = await getSupabaseAdmin()
      .from("journey_sale_credits")
      .select("sale_id, via, channel, campaign, ad, kind, visit_id, landing")
      .eq("tenant_id", tenantId)
      .eq("model", "ultimo")
      .in("sale_id", linhas.map((l) => l.id));
    if (creditos.error) throw falha("journey_sale_credits", creditos.error);
    const lidos = (creditos.data ?? []) as (Omit<CreditoDaOrigem, "deGrupo"> & { sale_id: string; visit_id: string | null; landing: string | null })[];
    const marcas = await marcasDasVisitas(tenantId, lidos.flatMap((c) => (c.kind === "grupo" && c.visit_id ? [c.visit_id] : [])));
    const porVenda = new Map(lidos.map(({ sale_id, visit_id, landing, ...c }) => {
      const marca = visit_id ? marcas.get(visit_id) : null;
      // Sem visita nem página de entrada, quem falou do grupo foi a lista de membros ou a cliente.
      const deGrupo = c.kind === "grupo" && (marca ? postadoEmGrupo(marca.utm_source, marca.utm_medium) : !landing);
      return [sale_id, { ...c, deGrupo }];
    }));
    for (const l of linhas) {
      estados.set(l.order_id, { declarada: l.declared, esquecida: l.forgotten_at != null, credito: porVenda.get(l.id) ?? null });
    }
  }
  return estados;
}
