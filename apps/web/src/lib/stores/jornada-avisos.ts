import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * O que a tarefa `yampi` da Jornada lê: os avisos guardados, as vendas esquecidas e o visitante do link de pagamento. Só
 * leitura. Service-role passa por cima do RLS: o `.eq("tenant_id")` de cada consulta é a proteção real. Erro do banco
 * sobe só com o código.
 */

/** As datas da visita vêm do relógio do navegador, que o coletor aceita até 5 min adiantado. */
const FOLGA_DO_RELOGIO_MS = 5 * 60_000;
/** O PostgREST corta em 1.000 linhas sem erro. */
const PAGINA = 1000;
const LOTE = 100;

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

/** Quem pediu para ser esquecida, pelo que ainda a apontaria: os pedidos e o id dela na Yampi. */
export type EsquecidosDaYampi = {
  pedidos: ReadonlySet<string>;
  /** Cliente → a hora do último esquecimento. */
  clientes: ReadonlyMap<string, string>;
};

/** O id da cliente sai dos avisos guardados: enquanto houver aviso dela para ler (30 dias), há de onde tirar. */
export async function esquecidosDaYampi(tenantId: string): Promise<EsquecidosDaYampi> {
  const db = getSupabaseAdmin();
  const quando = new Map<string, string>();
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await db
      .from("journey_sales")
      .select("yampi_order_id, forgotten_at")
      .eq("tenant_id", tenantId)
      .not("forgotten_at", "is", null)
      .not("yampi_order_id", "is", null)
      .order("id", { ascending: true })
      .range(de, de + PAGINA - 1);
    if (error) throw falha("journey_sales", error);
    const pagina = (data ?? []) as { yampi_order_id: string; forgotten_at: string }[];
    for (const l of pagina) quando.set(l.yampi_order_id, l.forgotten_at);
    if (pagina.length < PAGINA) break;
  }
  const clientes = new Map<string, string>();
  const ids = [...quando.keys()];
  for (let i = 0; i < ids.length; i += LOTE) {
    for (let de = 0; ; de += PAGINA) {
      const { data, error } = await db
        .from("yampi_events")
        .select("resource_id, cliente:payload->resource->>customer_id")
        .eq("tenant_id", tenantId)
        .in("resource_id", ids.slice(i, i + LOTE))
        .like("event", "order.%")
        .order("id", { ascending: true })
        .range(de, de + PAGINA - 1);
      if (error) throw falha("yampi_events", error);
      const pagina = (data ?? []) as unknown as { resource_id: string; cliente: string | null }[];
      for (const { resource_id, cliente } of pagina) {
        const em = quando.get(resource_id);
        const antes = cliente ? clientes.get(cliente) : undefined;
        if (cliente && em && (!antes || Date.parse(em) > Date.parse(antes))) clientes.set(cliente, em);
      }
      if (pagina.length < PAGINA) break;
    }
  }
  return { pedidos: new Set(ids), clientes };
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
