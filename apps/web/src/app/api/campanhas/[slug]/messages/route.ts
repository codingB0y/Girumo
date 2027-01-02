import { USE_SUPABASE } from "@/lib/stores/use-supabase";
import * as broadcastsStore from "@/lib/stores/broadcasts";
import * as schedulesStore from "@/lib/stores/schedules";
import * as supaCampaigns from "@/lib/stores/campaign-groups";
import { listCampaignGroupStates } from "@/lib/stores/campaign-group-states";
import { listarComunidades } from "@/lib/stores/communities";
import { collection } from "@/lib/json-collection";
import { createMessage, listByCampaign, removeMessage } from "@/lib/messages-store";
import type { CampaignMessage } from "@/lib/messages-store";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { regraDaVendedora } from "@/lib/auth/postar-vendedora";
import { assertPermission, type Action, type TenantRole } from "@/lib/permissions";
import { assertPlanLimit } from "@/lib/billing/entitlements";
import { getSession, isLive } from "@/lib/session-store";
import { buildDispatchList, toDispatchView } from "@/lib/campaigns/dispatch-view";
import { resolvePostMediaType } from "@/lib/campaigns/post-media";
import { ARQUIVO_NAO_EXISTE, arquivoExiste } from "@/lib/media-store";
import { NENHUM_GRUPO_NA_REGRA, lerDestino } from "@/lib/campaigns/destino";
import { trackFunnelEvent } from "@/lib/analytics/funnel-events";
import { getSessionClaims } from "@/lib/session";
import { parseFunnelFields } from "@/lib/funnels/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Campanha = { id: string; name: string; slug?: string; groupIds: string[] };
const campanhas = collection<Campanha>("campanhas.json");

async function resolveCampaignLegacy(slug: string): Promise<Campanha | null> {
  const list = await campanhas.list();
  return list.find((c) => c.slug === slug || c.id === slug) ?? null;
}

/**
 * `role` é nulo quando quem chama é a engine. Estas rotas são de painel
 * (`allowEngine: false`), então sem papel não há o que autorizar.
 */
function assertCampaignOperator(role: TenantRole | null, action: Action): asserts role is TenantRole {
  if (!role) throw new Response("Sem permissão para esta ação.", { status: 403 });
  assertPermission(role, action);
}

// GET /api/campanhas/[slug]/messages — ofertas da campanha + agendamentos.
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  if (!USE_SUPABASE) {
    const camp = await resolveCampaignLegacy(slug);
    if (!camp) return Response.json({ error: "Campanha não encontrada." }, { status: 404 });
    return Response.json(await listByCampaign(camp.id));
  }

  const { tenantId } = await getRouteTenantContext(req, { allowEngine: false });
  const camp = await supaCampaigns.getCampaignGroupBySlug(tenantId, slug);
  if (!camp) return Response.json({ error: "Campanha não encontrada." }, { status: 404 });

  const broadcasts = await broadcastsStore.listBroadcastsByCampaign(tenantId, camp.id);
  const schedules = await schedulesStore.listSchedulesByBroadcastIds(
    tenantId,
    broadcasts.map((b) => b.id),
  );
  return Response.json(buildDispatchList(broadcasts, schedules, camp.slug));
}

/**
 * POST — "Enviar agora" / "Agendar".
 *
 * Antes gravava `campaign_messages` com status 'queued' e nada consumia essa
 * tabela: o lojista via sucesso e nenhuma mensagem saía. Agora cria um
 * `broadcasts` e usa o pipeline real — fan-out (`enqueue_broadcast`) → worker →
 * Evolution. Agendamento vira linha em `schedules` com `broadcast_id`, que o
 * `promote_due_schedules` do worker promove na hora certa.
 *
 * O ritmo/caps do envio são decididos NO BANCO (`claim_send_commands`); aqui não
 * se decide nada disso. E o destino é sempre grupo — nunca DM.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "JSON inválido." }, { status: 400 });
  }

  const messageBody = String(body.body ?? "").trim();
  const poll = parsePoll(body.poll);

  if (!messageBody && !body.mediaId && !poll) {
    return Response.json({ error: "Informe uma mensagem, mídia ou enquete." }, { status: 400 });
  }

  let mediaType: "image" | "video" | "audio" | "file" | undefined;
  try {
    mediaType = resolvePostMediaType(body);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Mídia inválida." }, { status: 400 });
  }

  if (!USE_SUPABASE) {
    const camp = await resolveCampaignLegacy(slug);
    if (!camp) return Response.json({ error: "Campanha não encontrada." }, { status: 404 });

    const groupIds = Array.isArray(body.groupIds) && body.groupIds.length > 0
      ? body.groupIds.map(String)
      : camp.groupIds;

    // Mesmo contrato do caminho Supabase: o 400 do spec 4.4 não pode depender
    // de USE_SUPABASE. Antes deste fix, "nope"/"" aqui devolvia 201 e sumia.
    const funnelLegacy = parseFunnelFields(body);
    if (!funnelLegacy.ok) return Response.json({ error: funnelLegacy.error }, { status: 400 });

    const msg = await createMessage({
      campaignId: camp.id,
      campaignSlug: camp.slug ?? camp.id,
      type: resolveType(body, mediaType),
      body: messageBody,
      groupIds,
      mediaId: body.mediaId ? String(body.mediaId) : undefined,
      mediaType,
      mediaName: body.mediaName ? String(body.mediaName) : undefined,
      poll,
      mentionAll: body.mentionAll === true,
      scheduledAt: body.scheduledAt ? String(body.scheduledAt) : undefined,
      recurrence: resolveRecurrence(body) as CampaignMessage["recurrence"],
      funnelTemplateId: funnelLegacy.fields?.funnel_template_id,
      funnelRunId: funnelLegacy.fields?.funnel_run_id,
    });
    return Response.json(msg, { status: 201 });
  }

  const ctx = await getRouteTenantContext(req, { allowEngine: false });
  // Postar é `message:send` (spec acesso-vendedora §1): a vendedora com o módulo
  // `postar` dispara, mas não cria, edita nem apaga campanha.
  assertCampaignOperator(ctx.role, "message:send");
  const tenantId = ctx.tenantId;

  const camp = await supaCampaigns.getCampaignGroupBySlug(tenantId, slug);
  if (!camp) return Response.json({ error: "Campanha não encontrada." }, { status: 404 });

  const bloqueioVendedora = regraDaVendedora({
    role: ctx.role,
    groupIds: body.groupIds,
    campGroupIds: camp.group_ids,
    recurrence: resolveRecurrence(body),
  });
  if (bloqueioVendedora) return Response.json({ error: bloqueioVendedora }, { status: 403 });

  // Destino conferido antes de qualquer gate. Lista fixa só com grupo desta
  // campanha (antes não havia conferência nenhuma); sem destino, a regra padrão
  // em vez de "todos" (D5). O Avisos da comunidade nativa é a única exceção — e
  // não vale para a vendedora: `groupIds` já o recusava (`regraDaVendedora`) e,
  // sem isto, `destino.grupos` furava esse bloqueio. Só lista fixa precisa dele:
  // regra e padrão (o que toda tela manda) não pagam as 2 consultas, e uma falha
  // ali não derruba um envio que nem usa o Avisos.
  const avisos =
    ctx.role !== "seller" && trazListaFixa(body) ? await avisosPermitidos(tenantId, camp) : [];
  const lido = lerDestino(body, camp, avisos);
  if (!lido.ok) return Response.json({ error: lido.error }, { status: 400 });
  const destino = lido.destino;

  const scheduledAt = parseScheduledAt(body.scheduledAt);
  if (body.scheduledAt && !scheduledAt) {
    return Response.json({ error: "Data de agendamento inválida." }, { status: 400 });
  }

  // Modelo antigo da Biblioteca pode apontar para um arquivo que já foi apagado. Aceito aqui, o post só falharia
  // na hora de sair, cinco tentativas em cada grupo e ninguém na tela.
  if (body.mediaId && !(await arquivoExiste(String(body.mediaId), tenantId))) {
    return Response.json({ error: ARQUIVO_NAO_EXISTE }, { status: 400 });
  }

  // A regra é refeita pelo banco no envio (`app.alvos_do_disparo`). Enviar agora
  // com ela vazia viraria um disparo `failed` no histórico: melhor dizer já. O
  // estado é lido AGORA, nunca o que a tela viu ao abrir. Agendado passa: até a
  // hora, algum grupo pode lotar.
  if ("regra" in destino && !scheduledAt) {
    const regra = destino.regra;
    const estados = await listCampaignGroupStates(tenantId, camp.id);
    if (!estados.some((g) => g.naRegra[regra])) {
      return Response.json({ error: NENHUM_GRUPO_NA_REGRA }, { status: 400 });
    }
  }

  try {
    await assertPlanLimit(tenantId, "campaigns:send");
    // Mesmo teto do outro caminho de envio (`/api/broadcasts`). Ficar so num dos
    // dois seria um limite que o cliente contorna trocando de tela. Conta `leads`
    // do tenant, nao grupos: regra ou lista fixa, o teto e o mesmo.
    await assertPlanLimit(tenantId, "contacts:reach");
  } catch (e) {
    if (e instanceof Response) return e;
    throw e;
  }

  // Sem WhatsApp conectado não existe disparo — melhor barrar aqui do que
  // enfileirar e o lojista descobrir depois que nada saiu.
  const session = await getSession(tenantId);
  if (!isLive(session)) {
    return Response.json(
      { error: "WhatsApp desconectado. Reconecte em Conexão antes de disparar." },
      { status: 409 },
    );
  }

  // Quem disparou, pros marcos de ativação. `getRouteTenantContext` resolve o
  // tenant, não o usuário — e marcar como null diria "foi a engine", que é falso.
  const authUserId = (await getSessionClaims())?.authUserId ?? null;

  const funnel = parseFunnelFields(body);
  if (!funnel.ok) return Response.json({ error: funnel.error }, { status: 400 });

  const broadcast = await broadcastsStore.createBroadcast(tenantId, {
    campaign_group_id: camp.id,
    name: camp.name,
    message: messageBody,
    // Regra: `group_ids` fica vazio e quem resolve os grupos é o banco, no envio.
    group_ids: "grupos" in destino ? destino.grupos : [],
    target_rule: "regra" in destino ? destino.regra : null,
    media_id: body.mediaId ? String(body.mediaId) : undefined,
    media_type: mediaType,
    media_name: body.mediaName ? String(body.mediaName) : undefined,
    mention_all: body.mentionAll === true,
    poll,
    ...(funnel.fields ?? {}),
  });

  // Agendado: fica `draft` e quem promove é o worker no horário. Enfileirar aqui
  // dispararia agora — exatamente o bug que este PR corrige.
  if (scheduledAt) {
    const schedule = await schedulesStore.createSchedule(tenantId, {
      broadcast_id: broadcast.id,
      name: camp.name,
      scheduled_at: scheduledAt,
      recurrence: resolveRecurrence(body) as schedulesStore.ScheduleRecurrence,
    });
    // Mesmo buraco do first_dispatch: `first_schedule` só era emitido por
    // /api/schedules, e agendar pela aba não passa por lá.
    void trackFunnelEvent({
      tenantId,
      userId: authUserId,
      event: "first_schedule",
      onlyFirst: true,
      metadata: { broadcastId: broadcast.id, scheduleId: schedule.id },
    });
    return Response.json(toDispatchView(broadcast, camp.slug, schedule), { status: 201 });
  }

  const enqueued = await broadcastsStore.enqueueBroadcast(tenantId, broadcast.id);

  // O fan-out pode voltar `failed` (ex.: todos os grupos escolhidos já no limite
  // do dia). Responder 201 faria a tela dizer "Postado" de um post que não saiu —
  // e não é ativação. O motivo vem do banco, pronto pra mostrar.
  if (enqueued?.status === "failed") {
    return Response.json({ error: enqueued.error ?? "O post não saiu." }, { status: 422 });
  }

  // Marco de ativação. O evento existia, mas só era emitido por /api/dispatch —
  // a rota do motor legado. Migrado o envio pra cá, ele deixou de acontecer e o
  // funil marcava zero disparo mesmo com o lojista disparando.
  void trackFunnelEvent({
    tenantId,
    userId: authUserId,
    event: "first_dispatch",
    onlyFirst: true,
    metadata: { broadcastId: broadcast.id, campaignId: camp.id },
  });

  return Response.json(toDispatchView(enqueued ?? broadcast, camp.slug, null), { status: 201 });
}

// DELETE /api/campanhas/[slug]/messages?id= — remove uma oferta.
export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json({ error: "id obrigatório." }, { status: 400 });

  if (!USE_SUPABASE) {
    const ok = await removeMessage(id);
    if (!ok) return Response.json({ error: "Mensagem não encontrada ou em andamento." }, { status: 404 });
    return Response.json({ ok: true });
  }

  const ctx = await getRouteTenantContext(req, { allowEngine: false });
  assertCampaignOperator(ctx.role, "campaign:edit");

  const broadcast = await broadcastsStore.getBroadcast(ctx.tenantId, id);
  if (!broadcast) return Response.json({ error: "Oferta não encontrada." }, { status: 404 });
  if (broadcast.status === "queued" || broadcast.status === "running") {
    return Response.json(
      { error: "Esta oferta está em andamento. Cancele antes de excluir." },
      { status: 409 },
    );
  }

  await broadcastsStore.deleteBroadcast(ctx.tenantId, id);
  return Response.json({ ok: true });
}

// --- helpers ---

/**
 * O corpo traz lista fixa? Só a forma — quem valida é `lerDestino`, na mesma
 * precedência (`destino` vence `groupIds`). Errar aqui só pode devolver `[]` de
 * extras, o que deixa `lerDestino` mais estrito, nunca mais frouxo.
 */
function trazListaFixa(body: Record<string, unknown>): boolean {
  const destino = body.destino;
  if (destino !== undefined && destino !== null) {
    return typeof destino === "object" && !Array.isArray(destino) && "grupos" in destino;
  }
  return body.groupIds !== undefined && body.groupIds !== null;
}

/**
 * O Avisos de uma comunidade nativa nunca está em `group_ids` (`reconciliar.ts`
 * o tira de propósito), mas é destino legítimo: é o "Enviar pelo Avisos" da aba.
 * Campanha comum não paga a consulta.
 */
async function avisosPermitidos(
  tenantId: string,
  camp: { id: string; whatsapp_community_jid: string | null },
): Promise<string[]> {
  if (!camp.whatsapp_community_jid) return [];
  const comunidade = (await listarComunidades(tenantId)).find((c) => c.id === camp.id);
  return comunidade?.avisoGroupId ? [comunidade.avisoGroupId] : [];
}

function parsePoll(raw: unknown): { question: string; options: string[] } | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const p = raw as { question?: unknown; options?: unknown };
  const question = String(p.question ?? "").trim();
  const options = Array.isArray(p.options) ? p.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 12) : [];
  if (!question || options.length < 2) return undefined;
  return { question, options };
}

/** Agendamento só vale se for data real; passado vira erro em vez de sumir. */
function parseScheduledAt(raw: unknown): string | undefined {
  if (!raw) return undefined;
  const ts = new Date(String(raw));
  return Number.isNaN(ts.getTime()) ? undefined : ts.toISOString();
}

function resolveRecurrence(body: Record<string, unknown>): string {
  const raw = String(body.recurrence ?? "");
  return ["none", "daily", "weekly"].includes(raw) ? raw : "none";
}

/** Tipo gravado no store JSON do dev; a mídia já vem resolvida por `resolvePostMediaType`. */
function resolveType(body: Record<string, unknown>, mediaType: "image" | "video" | "audio" | "file" | undefined): CampaignMessage["type"] {
  if (body.poll) return "poll";
  return mediaType ?? "text";
}
