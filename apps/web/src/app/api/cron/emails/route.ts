import { getSupabaseAdmin } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/email/send";
import {
  nudgeConnectEmail,
  disconnectAlertEmail,
  disconnectAlertPrivadoEmail,
  weeklyReportEmail,
  activationD3Email,
  activationD7Email,
  activationD14Email,
  activationD21Email,
  broadcastFailedEmail,
  inactivityRiskEmail,
  groupAdminRiskEmail,
  resumoDaJornadaEmail,
  type WeeklyReportStats,
} from "@/lib/email/templates";
import { activationMarkerForAge, activationNotificationType, type ActivationMarker } from "@/lib/email/activation-cadence";
import { canSendAlert } from "@/lib/email/alert-optout";
import { podeEnviar, temPlano } from "@/lib/email/cron-recipients";
import { broadcastFailedNotice, falhasParaAvisar, falhasPorLoja } from "@/lib/email/broadcast-failed-copy";
import { isCronAuthorized } from "@/lib/cron-auth";
import { getInstanceHealth } from "@/lib/stores/instance-health";
import { summarizeProtection } from "@/lib/groups/admin-protection";
import { listGroupsForProtection } from "@/lib/stores/groups";
import { countEntriesBetween, entradasEntre } from "@/lib/stores/leads";
import { ALERTA_DO_NUMERO, numerosCaidos, type NumeroDaLoja } from "@/lib/email/numero-caido";
import { getAppUrl } from "@/lib/environment";
import { avisarLinksParados } from "@/lib/email/cron-link-parado";
import { avisarConvitesQuebrados } from "@/lib/email/cron-convite-quebrado";
import { orcamentoDoResumo } from "@/lib/email/cron-resumo-jornada";
import { nomeDaSemana, ultimaSemanaFechada } from "@/lib/jornada/resumo-semanal";
import { hasPermission, type TenantRole } from "@/lib/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CRON_SECRET = process.env.CRON_SECRET || "";
const SP_TZ = "America/Sao_Paulo";

/**
 * GET /api/cron/emails
 * Chamado por Vercel Cron (vercel.json) com Authorization Bearer.
 *
 * Jobs:
 * 1. Nudge: 24h sem conectar WhatsApp → envia email
 * 2. Cadência de ativação: por idade da conta (D3/D7/D14/D21) → envia email
 * 3. Disconnect alert: número dos grupos ou do atendimento desconectado há mais de 2h → envia email
 * 4. Relatório semanal: só às segundas (America/Sao_Paulo) → envia resumo da semana anterior.
 *    Loja com a Jornada recebe o resumo dela (vendido, origens, onde pararam e uma ação); se o
 *    relatório falhar ou passar do tempo, recebe o mesmo das outras
 * 5. Disparo falho: broadcast que virou `failed` nas últimas 24h → envia email
 * 6. Risco dos 14 dias: sessão conectada mas em silêncio → avisa antes do corte
 * 7. Grupo sem segundo admin: se o número cair, a lista fica órfã → avisa
 * 8. Link parado: campanha com clique nos últimos 3 dias cujo link agora não manda
 *    ninguém para grupo (sem grupo, sem convite, sem admin, cheio sem lista de
 *    espera) → avisa, 1 por campanha por dia (lib/email/cron-link-parado.ts)
 * 9. Convite quebrado: campanha não encerrada com grupo que a última revisão de
 *    convite marcou `broken` → avisa, 1 por campanha por semana. Só lê o veredito
 *    gravado, não consulta o WhatsApp (lib/email/cron-convite-quebrado.ts)
 *
 * O e-mail de fim de teste (`trialEndingEmail`) não sai daqui: desde 03/10/2026 quem
 * o dispara é o webhook do Stripe (`customer.subscription.trial_will_end`).
 */

// Escolhe o template do marco de cadência. D3 precisa do total de cliques do tenant.
async function buildActivationEmail(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  tenantId: string,
  marker: ActivationMarker,
  name: string,
  appUrl: string,
): Promise<{ subject: string; html: string }> {
  if (marker === 3) {
    const { data: links } = await supabase.from("tracked_links").select("clicks").eq("tenant_id", tenantId);
    const clicks = (links ?? []).reduce((sum, l) => sum + Number(l.clicks ?? 0), 0);
    return activationD3Email(name, appUrl, clicks);
  }
  if (marker === 7) return activationD7Email(name, appUrl);
  if (marker === 14) return activationD14Email(name, appUrl);
  return activationD21Email(name, appUrl);
}

// O cron da Vercel roda em UTC. O vercel.json agenda de hora em hora entre 11:07 e
// 23:07 UTC = 08:07 a 20:07 em São Paulo (sem horário de verão desde 2019, offset
// fixo -03:00). A janela para antes da meia-noite UTC de propósito: o dedupe
// "1 por dia" dos Jobs 3 e 5 corta na meia-noite UTC (21h em SP), e uma rodada
// depois disso mandaria o segundo e-mail do mesmo dia local. Fora do horário
// comercial nada sai — ativação e relatório de madrugada viram spam.
// new Date().getDay() daria o dia da semana em UTC, que pode divergir do dia
// local; por isso lemos o dia via Intl com timeZone explícito.
function saoPauloDateParts(date: Date): { year: number; month: number; day: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SP_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdayIndex: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    weekday: weekdayIndex[get("weekday")] ?? -1,
  };
}

function saoPauloMidnightUtc(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 3, 0, 0, 0));
}

function isMondayInSaoPaulo(date: Date): boolean {
  return saoPauloDateParts(date).weekday === 1;
}

type WeekWindows = {
  currentWeekStartIso: string;
  currentWeekEndIso: string;
  previousWeekStartIso: string;
  weekLabel: string;
};

// Semana de referência = a que acabou de fechar (segunda a domingo anteriores
// a hoje). currentWeekEndIso é hoje 00:00 em SP: fim exclusivo da janela E,
// coincidentemente, o corte usado pro dedupe (nada enviado hoje ainda).
function weekWindowsInSaoPaulo(now: Date): WeekWindows {
  const { year, month, day } = saoPauloDateParts(now);
  const todayStart = saoPauloMidnightUtc(year, month, day);
  const currentWeekEnd = todayStart;
  const currentWeekStart = new Date(currentWeekEnd.getTime() - 7 * 24 * 60 * 60 * 1000);
  const previousWeekStart = new Date(currentWeekEnd.getTime() - 14 * 24 * 60 * 60 * 1000);
  const lastDayOfWeek = new Date(currentWeekEnd.getTime() - 24 * 60 * 60 * 1000);

  const dayFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: SP_TZ, day: "2-digit" });
  const dayMonthFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: SP_TZ, day: "2-digit", month: "long" });
  const weekLabel = `${dayFmt.format(currentWeekStart)} a ${dayMonthFmt.format(lastDayOfWeek)}`;

  return {
    currentWeekStartIso: currentWeekStart.toISOString(),
    currentWeekEndIso: currentWeekEnd.toISOString(),
    previousWeekStartIso: previousWeekStart.toISOString(),
    weekLabel,
  };
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Linhas de uma consulta; erro vira exceção, nunca uma semana zerada no e-mail. */
function linhas<T>({ data, error }: { data: T[] | null; error: { message: string } | null }): T[] {
  if (error) throw new Error(error.message);
  return data ?? [];
}

async function buildWeeklyStats(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  tenantId: string,
  windows: WeekWindows,
): Promise<WeeklyReportStats> {
  const { currentWeekStartIso, currentWeekEndIso, previousWeekStartIso, weekLabel } = windows;

  // Entradas paginadas e contadas no banco: uma consulta só parava nas 1000
  // linhas do PostgREST, e o e-mail dizia "1000 novos contatos" para semana de 1498.
  const [currentLeads, previousLeadsCount, currentOrders, previousOrders, links] = await Promise.all([
    entradasEntre(tenantId, currentWeekStartIso, currentWeekEndIso),
    countEntriesBetween(tenantId, previousWeekStartIso, currentWeekStartIso),
    supabase
      .from("orders")
      .select("value")
      .eq("tenant_id", tenantId)
      .gte("created_at", currentWeekStartIso)
      .lt("created_at", currentWeekEndIso),
    supabase
      .from("orders")
      .select("value")
      .eq("tenant_id", tenantId)
      .gte("created_at", previousWeekStartIso)
      .lt("created_at", currentWeekStartIso),
    supabase.from("tracked_links").select("clicks").eq("tenant_id", tenantId),
  ]);

  const currentOrderRows = linhas(currentOrders);
  const previousOrderRows = linhas(previousOrders);

  const revenue = currentOrderRows.reduce((sum, o) => sum + Number(o.value ?? 0), 0);
  const previousRevenue = previousOrderRows.reduce((sum, o) => sum + Number(o.value ?? 0), 0);
  const clicksTotal = linhas(links).reduce((sum, l) => sum + Number(l.clicks ?? 0), 0);

  let topGroup: { name: string; count: number } | null = null;
  for (const [name, count] of currentLeads.porGrupo) {
    if (!topGroup || count > topGroup.count) topGroup = { name, count };
  }

  return {
    weekLabel,
    newContacts: currentLeads.total,
    newContactsChangePct: pctChange(currentLeads.total, previousLeadsCount),
    ordersCount: currentOrderRows.length,
    ordersChangePct: pctChange(currentOrderRows.length, previousOrderRows.length),
    revenue,
    revenueChangePct: pctChange(revenue, previousRevenue),
    clicksTotal,
    topGroup,
  };
}

export async function GET(req: Request) {
  if (!isCronAuthorized(req.headers.get("authorization"), CRON_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  const appUrl = getAppUrl();
  const results = { nudge_sent: 0, disconnect_sent: 0, activation_sent: 0, weekly_sent: 0, broadcast_sent: 0, inactivity_sent: 0, group_admin_sent: 0, link_parado_sent: 0, convite_quebrado_sent: 0, errors: 0 };

  // Toda checagem "já enviei?" (e "já conectou?") passa por aqui: erro de
  // leitura é logado e contado, e quem decide é `podeEnviar` — erro não envia.
  const liberado = (
    job: string,
    tenantId: string,
    leitura: { data: unknown[] | null; error: { message: string } | null },
  ): boolean => {
    if (leitura.error) {
      console.error(`[cron] ${job}: falha no dedupe de ${tenantId}:`, leitura.error.message);
      results.errors++;
    }
    return podeEnviar(leitura);
  };

  // --- Job 1: 24h sem conectar ---
  // Tenants criados há 24-48h sem nenhum heartbeat de session
  const now = new Date();
  const h24Ago = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const h48Ago = new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString();

  const { data: recentOrgs } = await supabase
    .from("organizations")
    .select("id, name, created_at")
    .gte("created_at", h48Ago)
    .lte("created_at", h24Ago);

  for (const org of recentOrgs ?? []) {
    // Já conectou? Dois sinais: o marco do funil e o `connected_at` da
    // instância, que a RPC da Evolution grava na 1ª conexão e nunca zera. O
    // marco só passou a sair do webhook da Evolution em 16/10/2026 — sem o
    // segundo sinal, quem conectou antes disso ainda receberia o lembrete.
    const funnelEvent = await supabase
      .from("funnel_events")
      .select("id")
      .eq("tenant_id", org.id)
      .eq("event_name", "qr_connected")
      .limit(1);
    if (!liberado("nudge_connect", org.id, funnelEvent)) continue;

    const connected = await supabase
      .from("instances")
      .select("id")
      .eq("tenant_id", org.id)
      .not("connected_at", "is", null)
      .limit(1);
    if (!liberado("nudge_connect", org.id, connected)) continue;

    // Checa se já mandou esse email
    const alreadySent = await supabase
      .from("notifications")
      .select("id")
      .eq("tenant_id", org.id)
      .eq("type", "nudge_connect")
      .limit(1);
    if (!liberado("nudge_connect", org.id, alreadySent)) continue;

    // Busca owner email
    const { data: owner } = await supabase
      .from("memberships")
      .select("user_id")
      .eq("tenant_id", org.id)
      .eq("role", "owner")
      .maybeSingle();

    if (!owner) continue;

    const { data: userData } = await supabase.auth.admin.getUserById(owner.user_id);
    const email = userData.user?.email;
    const name = userData.user?.user_metadata?.name || "lojista";

    if (!email) continue;

    const tpl = nudgeConnectEmail(name, appUrl);
    const sent = await sendEmail({
      to: email,
      subject: tpl.subject,
      html: tpl.html,
      tenantId: org.id,
      kind: "nudge_connect",
    });

    if (sent) {
      results.nudge_sent++;
      // Registra como notification pra não mandar de novo
      const { error: notifError } = await supabase.from("notifications").insert({
        tenant_id: org.id,
        user_id: owner.user_id,
        type: "nudge_connect",
        title: "Lembrete: conectar WhatsApp",
        body: "Enviamos um email lembrando de conectar.",
      });
      if (notifError) {
        console.error(`[cron] nudge_connect: enviado para ${org.id} mas notification não registrada:`, notifError.message);
        results.errors++;
      }
    } else {
      results.errors++;
    }
  }

  // --- Job 2: Cadência de ativação dos 30 dias (D3/D7/D14/D21) ---
  // Substitui o antigo e-mail de trial. Por idade da conta, manda o e-mail do
  // marco vigente — 1× por marco (dedupe em notifications). Só contas de 3-28 dias.
  const DAY_MS = 24 * 60 * 60 * 1000;
  const cadenceOldest = new Date(now.getTime() - 28 * DAY_MS).toISOString();
  const cadenceNewest = new Date(now.getTime() - 3 * DAY_MS).toISOString();

  const { data: cadenceOrgs } = await supabase
    .from("organizations")
    .select("id, created_at")
    .gte("created_at", cadenceOldest)
    .lte("created_at", cadenceNewest);

  for (const org of cadenceOrgs ?? []) {
    const ageDays = Math.floor((now.getTime() - new Date(org.created_at).getTime()) / DAY_MS);
    const marker = activationMarkerForAge(ageDays);
    if (!marker) continue;

    const notifType = activationNotificationType(marker);
    const alreadySent = await supabase
      .from("notifications")
      .select("id")
      .eq("tenant_id", org.id)
      .eq("type", notifType)
      .limit(1);
    if (!liberado(notifType, org.id, alreadySent)) continue;

    const { data: owner } = await supabase
      .from("memberships")
      .select("user_id")
      .eq("tenant_id", org.id)
      .eq("role", "owner")
      .maybeSingle();

    if (!owner) continue;

    const { data: userData } = await supabase.auth.admin.getUserById(owner.user_id);
    const email = userData.user?.email;
    const name = userData.user?.user_metadata?.name || "lojista";

    if (!email) continue;

    const tpl = await buildActivationEmail(supabase, org.id, marker, name, appUrl);
    const sent = await sendEmail({
      to: email,
      subject: tpl.subject,
      html: tpl.html,
      tenantId: org.id,
      kind: "activation",
    });

    if (sent) {
      results.activation_sent++;
      const { error: notifError } = await supabase.from("notifications").insert({
        tenant_id: org.id,
        user_id: owner.user_id,
        type: notifType,
        title: `Dica de ativação (D${marker})`,
        body: "Enviamos uma dica por e-mail pra você aproveitar melhor a Girumo.",
      });
      if (notifError) {
        console.error(`[cron] ${notifType}: enviado para ${org.id} mas notification não registrada:`, notifError.message);
        results.errors++;
      }
    } else {
      results.errors++;
    }
  }

  // --- Quem tem plano valendo (Jobs 3, 4, 6 e 7) ---
  // Os avisos recorrentes varriam todas as organizations: quem cancelava seguia
  // recebendo "WhatsApp desconectado" todo dia e o relatório toda segunda, para
  // sempre. Mesma regra do 402 (`subscriptionAccess`). Jobs 1 e 2 são onboarding
  // de conta nova e o 5 só dispara em loja que acabou de disparar: ficam de fora.
  // Uma leitura por loja, guardada para os jobs seguintes da mesma rodada. Erro
  // na leitura = essa loja não recebe nesta rodada; a próxima é daqui a 1 hora.
  const planoPorLoja = new Map<string, boolean>();
  const temPlanoValendo = async (tenantId: string): Promise<boolean> => {
    const guardado = planoPorLoja.get(tenantId);
    if (guardado !== undefined) return guardado;
    // `subscriptions` tem unique(tenant_id): `maybeSingle` vale.
    const { data, error } = await supabase
      .from("subscriptions")
      .select("status, metadata, current_period_end")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (error) {
      console.error(`[cron] falha lendo a assinatura de ${tenantId} — avisos recorrentes pulados nesta rodada:`, error.message);
      results.errors++;
    }
    const liberada = !error && temPlano(data, now);
    planoPorLoja.set(tenantId, liberada);
    return liberada;
  };

  // --- Job 3: número desconectado há mais de 2h (o dos grupos e o do atendimento) ---
  const todayStartISO = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

  const { data: disconnectOrgs } = await supabase.from("organizations").select("id, name");

  for (const org of disconnectOrgs ?? []) {
    if (!(await temPlanoValendo(org.id))) continue;

    const { data: instanceRows } = await supabase
      .from("instances")
      .select("status, updated_at, disconnected_at, purpose")
      .eq("tenant_id", org.id)
      .order("updated_at", { ascending: false })
      .limit(20);

    // Sem linha nenhuma (ou nunca desconectou) = onboarding, não desconexão — pula.
    let caidos = numerosCaidos(instanceRows ?? [], now.getTime());
    if (caidos.length === 0) continue;

    // Opt-out do lojista. Lido antes do dedupe e da busca do dono: quem desligou
    // não precisa custar mais três queries por dia.
    const { data: prefs, error: prefsError } = await supabase
      .from("tenant_settings")
      .select("disconnect_alert_enabled, recuperar_enabled, rastreio_enabled")
      .eq("tenant_id", org.id)
      .maybeSingle();

    // O erro é contado e logado aqui, mas quem decide enviar ou não é sempre
    // canSendAlert — uma regra só, testada, para os dois jobs.
    if (prefsError) {
      console.error(`[cron] disconnect_alert: falha lendo tenant_settings de ${org.id}:`, prefsError.message);
      results.errors++;
    }
    if (!canSendAlert({ value: prefs?.disconnect_alert_enabled, error: prefsError })) continue;

    // O número do atendimento só existe com o add-on (Recuperar ou Rastreio).
    if (prefs?.recuperar_enabled !== true && prefs?.rastreio_enabled !== true) {
      caidos = caidos.filter((numero) => numero !== "privado");
    }

    // Dedup: no máximo 1 alerta de desconexão por tipo, por tenant, por dia.
    const pendentes: NumeroDaLoja[] = [];
    for (const numero of caidos) {
      const sentToday = await supabase
        .from("notifications")
        .select("id")
        .eq("tenant_id", org.id)
        .eq("type", ALERTA_DO_NUMERO[numero].type)
        .gte("created_at", todayStartISO)
        .limit(1);
      if (liberado(ALERTA_DO_NUMERO[numero].type, org.id, sentToday)) pendentes.push(numero);
    }
    if (pendentes.length === 0) continue;

    const { data: owner } = await supabase
      .from("memberships")
      .select("user_id")
      .eq("tenant_id", org.id)
      .eq("role", "owner")
      .maybeSingle();
    if (!owner) continue;

    const { data: userData } = await supabase.auth.admin.getUserById(owner.user_id);
    const email = userData.user?.email;
    const name = userData.user?.user_metadata?.name || "lojista";
    if (!email) continue;

    for (const numero of pendentes) {
      const alerta = ALERTA_DO_NUMERO[numero];
      const tpl = numero === "grupos" ? disconnectAlertEmail(name, appUrl) : disconnectAlertPrivadoEmail(name, appUrl);
      const sent = await sendEmail({
        to: email,
        subject: tpl.subject,
        html: tpl.html,
        tenantId: org.id,
        kind: alerta.kind,
      });

      if (sent) {
        results.disconnect_sent++;
        const { error: notifError } = await supabase.from("notifications").insert({
          tenant_id: org.id,
          user_id: owner.user_id,
          type: alerta.type,
          title: alerta.title,
          body: alerta.body,
          ...(alerta.href ? { href: alerta.href } : {}),
        });
        if (notifError) {
          console.error(`[cron] ${alerta.type}: enviado para ${org.id} mas notification não registrada:`, notifError.message);
          results.errors++;
        }
      } else {
        results.errors++;
      }
    }
  }

  // --- Job 4: Relatório semanal (só segundas, America/Sao_Paulo) ---
  if (isMondayInSaoPaulo(now)) {
    const windows = weekWindowsInSaoPaulo(now);
    const semana = ultimaSemanaFechada(now);
    const resumoDaJornada = orcamentoDoResumo();

    const { data: allOrgs } = await supabase.from("organizations").select("id");

    for (const org of allOrgs ?? []) {
      if (!(await temPlanoValendo(org.id))) continue;

      // Opt-out: sem linha em tenant_settings = habilitado por padrão; erro de
      // leitura = não envia. A regra vive em canSendAlert (ver alert-optout.ts).
      const { data: settings, error: settingsError } = await supabase
        .from("tenant_settings")
        .select("weekly_report_enabled, journey_enabled")
        .eq("tenant_id", org.id)
        .maybeSingle();

      if (settingsError) {
        console.error(`[cron] weekly_report: falha lendo tenant_settings de ${org.id}:`, settingsError.message);
        results.errors++;
      }
      if (!canSendAlert({ value: settings?.weekly_report_enabled, error: settingsError })) continue;

      // Já enviado nesta semana? (dedupe: notification criada de hoje em diante)
      // Se a checagem falhar não dá pra saber se já foi — pula, porque reenviar
      // é pior que atrasar o relatório uma semana.
      const alreadySent = await supabase
        .from("notifications")
        .select("id")
        .eq("tenant_id", org.id)
        .eq("type", "weekly_report")
        .gte("created_at", windows.currentWeekEndIso)
        .limit(1);
      if (!liberado("weekly_report", org.id, alreadySent)) continue;

      const { data: owner } = await supabase
        .from("memberships")
        .select("user_id, role")
        .eq("tenant_id", org.id)
        .eq("role", "owner")
        .maybeSingle();

      if (!owner) continue;

      const { data: userData } = await supabase.auth.admin.getUserById(owner.user_id);
      const email = userData.user?.email;
      const name = userData.user?.user_metadata?.name || "lojista";

      if (!email) continue;

      // Gasto só para quem tem `ads:manage`; papel que não veio conta como sem.
      const resumo =
        settings?.journey_enabled === true
          ? await resumoDaJornada(org.id, semana, !!owner.role && hasPermission(owner.role as TenantRole, "ads:manage"))
          : null;

      let tpl: { subject: string; html: string };
      if (resumo) {
        tpl = resumoDaJornadaEmail(name, appUrl, nomeDaSemana(semana), resumo);
      } else {
        // Sem os números da semana não manda: número errado no e-mail é pior que
        // atrasar o relatório. Sem notificação gravada, a próxima rodada tenta de novo.
        let stats: WeeklyReportStats;
        try {
          stats = await buildWeeklyStats(supabase, org.id, windows);
        } catch (e) {
          console.error(`[cron] weekly_report: falha montando o resumo de ${org.id}:`, (e as Error).message);
          results.errors++;
          continue;
        }
        tpl = weeklyReportEmail(name, appUrl, stats);
      }
      const sent = await sendEmail({
        to: email,
        subject: tpl.subject,
        html: tpl.html,
        tenantId: org.id,
        kind: "weekly",
      });

      if (sent) {
        results.weekly_sent++;
        // Se o registro falhar o e-mail já foi — o dedupe da próxima rodada
        // não vai encontrar nada e reenviaria. Precisa aparecer no resultado.
        const { error: notifError } = await supabase.from("notifications").insert({
          tenant_id: org.id,
          user_id: owner.user_id,
          type: "weekly_report",
          title: "Relatório semanal",
          body: "Enviamos o resumo semanal por e-mail.",
        });
        if (notifError) {
          console.error(`[cron] weekly_report: enviado para ${org.id} mas notification não registrada:`, notifError.message);
          results.errors++;
        }
      } else {
        results.errors++;
      }
    }
  }

  // --- Job 5: Disparos que falharam nas últimas 24h ---
  // Sem isto o disparo morre calado: o status vira `failed` no banco e o lojista
  // só descobre se abrir a tela. Uma query pra base toda, agrupada em memória —
  // varrer tenant por tenant custaria uma query por organização todo dia.
  const failedSince = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const lidoEm = new Date().toISOString();

  const { data: failedBroadcasts, error: failedError } = await supabase
    .from("broadcasts")
    .select("tenant_id, name, error, updated_at")
    .eq("status", "failed")
    .gte("updated_at", failedSince)
    .order("updated_at", { ascending: false });

  if (failedError) {
    console.error("[cron] broadcast_failed: falha lendo broadcasts:", failedError.message);
    results.errors++;
  }

  for (const [tenantId, posts] of falhasPorLoja(failedBroadcasts ?? [])) {
    const { data: prefs, error: prefsError } = await supabase
      .from("tenant_settings")
      .select("broadcast_alert_enabled")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (prefsError) {
      console.error(`[cron] broadcast_failed: falha lendo tenant_settings de ${tenantId}:`, prefsError.message);
      results.errors++;
    }
    if (!canSendAlert({ value: prefs?.broadcast_alert_enabled, error: prefsError })) continue;

    // Dedup: no máximo 1 aviso por tenant por dia, e cada disparo num aviso só. A janela de
    // leitura é de 24h, então sem isto o que falhou ontem voltaria no e-mail desta manhã.
    const avisos = await supabase
      .from("notifications")
      .select("created_at")
      .eq("tenant_id", tenantId)
      .eq("type", "broadcast_failed")
      .gte("created_at", failedSince)
      .order("created_at", { ascending: false })
      .limit(1);
    const deHoje = avisos.data?.filter((a) => Date.parse(a.created_at) >= Date.parse(todayStartISO)) ?? null;
    if (!liberado("broadcast_failed", tenantId, { data: deHoje, error: avisos.error })) continue;

    const { falharam, semConfirmacao } = falhasParaAvisar(posts, avisos.data?.[0]?.created_at);
    if (falharam.length + semConfirmacao.length === 0) continue;

    const { data: owner } = await supabase
      .from("memberships")
      .select("user_id")
      .eq("tenant_id", tenantId)
      .eq("role", "owner")
      .maybeSingle();
    if (!owner) continue;

    const { data: userData } = await supabase.auth.admin.getUserById(owner.user_id);
    const email = userData.user?.email;
    const name = userData.user?.user_metadata?.name || "lojista";
    if (!email) continue;

    // A rota é daqui, não do template: o vocabulário público não usa o termo
    // que dá nome a ela (ver comentário em broadcastFailedEmail).
    const tpl = broadcastFailedEmail(name, `${appUrl}/painel/disparos`, falharam, semConfirmacao);
    const sent = await sendEmail({
      to: email,
      subject: tpl.subject,
      html: tpl.html,
      tenantId: tenantId,
      kind: "broadcast_failed",
    });

    if (sent) {
      results.broadcast_sent++;
      const { error: notifError } = await supabase.from("notifications").insert({
        tenant_id: tenantId,
        user_id: owner.user_id,
        type: "broadcast_failed",
        ...broadcastFailedNotice(falharam.length, semConfirmacao.length),
        href: "/painel/disparos",
        // A hora da leitura, não a do envio: o que falhar entre as duas entra no próximo aviso.
        created_at: lidoEm,
      });
      if (notifError) {
        console.error(
          `[cron] broadcast_failed: e-mail enviado para ${tenantId} mas notification não registrada:`,
          notifError.message,
        );
      }
    } else {
      results.errors++;
    }
  }

  // --- Job 6: risco de desconexão pela regra dos 14 dias ---
  //
  // O Job 3 avisa DEPOIS que caiu. Este avisa ANTES: o WhatsApp derruba todos
  // os aparelhos conectados quando o celular principal passa 14 dias sem abrir
  // o app, e nada nesse corte gera erro — a operação só para. Nenhum
  // concorrente avisa disso.
  //
  // A regra do que é "silêncio" mora em lib/instance-health.ts e é a MESMA que
  // a tela usa. Duas cópias divergiriam, e aí o e-mail diria uma coisa e a tela
  // outra sobre o mesmo número.
  const inactivityDedupeISO = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString();

  const { data: riskOrgs } = await supabase.from("organizations").select("id, name");

  for (const org of riskOrgs ?? []) {
    if (!(await temPlanoValendo(org.id))) continue;

    let emRisco;
    try {
      const numbers = await getInstanceHealth(org.id);
      emRisco = numbers.find((n) => n.silence?.shouldWarn);
    } catch (e) {
      console.error(`[cron] inactivity_risk: falha lendo saúde de ${org.id}:`, e);
      results.errors++;
      continue;
    }
    if (!emRisco?.silence) continue;

    // Mesmo opt-out do alerta de desconexão: quem desligou o aviso de queda não
    // quer o aviso de que a queda está chegando. Fail-closed em erro de leitura.
    const { data: prefs, error: prefsError } = await supabase
      .from("tenant_settings")
      .select("disconnect_alert_enabled")
      .eq("tenant_id", org.id)
      .maybeSingle();

    if (prefsError) {
      console.error(`[cron] inactivity_risk: falha lendo tenant_settings de ${org.id}:`, prefsError.message);
      results.errors++;
    }
    if (!canSendAlert({ value: prefs?.disconnect_alert_enabled, error: prefsError })) continue;

    // Dedupe de 3 dias: a janela de aviso tem ~4 dias, então o lojista recebe
    // no máximo dois. Um alerta diário sobre o mesmo fato vira ruído e ensina a
    // ignorar justamente o e-mail que precisa ser lido.
    const avisado = await supabase
      .from("notifications")
      .select("id")
      .eq("tenant_id", org.id)
      .eq("type", "inactivity_risk")
      .gte("created_at", inactivityDedupeISO)
      .limit(1);
    if (!liberado("inactivity_risk", org.id, avisado)) continue;

    const { data: owner } = await supabase
      .from("memberships")
      .select("user_id")
      .eq("tenant_id", org.id)
      .eq("role", "owner")
      .maybeSingle();
    if (!owner) continue;

    const { data: userData } = await supabase.auth.admin.getUserById(owner.user_id);
    const email = userData.user?.email;
    const name = userData.user?.user_metadata?.name || "lojista";
    if (!email) continue;

    const diasRestantes = emRisco.silence.daysLeft;
    const tpl = inactivityRiskEmail(name, appUrl, diasRestantes);
    const sent = await sendEmail({
      to: email,
      subject: tpl.subject,
      html: tpl.html,
      tenantId: org.id,
      kind: "inactivity_risk",
    });

    if (sent) {
      results.inactivity_sent++;
      const { error: notifError } = await supabase.from("notifications").insert({
        tenant_id: org.id,
        user_id: owner.user_id,
        type: "inactivity_risk",
        title:
          diasRestantes > 0
            ? `Abra o WhatsApp no celular — faltam ~${diasRestantes} dias`
            : "Abra o WhatsApp no celular — risco de desconexão agora",
        body: "Sem atividade no seu número há dias. O WhatsApp desconecta todos os aparelhos aos 14 dias — abrir o app no celular zera a contagem.",
        href: "/painel/conectar",
      });
      if (notifError) {
        console.error(
          `[cron] inactivity_risk: e-mail enviado para ${org.id} mas notification não registrada:`,
          notifError.message,
        );
      }
    } else {
      results.errors++;
    }
  }

  // --- Job 7: grupo que depende de um único administrador ---
  //
  // O Job 6 avisa que o número pode cair. Este avisa o que se PERDE quando ele
  // cai: um grupo sem nenhum admin operável não volta — o WhatsApp não tem
  // endpoint que devolva a administração, e os membros não se reextraem de fora.
  //
  // Sem prazo, ao contrário dos 14 dias: é um estado, não uma contagem
  // regressiva. Por isso o dedupe é largo (14 dias) — o lojista que decidiu não
  // promover ninguém não precisa ouvir isso toda semana.
  const adminRiskDedupeISO = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString();

  const { data: adminRiskOrgs } = await supabase.from("organizations").select("id, name");

  for (const org of adminRiskOrgs ?? []) {
    if (!(await temPlanoValendo(org.id))) continue;

    let resumo;
    try {
      resumo = summarizeProtection(await listGroupsForProtection(org.id));
    } catch (e) {
      console.error(`[cron] group_admin_risk: falha lendo grupos de ${org.id}:`, e);
      results.errors++;
      continue;
    }
    if (resumo.semBackup === 0) continue;

    // Mesmo opt-out da família de alertas de queda: quem desligou o aviso de
    // que o número pode cair não quer o aviso da consequência dele. Fail-closed
    // em erro de leitura.
    const { data: prefs, error: prefsError } = await supabase
      .from("tenant_settings")
      .select("disconnect_alert_enabled")
      .eq("tenant_id", org.id)
      .maybeSingle();

    if (prefsError) {
      console.error(`[cron] group_admin_risk: falha lendo tenant_settings de ${org.id}:`, prefsError.message);
      results.errors++;
    }
    if (!canSendAlert({ value: prefs?.disconnect_alert_enabled, error: prefsError })) continue;

    const avisado = await supabase
      .from("notifications")
      .select("id")
      .eq("tenant_id", org.id)
      .eq("type", "group_admin_risk")
      .gte("created_at", adminRiskDedupeISO)
      .limit(1);
    if (!liberado("group_admin_risk", org.id, avisado)) continue;

    const { data: owner } = await supabase
      .from("memberships")
      .select("user_id")
      .eq("tenant_id", org.id)
      .eq("role", "owner")
      .maybeSingle();
    if (!owner) continue;

    const { data: userData } = await supabase.auth.admin.getUserById(owner.user_id);
    const email = userData.user?.email;
    const name = userData.user?.user_metadata?.name || "lojista";
    if (!email) continue;

    const tpl = groupAdminRiskEmail(name, appUrl, resumo.semBackup, resumo.membrosEmRisco);
    const sent = await sendEmail({
      to: email,
      subject: tpl.subject,
      html: tpl.html,
      tenantId: org.id,
      kind: "group_admin_risk",
    });

    if (sent) {
      results.group_admin_sent++;
      const { error: notifError } = await supabase.from("notifications").insert({
        tenant_id: org.id,
        user_id: owner.user_id,
        type: "group_admin_risk",
        title:
          resumo.semBackup === 1
            ? "1 grupo seu depende só do seu número"
            : `${resumo.semBackup} grupos seus dependem só do seu número`,
        body: "Você é o único administrador. Se o número cair, esses grupos ficam sem dono e a lista não se recupera — promova alguém de confiança a administrador.",
        href: "/painel/conectar",
      });
      if (notifError) {
        console.error(
          `[cron] group_admin_risk: e-mail enviado para ${org.id} mas notification não registrada:`,
          notifError.message,
        );
      }
    } else {
      results.errors++;
    }
  }

  // --- Job 8: link de campanha que parou de mandar gente para grupo ---
  // A aba "Link e cliques" já explica o motivo, mas só para quem abre a aba; o
  // clique do anúncio se perde até lá. Mora em lib/email/cron-link-parado.ts.
  const linkParado = await avisarLinksParados({ supabase, appUrl, now, todayStartISO, temPlanoValendo, liberado });
  results.link_parado_sent += linkParado.enviados;
  results.errors += linkParado.erros;

  // --- Job 9: grupo de campanha com o convite quebrado ---
  // O painel mostra o veredito da revisão, mas só para quem abre a campanha; quem
  // clica no anúncio cai num convite que não abre. Mora em lib/email/cron-convite-quebrado.ts.
  const conviteQuebrado = await avisarConvitesQuebrados({ supabase, appUrl, now, todayStartISO, temPlanoValendo, liberado });
  results.convite_quebrado_sent += conviteQuebrado.enviados;
  results.errors += conviteQuebrado.erros;

  return Response.json({
    ok: true,
    ...results,
    timestamp: now.toISOString(),
  });
}
