import "server-only";

import { randomUUID } from "node:crypto";

import { getSupabaseAdmin } from "@/lib/supabase/server";
import { brindeValendo, motivoSemBrinde, type BrindeGuardado, type MotivoIgnorado, type SemBrinde } from "@/lib/yampi/brinde";
import type { BrindeNaPagina } from "@/lib/modelos/tipos";
import { temEstoqueNoCatalogo } from "@/lib/stores/store-products";
import { EVENTOS_YAMPI } from "@/lib/yampi/tipos";
import { TRAVA_MS, type AvisoDePedido, type EstadoDaAtualizacao, type LojaParaAtualizar } from "@/lib/yampi/produtos";

/**
 * `store_product_sync` (M7): o estado da atualização por loja. A trava é um UPDATE condicional: quem não leva linha
 * de volta não entra. `lojasComSite` e `listarLojasParaAtualizar` varrem todas as lojas de propósito (cron).
 */

const TABELA = "store_product_sync";
const COLUNAS =
  "tenant_id, started_at, finished_at, completed_at, round_started_at, next_page, read_count, saved_count, skipped_count, odd_fields, last_error, events_after, previous_round_at, alias";
const LOTE = 200;
const EVENTOS_DE_PEDIDO = EVENTOS_YAMPI.filter((e) => e.startsWith("order."));

type Linha = {
  tenant_id: string;
  started_at: string | null;
  finished_at: string | null;
  completed_at: string | null;
  round_started_at: string | null;
  next_page: number;
  read_count: number;
  saved_count: number;
  skipped_count: number;
  odd_fields: string[] | null;
  last_error: string | null;
  events_after: string | null;
  previous_round_at: string | null;
  alias: string | null;
};

const paraEstado = (l: Linha): EstadoDaAtualizacao => ({
  roundStartedAt: l.round_started_at,
  nextPage: l.next_page,
  lidos: l.read_count,
  gravados: l.saved_count,
  pulados: l.skipped_count,
  estranhos: l.odd_fields ?? [],
  startedAt: l.started_at,
  lastError: l.last_error,
  completedAt: l.completed_at,
  eventsAfter: l.events_after,
  previousRoundAt: l.previous_round_at,
  alias: l.alias,
});

const COLUNA_DE = {
  roundStartedAt: "round_started_at",
  nextPage: "next_page",
  lidos: "read_count",
  gravados: "saved_count",
  pulados: "skipped_count",
  estranhos: "odd_fields",
  startedAt: "started_at",
  lastError: "last_error",
  completedAt: "completed_at",
  eventsAfter: "events_after",
  previousRoundAt: "previous_round_at",
  alias: "alias",
} as const satisfies Record<keyof EstadoDaAtualizacao, string>;

async function garantirLinha(tenantId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABELA)
    .upsert({ tenant_id: tenantId }, { onConflict: "tenant_id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export async function pegarTravaDosProdutos(
  tenantId: string,
  intervaloMinimoMs: number,
  agora = Date.now(),
): Promise<{ token: string; estado: EstadoDaAtualizacao } | null> {
  await garantirLinha(tenantId);
  const token = randomUUID();
  let q = getSupabaseAdmin()
    .from(TABELA)
    .update({ lock_token: token, locked_until: new Date(agora + TRAVA_MS).toISOString(), started_at: new Date(agora).toISOString() })
    .eq("tenant_id", tenantId)
    .or(`locked_until.is.null,locked_until.lt.${new Date(agora).toISOString()}`);
  if (intervaloMinimoMs > 0) q = q.or(`started_at.is.null,started_at.lt.${new Date(agora - intervaloMinimoMs).toISOString()}`);
  const { data, error } = await q.select(COLUNAS);
  if (error) throw new Error(error.message);
  const linha = (data as Linha[] | null)?.[0];
  return linha ? { token, estado: paraEstado(linha) } : null;
}

export async function gravarAndamentoDosProdutos(
  tenantId: string,
  token: string,
  patch: Partial<EstadoDaAtualizacao>,
): Promise<boolean> {
  const colunas = Object.fromEntries(Object.entries(patch).map(([k, v]) => [COLUNA_DE[k as keyof EstadoDaAtualizacao], v]));
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .update(colunas)
    .eq("tenant_id", tenantId)
    .eq("lock_token", token)
    .select("tenant_id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

export async function soltarTravaDosProdutos(tenantId: string, token: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({ lock_token: null, locked_until: null, finished_at: new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("lock_token", token);
  if (error) throw new Error(error.message);
}

/** Para a tela Produtos: quando foi a última leitura completa e o que deu errado. */
export async function lerEstadoDosProdutos(tenantId: string): Promise<EstadoDaAtualizacao | null> {
  const { data, error } = await getSupabaseAdmin().from(TABELA).select(COLUNAS).eq("tenant_id", tenantId).limit(1);
  if (error) throw new Error(error.message);
  const linha = (data as Linha[] | null)?.[0];
  return linha ? paraEstado(linha) : null;
}

async function lojasComSite(): Promise<string[]> {
  const todas: string[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await getSupabaseAdmin()
      .from("tenant_settings")
      .select("tenant_id")
      .eq("site_enabled", true)
      .order("tenant_id", { ascending: true })
      .range(de, de + 999);
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as Array<{ tenant_id: string }>;
    todas.push(...linhas.map((l) => l.tenant_id));
    if (linhas.length < 1000) return todas;
  }
}

/** Site ligado, com o estado de cada uma; a mais atrasada primeiro. A conexão da Yampi é conferida loja a loja. */
export async function listarLojasParaAtualizar(): Promise<LojaParaAtualizar[]> {
  const ids = await lojasComSite();
  const estados = new Map<string, Linha>();
  for (let i = 0; i < ids.length; i += LOTE) {
    const { data, error } = await getSupabaseAdmin().from(TABELA).select(COLUNAS).in("tenant_id", ids.slice(i, i + LOTE));
    if (error) throw new Error(error.message);
    for (const l of (data ?? []) as Linha[]) estados.set(l.tenant_id, l);
  }
  return ids
    .map((tenantId) => {
      const l = estados.get(tenantId);
      return {
        tenantId,
        startedAt: l?.started_at ?? null,
        roundStartedAt: l?.round_started_at ?? null,
        lastError: l?.last_error ?? null,
        eventsAfter: l?.events_after ?? null,
      };
    })
    .sort((a, b) => (a.startedAt ? Date.parse(a.startedAt) : 0) - (b.startedAt ? Date.parse(b.startedAt) : 0));
}

/** O `payload` tem dado pessoal: daqui só saem os itens do pedido. */
export async function listarAvisosDePedido(tenantId: string, depoisDe: string, limite: number): Promise<AvisoDePedido[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("yampi_events")
    .select("received_at, itens:payload->resource->items->data")
    .eq("tenant_id", tenantId)
    .in("event", EVENTOS_DE_PEDIDO)
    .gt("received_at", depoisDe)
    .order("received_at", { ascending: true })
    .limit(limite);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Array<{ received_at: string; itens: unknown }>).map((l) => ({ receivedAt: l.received_at, itens: l.itens }));
}

export async function andarCursorDosAvisos(tenantId: string, ate: string): Promise<void> {
  await garantirLinha(tenantId);
  const { error } = await getSupabaseAdmin().from(TABELA).update({ events_after: ate }).eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
}

/** Reserva a vez de ler o brinde: UPDATE condicional, então duas execuções não leem a mesma loja. */
export async function pegarVezDoBrinde(tenantId: string, intervaloMs: number, agora = Date.now()): Promise<boolean> {
  await garantirLinha(tenantId);
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({ gift_tried_at: new Date(agora).toISOString() })
    .eq("tenant_id", tenantId)
    .or(`gift_tried_at.is.null,gift_tried_at.lt.${new Date(agora - intervaloMs).toISOString()}`)
    .select("tenant_id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/** Só a leitura que deu certo grava. Sem `sku` = a loja não tem brinde (`recusados` diz por quê, quando há regra na Yampi). */
export async function gravarBrinde(
  tenantId: string, brinde: BrindeGuardado | SemBrinde | null, agora = Date.now(),
): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({ gift: brinde, gift_read_at: new Date(agora).toISOString() })
    .eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
}

async function linhaDoBrinde(tenantId: string): Promise<{ gift: unknown; lidoEm: string | null; conta: string | null } | null> {
  const { data, error } = await getSupabaseAdmin().from(TABELA).select("gift, gift_read_at, alias").eq("tenant_id", tenantId).limit(1);
  if (error) throw new Error(error.message);
  const linha = (data as Array<{ gift: unknown; gift_read_at: string | null; alias: string | null }> | null)?.[0];
  return linha ? { gift: linha.gift, lidoEm: linha.gift_read_at, conta: linha.alias } : null;
}

/** O brinde que a página mostra agora. Lido a cada visita, como os produtos: mudou, aparece sem limpar cache. */
export async function lerBrindeDaLoja(tenantId: string, agora = Date.now()): Promise<BrindeNaPagina | null> {
  const linha = await linhaDoBrinde(tenantId);
  const brinde = linha && brindeValendo(linha, agora);
  // O estoque anda pelos avisos de pedido, mais rápido que a leitura do brinde.
  return brinde && (await temEstoqueNoCatalogo(tenantId, brinde.sku)) ? brinde : null;
}

/** Só para o editor: por que a regra da Yampi não virou brinde. A página pública não usa. */
export async function lerMotivoSemBrinde(tenantId: string, agora = Date.now()): Promise<MotivoIgnorado | null> {
  const linha = await linhaDoBrinde(tenantId);
  return linha && motivoSemBrinde(linha, agora);
}
