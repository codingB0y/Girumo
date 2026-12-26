import { mkdirSync } from "node:fs";
import path from "node:path";

import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { BASE_URL } from "./caminhos";
import { entrar } from "./sessao-helpers";

/**
 * As travas de cada tamanho (planos P, M e G), com banco e sem rota simulada (menos o cartão da Yampi, que pede a chave de cifra): a mesma loja no P, com o recurso e com a
 * lista nula (loja de antes). A loja é própria e sai de `scripts/semear-e2e-local.ts`, que só existe no Supabase local.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? "";
const LOCAL = URL.canParse(URL_SUPABASE) && new URL(URL_SUPABASE).hostname === "127.0.0.1";
const CHAVE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const DONA = { email: "qa-planos@girumo.test", senha: process.env.E2E_PASSWORD ?? "" };
/** Só para quem quer as fotos fora do relatório do Playwright. */
const PASTA_DAS_FOTOS = process.env.FOTOS_DIR;
const M = ["journey", "ads", "full_site", "chat", "yampi"];

test.skip(!LOCAL || !DONA.senha || !CHAVE, "Precisa da loja semeada no Supabase local (infra/e2e/na-nuvem.sh ou o job e2e).");
// Uma loja só, e cada teste muda o plano dela.
test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
let loja = "";
let contexto: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  banco = createClient(URL_SUPABASE, CHAVE, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data } = await banco.from("organizations").select("id").eq("slug", "loja-exemplo-planos").single();
  loja = (data as { id: string }).id;
  contexto = await browser.newContext({
    baseURL: BASE_URL, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, storageState: { cookies: [], origins: [] },
  });
  page = await contexto.newPage();
  await entrar(page, DONA, "/painel/resultados/anuncios");
});
test.afterAll(async () => {
  if (loja) await noPlano([]);
  await contexto?.close();
});

async function noPlano(plan_features: string[] | null): Promise<void> {
  const { error } = await banco.from("tenant_settings").update({ plan_features }).eq("tenant_id", loja);
  if (error) throw new Error(error.message);
}

/** Cabe na largura do celular e do computador, e deixa a foto para quem pediu. */
async function conferirLarguras(nome: string): Promise<void> {
  for (const largura of [390, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sobra, `rolagem lateral em ${largura}px`).toBeLessThanOrEqual(0);
    if (!PASTA_DAS_FOTOS) continue;
    mkdirSync(PASTA_DAS_FOTOS, { recursive: true });
    await page.screenshot({ path: path.join(PASTA_DAS_FOTOS, `${nome}-${largura}.png`), fullPage: true });
  }
}
const cartao = () => page.getByTestId("fora-do-plano");
const LANCAMENTO = { utm_campaign: "Campanha Exemplo", amount: 10, starts_on: "2026-12-01", ends_on: "2026-12-02" };

test("no P, Anúncios mostra o tamanho em que vem, e apagar o que já é dela passa", async () => {
  await noPlano([]);
  await page.goto("/painel/resultados/anuncios");
  await expect(cartao()).toContainText("Vem no M, R$ 297 por mês.");
  const pedir = cartao().getByRole("link", { name: "Quero o M" });
  expect(decodeURIComponent((await pedir.getAttribute("href")) ?? "")).toContain("quero passar para o M.");
  await expect(page.getByRole("button", { name: "Lançar gasto" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tentar de novo" })).toHaveCount(0);
  await conferirLarguras("anuncios-no-p");

  const recusado = await page.request.post("/api/anuncios/gasto", { data: LANCAMENTO });
  expect(recusado.status()).toBe(403);
  expect(await recusado.json()).toMatchObject({ code: "fora_do_plano", size: "m" });
  const { data, error } = await banco.from("ad_spend").insert({ tenant_id: loja, ...LANCAMENTO }).select("id").single();
  if (error) throw new Error(error.message);
  expect((await page.request.delete(`/api/anuncios/gasto/${(data as { id: string }).id}`)).status()).toBe(200);
});

test("no M e na loja de antes, Anúncios abre igual", async () => {
  const telas: string[] = [];
  for (const [nome, lista] of [["m", M], ["antes", null]] as const) {
    await noPlano(lista ? [...lista] : null);
    await page.goto("/painel/resultados/anuncios");
    await expect(page.getByRole("button", { name: "Lançar gasto" })).toBeVisible({ timeout: 30_000 });
    await expect(cartao()).toHaveCount(0);
    await conferirLarguras(`anuncios-${nome}`);
    telas.push(await page.getByRole("main").innerText());
  }
  expect(telas[0]).toBe(telas[1]);
});

test("no P, a Yampi mostra o tamanho no lugar do formulário", async () => {
  await noPlano([]);
  const recusado = await page.request.post("/api/integracoes/yampi", { data: {} });
  expect(recusado.status()).toBe(403);
  expect(await recusado.json()).toMatchObject({ code: "fora_do_plano", size: "m" });
  // Sem a chave de cifra (o CI) o cartão diz "indisponível": a resposta de quem tem a chave é de mentira.
  await page.route((url) => url.pathname === "/api/integracoes/yampi", (r) =>
    r.fulfill({ json: { disponivel: true, conexao: null, fora_do_plano: "m" } }));
  await page.goto("/painel/configuracoes?secao=integracoes");
  const yampi = page.getByRole("region", { name: /^Yampi/ });
  await expect(yampi).toContainText("Vem no M, R$ 297 por mês.");
  await expect(yampi.getByRole("button")).toHaveCount(0);
  await conferirLarguras("yampi-no-p");
  await page.unrouteAll();
});
