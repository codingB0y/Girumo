import "server-only";

import type { OrigemDaVisita } from "@/lib/chat/tipos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Conversas do chat do site (`chat_sessions`). Service-role passa por cima do RLS: o filtro `tenant_id`
 * é a proteção real. A única leitura sem loja é `lerSessao`, que entra pelo id (uuid que só a visita
 * conhece) e devolve a loja; toda gravação depois leva `tenant_id`.
 *
 * Nome, número, e-mail e texto livre só passam por `concluirSessao`, que entrega à RPC `chat_concluir`.
 * `abrirSessao` e `registrarPasso` não têm parâmetro para valor de campo, só para os ids preenchidos.
 * Nunca recebe IP nem user-agent.
 */

const SESSOES = "chat_sessions";
const COLUNAS =
  "id, tenant_id, flow_id, flow_version, status, event_id, context, page_url, entry_url, referrer, utm_source, utm_medium, utm_campaign, utm_content, utm_term, fbclid, gclid, fbc, fbp";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type SessaoDoChat = {
  id: string;
  tenantId: string;
  flowId: string;
  versao: number;
  estado: "aberta" | "qualificado" | "desqualificado";
  eventId: string;
  origem: OrigemDaVisita;
  contexto: string | null;
};

type Linha = {
  id: string;
  tenant_id: string;
  flow_id: string;
  flow_version: number;
  status: SessaoDoChat["estado"];
  event_id: string;
  context: string | null;
  page_url: string | null;
  entry_url: string | null;
  referrer: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  fbclid: string | null;
  gclid: string | null;
  fbc: string | null;
  fbp: string | null;
};

/** Os três nomes que a RPC `chat_concluir` levanta (PostgREST `P0001`, nome em `message`). */
const RECUSAS = ["sessao_desqualificada", "sessao_nao_encontrada", "whatsapp_invalido"] as const;
type Recusa = (typeof RECUSAS)[number];

/**
 * A RPC recusou: a sessão fechou desqualificada entre a leitura e a gravação, sumiu, ou o número não dá
 * chave de telefone (`public.phone_key`). A rota responde 200, 404 ou 422 em vez de 500.
 */
export class ErroDeConclusao extends Error {
  readonly motivo: Recusa;
  constructor(motivo: Recusa) {
    super(motivo);
    this.motivo = motivo;
  }
}

function paraSessao(l: Linha): SessaoDoChat {
  return {
    id: l.id,
    tenantId: l.tenant_id,
    flowId: l.flow_id,
    versao: l.flow_version,
    estado: l.status,
    eventId: l.event_id,
    contexto: l.context,
    origem: {
      pagina: l.page_url,
      entrada: l.entry_url,
      referrer: l.referrer,
      utm: { source: l.utm_source, medium: l.utm_medium, campaign: l.utm_campaign, content: l.utm_content, term: l.utm_term },
      fbclid: l.fbclid,
      gclid: l.gclid,
      fbc: l.fbc,
      fbp: l.fbp,
    },
  };
}

/**
 * A sessão nasce na primeira resposta. O `event_id` nasce no banco (default da coluna, PR 1) e é lido de
 * volta: é o mesmo do pixel, do CAPI e do cadastro.
 */
export async function abrirSessao(n: {
  tenantId: string;
  flowId: string;
  versao: number;
  estado: "aberta" | "desqualificado";
  escolhas: Record<string, string>;
  preenchidos: string[];
  ultimoNo: string | null;
  fim: string | null;
  motivo: string | null;
  contexto: string | null;
  origem: OrigemDaVisita;
  site: string | null;
}): Promise<{ id: string; eventId: string }> {
  const { data, error } = await getSupabaseAdmin()
    .from(SESSOES)
    .insert({
      tenant_id: n.tenantId,
      flow_id: n.flowId,
      flow_version: n.versao,
      status: n.estado,
      answers: n.escolhas,
      filled: n.preenchidos,
      last_node: n.ultimoNo,
      end_node: n.fim,
      reason: n.motivo,
      context: n.contexto,
      page_url: n.origem.pagina,
      entry_url: n.origem.entrada,
      referrer: n.origem.referrer,
      utm_source: n.origem.utm.source,
      utm_medium: n.origem.utm.medium,
      utm_campaign: n.origem.utm.campaign,
      utm_content: n.origem.utm.content,
      utm_term: n.origem.utm.term,
      fbclid: n.origem.fbclid,
      gclid: n.origem.gclid,
      fbc: n.origem.fbc,
      fbp: n.origem.fbp,
      embed_origin: n.site,
      ended_at: n.estado === "desqualificado" ? new Date().toISOString() : null,
    })
    .select("id, event_id")
    .single();
  if (error) throw new Error(error.message);
  const nova = data as { id: string; event_id: string };
  return { id: nova.id, eventId: nova.event_id };
}

/** Entra pelo id da sessão (uuid que só a visita conhece) e devolve a loja. */
export async function lerSessao(id: string): Promise<SessaoDoChat | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await getSupabaseAdmin().from(SESSOES).select(COLUNAS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? paraSessao(data as unknown as Linha) : null;
}

/** Só grava se `status = 'aberta'`. Devolve `false` se a sessão já fechou. */
export async function registrarPasso(
  tenantId: string,
  id: string,
  p: {
    estado: "aberta" | "desqualificado";
    escolhas: Record<string, string>;
    preenchidos: string[];
    ultimoNo: string | null;
    fim: string | null;
    motivo: string | null;
  },
): Promise<boolean> {
  const agora = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from(SESSOES)
    .update({
      status: p.estado,
      answers: p.escolhas,
      filled: p.preenchidos,
      last_node: p.ultimoNo,
      end_node: p.fim,
      reason: p.motivo,
      updated_at: agora,
      ...(p.estado === "desqualificado" ? { ended_at: agora } : {}),
    })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", "aberta")
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

const COLUNA_DO_EVENTO = { whatsapp: "whatsapp_clicked_at", pixel: "pixel_fired_at", capi: "lead_capi_at", gads: "gads_sent_at" } as const;

/** Carimba uma vez só (a coluna ainda nula) e só em sessão qualificada: os três eventos vêm depois do fim. */
export async function marcarEvento(tenantId: string, id: string, evento: "whatsapp" | "pixel" | "capi" | "gads"): Promise<void> {
  const coluna = COLUNA_DO_EVENTO[evento];
  // Sem trigger de `updated_at` no banco: a store grava em todo update.
  const agora = new Date().toISOString();
  const { error } = await getSupabaseAdmin()
    .from(SESSOES)
    .update({ [coluna]: agora, updated_at: agora })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", "qualificado")
    .is(coluna, null);
  if (error) throw new Error(error.message);
}

/**
 * Fecha a sessão como qualificada e cria o cadastro em `site_captures`, numa transação só (RPC
 * `chat_concluir`, PR 1). Repetido devolve o mesmo cadastro com `novo = false`.
 */
export async function concluirSessao(
  tenantId: string,
  id: string,
  d: {
    whatsapp: string;
    emailHash: string | null;
    campos: { nome?: string; textos?: Record<string, string>; email?: true };
    escolhas: Record<string, string>;
    preenchidos: string[];
    fim: string;
    etiqueta: string | null;
    codigo: string | null;
    trackedLinkId: string | null;
  },
): Promise<{ captureId: string | null; novo: boolean }> {
  const { data, error } = await getSupabaseAdmin().rpc("chat_concluir", {
    p_tenant: tenantId,
    p_sessao: id,
    p_whatsapp: d.whatsapp,
    p_email_hash: d.emailHash,
    p_campos: d.campos,
    p_respostas: d.escolhas,
    p_preenchidos: d.preenchidos,
    p_fim: d.fim,
    p_etiqueta: d.etiqueta,
    p_codigo: d.codigo,
    p_tracked_link: d.trackedLinkId,
  });
  if (error) {
    const recusa = RECUSAS.find((nome) => error.message.includes(nome));
    if (recusa) throw new ErroDeConclusao(recusa);
    throw new Error(error.message);
  }
  // `returns table` chega como lista de uma linha.
  const linha = (Array.isArray(data) ? data[0] : data) as { capture_id: string | null; novo: boolean } | null | undefined;
  if (!linha) throw new Error("chat: a conclusão não devolveu linha");
  // `capture_id` nulo só com `novo = false`: o cadastro foi apagado depois da conclusão (FK `on delete set null`).
  return { captureId: linha.capture_id ?? null, novo: linha.novo === true };
}

/**
 * A conversa mais recente DESTE chat e DESTA loja que veio de um anúncio do Google (tem `gclid`), em qualquer
 * estado. Serve só ao "Testar conexão" do Google Ads. Sessão de teste do painel não grava nada, então não
 * aparece aqui.
 */
export async function conversaDoChatComClique(tenantId: string, flowId: string): Promise<{ eventId: string; gclid: string } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(SESSOES)
    .select("event_id, gclid")
    .eq("tenant_id", tenantId)
    .eq("flow_id", flowId)
    .not("gclid", "is", null)
    .neq("gclid", "")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const l = (data?.[0] ?? null) as { event_id?: unknown; gclid?: unknown } | null;
  return l && typeof l.event_id === "string" && typeof l.gclid === "string" && l.gclid.trim() ? { eventId: l.event_id, gclid: l.gclid.trim() } : null;
}
