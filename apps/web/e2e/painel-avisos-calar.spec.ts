import { randomUUID } from "node:crypto";

import { expect, request as novoRequest, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL, ESTADO_LOGADO } from "./caminhos";
import { TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * Sino › "Calar por 7 dias" num aviso de prejuízo (Jornada X2), contra as rotas de verdade. O aviso é plantado direto em
 * `notifications`, com texto inventado. Liga a Jornada da loja de QA e devolve tudo no afterAll; por escrever com a
 * service role, só roda contra o banco de dev ou o local.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const TITULO = `Mais gente parando no frete (e2e ${randomUUID().slice(0, 8)})`;
const HREF = "/painel/resultados?periodo=7d&aviso=frete&obj=loja";

const bancoDeDev = (): SupabaseClient =>
  createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });

async function lojaDeQa(): Promise<string> {
  const api = await novoRequest.newContext({ baseURL: BASE_URL, storageState: ESTADO_LOGADO });
  try {
    const res = await api.get("/api/auth/me");
    if (!res.ok()) throw new Error(`GET /api/auth/me do usuário de QA respondeu ${res.status()}`);
    const me = (await res.json()) as { tenantId?: string | null };
    if (!me.tenantId) throw new Error("o usuário de QA não tem loja");
    return me.tenantId;
  } finally {
    await api.dispose();
  }
}

function conferir(onde: string, error: { message: string } | null) {
  if (error) throw new Error(`${onde}: ${error.message}`);
}

test.skip(!TEM_CREDENCIAIS || !TEM_BANCO, "Precisa de E2E_EMAIL e do banco de dev ou local.");

let loja = "";
let jornadaAntes = false;
let siteAntes: { muted_alerts: unknown } | null = null;

test.beforeAll(async () => {
  const banco = bancoDeDev();
  loja = await lojaDeQa();
  const ajustes = await banco.from("tenant_settings").select("journey_enabled").eq("tenant_id", loja).maybeSingle();
  conferir("tenant_settings", ajustes.error);
  jornadaAntes = ajustes.data?.journey_enabled === true;
  const site = await banco.from("journey_sites").select("muted_alerts").eq("tenant_id", loja).maybeSingle();
  conferir("journey_sites", site.error);
  siteAntes = site.data;
  conferir("ligar", (await banco.from("tenant_settings").upsert({ tenant_id: loja, journey_enabled: true }, { onConflict: "tenant_id" })).error);
  conferir(
    "aviso",
    (await banco.from("notifications").insert({
      tenant_id: loja, type: "warning", title: TITULO, href: HREF,
      body: "Ontem, 30 de 40 que calcularam o frete não foram para o pagamento (75%). O normal da loja é 40%.",
    })).error,
  );
});

test.afterAll(async () => {
  if (!loja) return;
  const banco = bancoDeDev();
  conferir("limpar aviso", (await banco.from("notifications").delete().eq("tenant_id", loja).eq("title", TITULO)).error);
  const site = siteAntes
    ? await banco.from("journey_sites").update({ muted_alerts: siteAntes.muted_alerts }).eq("tenant_id", loja)
    : await banco.from("journey_sites").delete().eq("tenant_id", loja);
  conferir("devolver journey_sites", site.error);
  conferir("devolver jornada", (await banco.from("tenant_settings").update({ journey_enabled: jornadaAntes }).eq("tenant_id", loja)).error);
});

async function abrirSino(page: Page) {
  const lidas = page.waitForResponse((r) => r.url().includes("/api/notifications?") && r.request().method() === "GET");
  await page.goto("/painel", { waitUntil: "load" });
  await lidas;
  // A faixa "Local Dev Mode" só existe fora de produção e, no celular, cobre o sino.
  await page.addStyleTag({ content: '[class*="bg-green-950"] { display: none !important }' });
  await page.getByRole("button", { name: /^Notificações/ }).filter({ visible: true }).first().click();
}

test("calar tira o aviso do sino, e ele não volta ao recarregar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await abrirSino(page);
  const aviso = page.getByText(TITULO);
  await expect(aviso).toBeVisible();
  // A frase inteira, sem corte.
  await expect(page.getByText("O normal da loja é 40%.", { exact: false })).not.toHaveClass(/line-clamp/);
  const calar = page.getByRole("button", { name: "Calar por 7 dias" });
  expect((await calar.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await calar.click();
  await expect(aviso).toBeHidden();

  await abrirSino(page);
  await expect(page.getByRole("heading", { name: "Notificações" })).toBeVisible();
  await expect(aviso).toHaveCount(0);
  const { data } = await bancoDeDev().from("journey_sites").select("muted_alerts").eq("tenant_id", loja).maybeSingle();
  expect(Object.keys((data?.muted_alerts ?? {}) as object)).toContain("frete:loja");
});
