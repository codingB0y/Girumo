import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { podeEnviar } from "@/lib/email/cron-recipients";
import { girar } from "@/lib/jornada/gasto/ritmo";
import { emParalelo } from "@/lib/jornada/rodada";
import { campanhasParadas, gruposSemConvite } from "@/lib/notifications/alertas";
import { avisarFontesParadas } from "@/lib/stores/jornada-alertas";
import { lojasComJornada } from "@/lib/stores/jornada-fontes";
import { avisarPrejuizos } from "@/lib/stores/jornada-prejuizo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Os avisos de prejuízo leem 33 dias de visitas por loja. */
export const maxDuration = 300;
/** Depois disto não começa outra loja na Jornada: a margem é para as que estão no meio. */
const ORCAMENTO_MS = 240_000;
const LOJAS_JUNTAS = 4;

/**
 * GET /api/notifications/alerts
 *
 * Verifica condições operacionais e cria notificações automáticas.
 * Pode ser chamado por cron (Vercel Cron) ou engine.
 *
 * Alertas:
 * 1. Grupo ≥ 90% capacidade → "Grupo quase cheio"
 * 2. Campanha sem cliques em 3 dias → "Campanha parada"
 * 3. Campanha sem link de convite em grupos → "Configure convites"
 * 4. Só com a Jornada ligada: etiqueta, Bling ou Yampi sem sinal há 24 h (`lib/jornada/fonte-parada.ts`)
 * 5. Só com a Jornada ligada: os avisos que evitam prejuízo (`lib/jornada/avisos-prejuizo.ts`), depois do 4, que eles leem
 *
 * O 4 e o 5 rodam depois dos outros, quatro lojas de cada vez, com teto de tempo.
 *
 * Leitura com erro pula o aviso: não dá para afirmar "parada" ou "sem convite"
 * sem ter lido, e aviso falso ensina o lojista a ignorar o sino.
 */
export async function GET(req: Request) {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const inicio = Date.now();
  const supabase = getSupabaseAdmin();

  // Get all tenants with active memberships
  const { data: tenants } = await supabase
    .from("memberships")
    .select("tenant_id")
    .not("accepted_at", "is", null)
    .order("created_at");

  const tenantIds = [...new Set((tenants ?? []).map((t) => t.tenant_id))];
  let totalAlerts = 0;

  // Uma consulta para todas: a loja com a Jornada desligada não custa mais nada.
  const comJornada = new Set(
    await lojasComJornada().catch((e: Error) => {
      console.error("[api/notifications/alerts] falha lendo as lojas com Jornada:", e.message);
      return [] as string[];
    }),
  );

  // Os avisos de todo mundo primeiro: a parte da Jornada é a demorada, e não pode deixá-los para trás.
  for (const tenantId of tenantIds) totalAlerts += await checkTenantAlerts(supabase, tenantId);

  // A lista começa em outra loja a cada rodada: se o tempo acabar, não ficam sempre as mesmas de fora.
  const daJornada = girar(tenantIds.filter((id) => comJornada.has(id)), inicio);
  const puladas = await emParalelo(daJornada, LOJAS_JUNTAS, () => Date.now() - inicio < ORCAMENTO_MS, async (tenantId) => {
    const criados = (await avisarFontesParadas(tenantId)) + (await avisarPrejuizos(tenantId));
    totalAlerts += criados;
  });
  if (puladas) console.error(`[api/notifications/alerts] sem tempo: ${puladas} lojas da Jornada ficaram para a próxima rodada`);

  return NextResponse.json({ ok: true, alerts: totalAlerts, tenants: tenantIds.length });
}

async function checkTenantAlerts(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  tenantId: string,
): Promise<number> {
  let count = 0;

  // --- Alert 1: Groups almost full (≥ 90%) ---
  const { data: groups, error: groupsError } = await supabase
    .from("groups")
    .select("id, name, members, capacity, invite_url")
    .eq("tenant_id", tenantId)
    .gt("capacity", 0);

  if (groupsError) {
    console.error(`[api/notifications/alerts] falha lendo grupos de ${tenantId}:`, groupsError.message);
    return count;
  }

  const almostFull = (groups ?? []).filter(
    (g) => g.capacity > 0 && g.members / g.capacity >= 0.9,
  );

  if (almostFull.length > 0) {
    // Check if we already sent this alert recently (last 24h)
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const dedupe = await supabase
      .from("notifications")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("type", "warning")
      .like("title", "%quase cheio%")
      .gte("created_at", oneDayAgo)
      .limit(1);

    if (podeEnviar(dedupe)) {
      const names = almostFull.slice(0, 3).map((g) => g.name).join(", ");
      const suffix = almostFull.length > 3 ? ` e +${almostFull.length - 3}` : "";

      const { error: insertError } = await supabase.from("notifications").insert({
        tenant_id: tenantId,
        type: "warning",
        title: `${almostFull.length} grupo${almostFull.length > 1 ? "s" : ""} quase cheio${almostFull.length > 1 ? "s" : ""}`,
        body: `${names}${suffix} — crie novos grupos antes de perder captação.`,
        href: "/painel/grupos",
      });
      if (insertError) {
        console.error("[api/notifications/alerts] falha gravando alerta de grupo quase cheio:", insertError.message);
      }
      count++;
    }
  }

  // --- Alert 2: Campaign groups with no clicks in 3 days ---
  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();

  const { data: campaigns, error: campaignsError } = await supabase
    .from("campaign_groups")
    .select("id, name, updated_at")
    .eq("tenant_id", tenantId);

  if (campaignsError) {
    console.error(`[api/notifications/alerts] falha lendo campanhas de ${tenantId}:`, campaignsError.message);
    return count;
  }

  const staleCampaigns = await semCliqueRecente(
    supabase,
    tenantId,
    campanhasParadas(campaigns ?? [], threeDaysAgo),
    threeDaysAgo,
  );

  if (staleCampaigns.length > 0) {
    // Dedupe: don't alert same thing within 3 days
    const dedupe = await supabase
      .from("notifications")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("type", "info")
      .like("title", "%parada%")
      .gte("created_at", threeDaysAgo)
      .limit(1);

    if (podeEnviar(dedupe)) {
      const name = staleCampaigns[0].name;
      const extra = staleCampaigns.length > 1 ? ` e +${staleCampaigns.length - 1}` : "";

      const { error: insertError } = await supabase.from("notifications").insert({
        tenant_id: tenantId,
        type: "info",
        title: `Campanha "${name}"${extra} parada há 3+ dias`,
        body: "Nenhuma atividade nova. Compartilhe o link novamente ou crie um disparo.",
        href: "/painel/campanhas",
      });
      if (insertError) {
        console.error("[api/notifications/alerts] falha gravando alerta de campanha parada:", insertError.message);
      }
      count++;
    }
  }

  // --- Alert 3: Groups missing invite URL ---
  const missingInvite = gruposSemConvite(groups ?? []);

  // Only alert if tenant has campaigns (i.e., is actively using the product)
  if (missingInvite.length > 0 && (campaigns ?? []).length > 0) {
    const dedupe = await supabase
      .from("notifications")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("type", "warning")
      .like("title", "%sem convite%")
      .gte("created_at", threeDaysAgo)
      .limit(1);

    if (podeEnviar(dedupe)) {
      const { error: insertError } = await supabase.from("notifications").insert({
        tenant_id: tenantId,
        type: "warning",
        title: `${missingInvite.length} grupo${missingInvite.length > 1 ? "s" : ""} sem convite configurado`,
        body: "Sem link de convite, novos membros não conseguem entrar automaticamente.",
        href: "/painel/grupos",
      });
      if (insertError) {
        console.error("[api/notifications/alerts] falha gravando alerta de grupo sem convite:", insertError.message);
      }
      count++;
    }
  }

  return count;
}

/**
 * Das candidatas a "parada", tira as que tiveram clique desde `desde`. Uma
 * leitura por campanha com `limit(1)`, e não um `in(...)` só: com o teto de 1000
 * linhas do PostgREST, a loja que mais clica teria campanha ativa cortada da
 * resposta — e avisada como parada. Erro de leitura = não avisa nenhuma.
 */
async function semCliqueRecente<T extends { id: string; updated_at: string | null }>(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  tenantId: string,
  candidatas: T[],
  desde: string,
): Promise<T[]> {
  const comClique = new Set<string>();
  for (const campanha of candidatas) {
    const { data, error } = await supabase
      .from("link_click_events")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("campaign_group_id", campanha.id)
      .gte("occurred_at", desde)
      .limit(1);
    if (error) {
      console.error(`[api/notifications/alerts] falha lendo cliques de ${tenantId}:`, error.message);
      return [];
    }
    if ((data ?? []).length > 0) comClique.add(campanha.id);
  }
  return campanhasParadas(candidatas, desde, comClique);
}
