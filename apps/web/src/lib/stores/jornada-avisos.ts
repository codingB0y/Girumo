import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * O que a tarefa `yampi` da Jornada lê: os avisos guardados, as vendas esquecidas e o visitante do link de pagamento. Só
 * leitura. Service-role passa por cima do RLS: o `.eq("tenant_id")` de cada consulta é a proteção real. Erro do banco
 * sobe só com o código.
 */

/** As datas da visita vêm do relógio do navegador, que o coletor aceita até 5 min adiantado. */
const FOLGA_DO_RELOGIO_MS = 5 * 60_000;

export type AvisoGuardado = {
  id: string;
  evento: string;
  payload: unknown;
  /** `received_at` no texto exato do banco: em `Date` os microssegundos se perdem, e o cursor pularia linha. */
  chegouEm: string;
};
export type PontoDoAviso = { em: string; id: string };
/** `visita` = a mais nova dele até a hora pedida. */
export type VisitanteDoLink = {
  visitanteId: string;
  visita: { chave: string; host: string | null; caminho: string | null } | null;
};

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

/** Os que chegaram depois do ponto e até `ate`, em ordem de chegada; empate, por id. */
export async function avisosDepois(tenantId: string, depois: PontoDoAviso | null, ate: Date, limite: number): Promise<AvisoGuardado[]> {
  let q = getSupabaseAdmin()
    .from("yampi_events")
    .select("id, event, payload, received_at")
    .eq("tenant_id", tenantId)
    .lte("received_at", ate.toISOString());
  if (depois) q = q.or(`received_at.gt."${depois.em}",and(received_at.eq."${depois.em}",id.gt.${depois.id})`);
  const { data, error } = await q.order("received_at", { ascending: true }).order("id", { ascending: true }).limit(limite);
  if (error) throw falha("yampi_events", error);
  type Linha = { id: string; event: string; payload: unknown; received_at: string };
  return ((data ?? []) as Linha[]).map((l) => ({ id: l.id, evento: l.event, payload: l.payload, chegouEm: l.received_at }));
}

/** Destes pedidos da Yampi, os de quem pediu para ser esquecida. No máximo um lote de avisos por chamada. */
export async function pedidosEsquecidos(tenantId: string, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await getSupabaseAdmin()
    .from("journey_sales")
    .select("yampi_order_id")
    .eq("tenant_id", tenantId)
    .in("yampi_order_id", [...new Set(ids)])
    .not("forgotten_at", "is", null);
  if (error) throw falha("journey_sales", error);
  return new Set(((data ?? []) as { yampi_order_id: string }[]).map((l) => l.yampi_order_id));
}

/** `null` = a loja não tem esse visitante. */
export async function visitanteDoLink(tenantId: string, chave: string, ate: Date): Promise<VisitanteDoLink | null> {
  const db = getSupabaseAdmin();
  const dono = await db.from("journey_visitors").select("id").eq("tenant_id", tenantId).eq("visitor_key", chave).limit(1);
  if (dono.error) throw falha("journey_visitors", dono.error);
  const visitanteId = (dono.data as { id: string }[] | null)?.[0]?.id;
  if (!visitanteId) return null;
  const { data, error } = await db
    .from("journey_visits")
    .select("visit_key, landing_host, landing_path")
    .eq("tenant_id", tenantId)
    .eq("visitor_id", visitanteId)
    .lte("started_at", new Date(ate.getTime() + FOLGA_DO_RELOGIO_MS).toISOString())
    .order("started_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1);
  if (error) throw falha("journey_visits", error);
  const v = (data as { visit_key: string; landing_host: string | null; landing_path: string | null }[] | null)?.[0];
  return { visitanteId, visita: v ? { chave: v.visit_key, host: v.landing_host, caminho: v.landing_path } : null };
}

/** O host em que a loja tem este caminho; em mais de um, o visto por último. */
export async function hostDaPagina(tenantId: string, caminho: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("journey_pages")
    .select("host")
    .eq("tenant_id", tenantId)
    .eq("path", caminho)
    .order("last_seen_at", { ascending: false })
    .order("host", { ascending: true })
    .limit(1);
  if (error) throw falha("journey_pages", error);
  return (data as { host: string }[] | null)?.[0]?.host ?? null;
}
