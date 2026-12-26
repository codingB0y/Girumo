import "server-only";
import type { PlanFeature } from "@/lib/billing/plan-catalog";
import { apagarAvisosDeFonte } from "@/lib/stores/jornada-alertas";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { SegmentId } from "@/lib/segments";

export type TenantSettings = {
  tenantId: string;
  weeklyReportEnabled: boolean;
  disconnectAlertEnabled: boolean;
  broadcastAlertEnabled: boolean;
  monthlyGoalContacts: number | null;
  monthlyGoalRevenue: number | null;
  /** Ramo do negócio (packs de conteúdo). Texto validado na API; null = neutro. */
  segment: string | null;
  /** Add-on Instagram liberado (fase 1: à mão; fase 4: pelo Stripe). Só leitura pela API. */
  instagramEnabled: boolean;
  /** Add-on Recuperar liberado (pelo Stripe, PR 5a). Só leitura pela API. */
  recuperarEnabled: boolean;
  onboardingDismissedAt: string | null;
  onboardingCompletedAt: string | null;
  updatedAt?: string;
};

// Todo alerta nasce ligado: a preferência só existe para quem quer DESligar, e
// quem nunca abriu a tela precisa continuar recebendo como antes da migration.
const DEFAULT_WEEKLY_REPORT_ENABLED = true;
const DEFAULT_DISCONNECT_ALERT_ENABLED = true;
const DEFAULT_BROADCAST_ALERT_ENABLED = true;

const BASE_COLUMNS =
  "tenant_id, weekly_report_enabled, monthly_goal_contacts, monthly_goal_revenue, updated_at";
const ONBOARDING_COLUMNS = "onboarding_dismissed_at, onboarding_completed_at";
const PREFERENCE_COLUMNS = "disconnect_alert_enabled, broadcast_alert_enabled";
const SEGMENT_COLUMNS = "segment";
/** Sem a coluna `segment` (banco anterior à migração 20260830233000). */
const LEGACY_ALL_COLUMNS = `${BASE_COLUMNS}, ${ONBOARDING_COLUMNS}, ${PREFERENCE_COLUMNS}`;
const INSTAGRAM_COLUMNS = "instagram_enabled";
/** Sem a coluna `instagram_enabled` (banco anterior à migração 20261003120000). */
const PRE_INSTAGRAM_COLUMNS = `${LEGACY_ALL_COLUMNS}, ${SEGMENT_COLUMNS}`;
const RECUPERAR_COLUMNS = "recuperar_enabled";
/** Sem a coluna `recuperar_enabled` (banco anterior à migração 20261030120000). */
const PRE_RECUPERAR_COLUMNS = `${PRE_INSTAGRAM_COLUMNS}, ${INSTAGRAM_COLUMNS}`;
const ALL_COLUMNS = `${PRE_RECUPERAR_COLUMNS}, ${RECUPERAR_COLUMNS}`;

/**
 * `42703` = coluna inexistente. Os dois bancos (dev e prod) recebem as migrações
 * à mão e em momentos diferentes, então o código pode chegar num banco antes da
 * coluna. Sem este guarda, um deploy fora de ordem derrubaria /api/settings
 * inteiro — meta do mês inclusive — por causa de uma coluna de onboarding.
 * Remover quando a migração 20260811000000 estiver aplicada nos dois.
 */
function isMissingColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "42703" || /column .* does not exist/i.test(error.message ?? "");
}

type SettingsRow = {
  weekly_report_enabled?: boolean | null;
  disconnect_alert_enabled?: boolean | null;
  broadcast_alert_enabled?: boolean | null;
  monthly_goal_contacts?: number | null;
  monthly_goal_revenue?: number | null;
  segment?: string | null;
  instagram_enabled?: boolean | null;
  recuperar_enabled?: boolean | null;
  onboarding_dismissed_at?: string | null;
  onboarding_completed_at?: string | null;
  updated_at?: string;
};

function toSettings(tenantId: string, row: SettingsRow | null): TenantSettings {
  return {
    tenantId,
    weeklyReportEnabled: row?.weekly_report_enabled ?? DEFAULT_WEEKLY_REPORT_ENABLED,
    disconnectAlertEnabled: row?.disconnect_alert_enabled ?? DEFAULT_DISCONNECT_ALERT_ENABLED,
    broadcastAlertEnabled: row?.broadcast_alert_enabled ?? DEFAULT_BROADCAST_ALERT_ENABLED,
    monthlyGoalContacts: row?.monthly_goal_contacts ?? null,
    monthlyGoalRevenue: row?.monthly_goal_revenue ?? null,
    segment: row?.segment ?? null,
    instagramEnabled: row?.instagram_enabled ?? false,
    recuperarEnabled: row?.recuperar_enabled ?? false,
    onboardingDismissedAt: row?.onboarding_dismissed_at ?? null,
    onboardingCompletedAt: row?.onboarding_completed_at ?? null,
    updatedAt: row?.updated_at,
  };
}

export async function getTenantSettings(tenantId: string): Promise<TenantSettings> {
  const read = (columns: string) =>
    getSupabaseAdmin()
      .from("tenant_settings")
      .select(columns)
      .eq("tenant_id", tenantId)
      .maybeSingle();

  let { data, error } = await read(ALL_COLUMNS);
  if (isMissingColumn(error)) ({ data, error } = await read(PRE_RECUPERAR_COLUMNS));
  if (isMissingColumn(error)) ({ data, error } = await read(PRE_INSTAGRAM_COLUMNS));
  if (isMissingColumn(error)) ({ data, error } = await read(LEGACY_ALL_COLUMNS));
  if (isMissingColumn(error)) ({ data, error } = await read(BASE_COLUMNS));
  if (error) throw new Error(error.message);
  return toSettings(tenantId, data as SettingsRow | null);
}

export type TenantSettingsInput = {
  weeklyReportEnabled?: boolean;
  disconnectAlertEnabled?: boolean;
  broadcastAlertEnabled?: boolean;
  monthlyGoalContacts?: number | null;
  monthlyGoalRevenue?: number | null;
  segment?: SegmentId | null;
  onboardingDismissedAt?: string | null;
  onboardingCompletedAt?: string | null;
};

export async function updateTenantSettings(
  tenantId: string,
  input: TenantSettingsInput,
): Promise<TenantSettings> {
  const base: Record<string, unknown> = { tenant_id: tenantId, updated_at: new Date().toISOString() };
  if (typeof input.weeklyReportEnabled === "boolean") base.weekly_report_enabled = input.weeklyReportEnabled;
  if ("monthlyGoalContacts" in input) base.monthly_goal_contacts = input.monthlyGoalContacts;
  if ("monthlyGoalRevenue" in input) base.monthly_goal_revenue = input.monthlyGoalRevenue;

  const onboarding: Record<string, unknown> = {};
  if ("onboardingDismissedAt" in input) onboarding.onboarding_dismissed_at = input.onboardingDismissedAt;
  if ("onboardingCompletedAt" in input) onboarding.onboarding_completed_at = input.onboardingCompletedAt;

  const preferences: Record<string, unknown> = {};
  if (typeof input.disconnectAlertEnabled === "boolean") {
    preferences.disconnect_alert_enabled = input.disconnectAlertEnabled;
  }
  if (typeof input.broadcastAlertEnabled === "boolean") {
    preferences.broadcast_alert_enabled = input.broadcastAlertEnabled;
  }

  const segmento: Record<string, unknown> = {};
  if ("segment" in input) segmento.segment = input.segment ?? null;

  const write = (patch: Record<string, unknown>, columns: string) =>
    getSupabaseAdmin()
      .from("tenant_settings")
      .upsert(patch, { onConflict: "tenant_id" })
      .select(columns)
      .single();

  let { data, error } = await write({ ...base, ...onboarding, ...preferences, ...segmento }, ALL_COLUMNS);
  if (isMissingColumn(error)) {
    ({ data, error } = await write(
      { ...base, ...onboarding, ...preferences, ...segmento },
      PRE_RECUPERAR_COLUMNS,
    ));
  }
  if (isMissingColumn(error)) {
    ({ data, error } = await write(
      { ...base, ...onboarding, ...preferences, ...segmento },
      PRE_INSTAGRAM_COLUMNS,
    ));
  }
  if (isMissingColumn(error)) {
    ({ data, error } = await write({ ...base, ...onboarding, ...preferences }, LEGACY_ALL_COLUMNS));
  }
  // Banco ainda sem as colunas de onboarding/preferências: grava o que dá (metas,
  // relatório) em vez de derrubar o PATCH inteiro. O dismiss e os opt-outs não
  // persistem até a migração — mas o cron falha fechado, então um opt-out perdido
  // aqui nunca vira e-mail indesejado: vira e-mail não enviado.
  if (isMissingColumn(error)) ({ data, error } = await write(base, BASE_COLUMNS));
  if (error) throw new Error(error.message);
  return toSettings(tenantId, data as SettingsRow);
}

/**
 * Liberação do add-on Instagram. Só o webhook do Stripe (servidor) chama: o
 * trigger da migração 20261003120000 impede `authenticated` de mexer na coluna.
 *
 * Desligar carimba `instagram_disabled_at` (começa a contar os 30 dias de exportação das Pessoas, que
 * `ig_purge_contacts` apaga depois); ligar limpa. Banco sem a coluna (anterior à migração 20261105120000)
 * grava só a flag: a liberação do add-on não pode depender da migração de prazo.
 */
export async function setInstagramEnabled(tenantId: string, enabled: boolean): Promise<void> {
  const agora = new Date().toISOString();
  const write = (row: Record<string, unknown>) =>
    getSupabaseAdmin().from("tenant_settings").upsert(row, { onConflict: "tenant_id" });
  const base = { tenant_id: tenantId, instagram_enabled: enabled, updated_at: agora };
  // Evento repetido do Stripe não pode adiar o apagamento: mantém o carimbo de quando desligou de verdade.
  let desligadoEm: string | null = null;
  if (!enabled) {
    const { data, error: erroLeitura } = await getSupabaseAdmin().from("tenant_settings").select("instagram_disabled_at").eq("tenant_id", tenantId).maybeSingle();
    // Falha de leitura não pode reiniciar a contagem dos 30 dias: sem a coluna, segue só com a flag.
    if (erroLeitura && !isMissingColumn(erroLeitura)) throw new Error(erroLeitura.message);
    desligadoEm = (data as { instagram_disabled_at?: string | null } | null)?.instagram_disabled_at ?? agora;
  }
  let { error } = await write({ ...base, instagram_disabled_at: desligadoEm });
  if (isMissingColumn(error)) ({ error } = await write(base));
  if (error) throw new Error(error.message);
}

/** Quando o add-on Instagram foi cancelado (início dos 30 dias de Pessoas só leitura); `null` se ligado ou nunca ligado. */
export async function getInstagramDisabledAt(tenantId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from("tenant_settings").select("instagram_disabled_at").eq("tenant_id", tenantId).maybeSingle();
  // Banco anterior à migração do prazo: sem carimbo, sem janela de leitura.
  if (isMissingColumn(error)) return null;
  if (error) throw new Error(error.message);
  return (data as { instagram_disabled_at?: string | null } | null)?.instagram_disabled_at ?? null;
}

/**
 * Liberação do Rastreio de pedidos. Só o servidor chama: o trigger da migração B·1a impede
 * `authenticated` de mexer na coluna.
 */
export async function setRastreioEnabled(tenantId: string, enabled: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .upsert({ tenant_id: tenantId, rastreio_enabled: enabled, updated_at: new Date().toISOString() }, { onConflict: "tenant_id" });
  if (error) throw new Error(error.message);
}

/** Chat do site liberado para a loja (PR 7). Sem linha em `tenant_settings`: desligado. */
export async function getChatEnabled(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .select("chat_enabled")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { chat_enabled?: boolean } | null)?.chat_enabled === true;
}

/**
 * Chave mexida à mão: sai da lista do plano no MESMO upsert, e dali em diante o plano não a desfaz (contrato 3 de
 * `docs/superpowers/specs/2026-12-26-planos-p-m-g-design.md`). Lista nula continua nula.
 */
async function setByHand(tenantId: string, column: "chat_enabled" | "journey_enabled", feature: PlanFeature, enabled: boolean): Promise<void> {
  const { data, error: readError } = await getSupabaseAdmin().from("tenant_settings").select("plan_features").eq("tenant_id", tenantId).maybeSingle();
  if (readError) throw new Error(readError.message);
  const features = (data as { plan_features?: string[] | null } | null)?.plan_features;
  const patch: Record<string, unknown> = { tenant_id: tenantId, [column]: enabled, updated_at: new Date().toISOString() };
  if (features?.includes(feature)) patch.plan_features = features.filter((f) => f !== feature);
  const { error } = await getSupabaseAdmin().from("tenant_settings").upsert(patch, { onConflict: "tenant_id" });
  if (error) throw new Error(error.message);
}

/**
 * Liberação do Chat do site. Só o servidor chama (a rota do admin): o trigger
 * `tenant_settings_guard_chat_flag` (PR 1) impede `authenticated` de mexer na coluna.
 */
export async function setChatEnabled(tenantId: string, enabled: boolean): Promise<void> {
  await setByHand(tenantId, "chat_enabled", "chat", enabled);
}

/** Jornada liberada para a loja. Sem linha em `tenant_settings`: desligada. O caminho vivo usa `jornadaLigada`, com cache. */
export async function getJourneyEnabled(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .select("journey_enabled")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { journey_enabled?: boolean } | null)?.journey_enabled === true;
}

/**
 * Liberação da Jornada. Só o servidor chama (a rota do admin): o trigger
 * `tenant_settings_guard_journey_flag` impede `authenticated` de mexer na coluna.
 */
export async function setJourneyEnabled(tenantId: string, enabled: boolean): Promise<void> {
  await setByHand(tenantId, "journey_enabled", "journey", enabled);
  if (!enabled) await apagarAvisosDeFonte(tenantId);
}

/** Conexão de anúncios da Meta liberada para a loja (G2). Sem linha em `tenant_settings`: desligada. */
export async function getMetaAdsEnabled(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .select("meta_ads_enabled")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { meta_ads_enabled?: boolean } | null)?.meta_ads_enabled === true;
}

/**
 * Liberação da conexão da Meta: cada conexão custa para a Girumo. Só o servidor chama (a rota do admin): o trigger
 * `tenant_settings_guard_meta_ads_flag` impede `authenticated` de mexer na coluna.
 */
export async function setMetaAdsEnabled(tenantId: string, enabled: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .upsert({ tenant_id: tenantId, meta_ads_enabled: enabled, updated_at: new Date().toISOString() }, { onConflict: "tenant_id" });
  if (error) throw new Error(error.message);
}

/** Páginas prontas (modelos) liberadas para a loja (M1 da Jornada). Sem linha em `tenant_settings`: desligado. */
export async function getSiteEnabled(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .select("site_enabled")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { site_enabled?: boolean } | null)?.site_enabled === true;
}

/**
 * Liberação das páginas prontas. Só o servidor chama (a rota do admin e o cadastro): o trigger
 * `tenant_settings_guard_site_flag` impede `authenticated` de mexer na coluna.
 */
export async function setSiteEnabled(tenantId: string, enabled: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .upsert({ tenant_id: tenantId, site_enabled: enabled, updated_at: new Date().toISOString() }, { onConflict: "tenant_id" });
  if (error) throw new Error(error.message);
}

/**
 * Loja nova já nasce com as páginas prontas (decisão do Igor, 24/12/2026) e no tamanho P: `plan_features` vazia, num
 * upsert só com a chave. Quem aplica plano pago roda DEPOIS (antes, esta lista vazia o apagaria). Toda porta que cria
 * loja chama isto; a que esquecer reprova em `tenant-settings-site.test.ts`. Não impede a conta de nascer, mas tenta duas
 * vezes: sem a lista, a loja fica com tudo aberto até assinar.
 */
export async function liberarPaginasDaLojaNova(tenantId: string): Promise<void> {
  const nova = { tenant_id: tenantId, site_enabled: true, plan_features: [], updated_at: new Date().toISOString() };
  const gravar = async () => (await getSupabaseAdmin().from("tenant_settings").upsert(nova, { onConflict: "tenant_id" })).error;
  try {
    const error = (await gravar()) && (await gravar());
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error(`[loja nova] ${tenantId}: nasceu sem as páginas e sem a lista do plano: ${e instanceof Error ? e.message : "erro"}`);
  }
}

/**
 * Liberação do add-on Recuperar. Só o servidor (webhook do Stripe) chama: o
 * trigger `tenant_settings_guard_recuperar_rastreio_flags` (migração
 * 20261030120000) impede `authenticated` de mexer na coluna.
 */
export async function setRecuperarEnabled(tenantId: string, enabled: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .upsert({ tenant_id: tenantId, recuperar_enabled: enabled, updated_at: new Date().toISOString() }, { onConflict: "tenant_id" });
  if (error) throw new Error(error.message);
}
