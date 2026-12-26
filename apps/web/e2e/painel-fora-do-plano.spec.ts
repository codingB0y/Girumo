import { mkdirSync } from "node:fs";
import path from "node:path";

import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { BASE_URL } from "./caminhos";
import { entrar } from "./sessao-helpers";

/**
 * As travas de cada tamanho (planos P, M e G), com banco e sem rota simulada (menos os cartões da Yampi e do Bling,
 * que pedem chaves que o CI não tem): a mesma loja no P, com o recurso e com a lista nula (loja de antes). A loja é
 * própria e sai de `scripts/semear-e2e-local.ts`, que só existe no Supabase local.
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
  if (loja) await banco.from("tenant_settings").update({ plan_features: [], journey_enabled: false }).eq("tenant_id", loja);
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
  await expect(pedir).toHaveAttribute("href", "/painel/configuracoes?secao=plano");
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
    // O botão chega antes do relatório, e o esqueleto não tem texto: sem esperar, compara tela pela metade.
    await expect(page.getByRole("status", { name: "Carregando o funil dos anúncios" })).toHaveCount(0, { timeout: 30_000 });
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

test("no M, o Bling mostra que vem no G, no lugar do botão de conectar", async () => {
  await noPlano(M);
  await page.route((url) => url.pathname === "/api/integracoes/bling", (r) =>
    r.fulfill({
      json: { disponivel: true, conexao: null, historico: null, ajustes: null, numeros_30d: null, listas: null, ultimas: [], fora_do_plano: "g" },
    }));
  await page.goto("/painel/configuracoes?secao=integracoes");
  const bling = page.getByRole("region", { name: /^Bling/ });
  await expect(bling).toContainText("Vem no G, R$ 697 por mês.");
  const pedir = bling.getByRole("link", { name: "Quero o G" });
  expect(decodeURIComponent((await pedir.getAttribute("href")) ?? "")).toContain("quero passar para o G.");
  await expect(bling.getByRole("button")).toHaveCount(0);
  await conferirLarguras("bling-no-m");
  await page.unrouteAll();
});

test("no M, Públicos mostra que vem no G, os avisos de venda ficam, e desligar e apagar o que já era dela passam", async () => {
  const { error } = await banco.from("tenant_settings").update({ journey_enabled: true }).eq("tenant_id", loja);
  if (error) throw new Error(error.message);
  await noPlano(null);
  const regra = { base: "pagou", dias: 180 };
  const criada = await page.request.post("/api/jornada/publicos", { data: { nome: "Lista de exemplo", regra, uso: "parecidas" } });
  expect(criada.status(), await criada.text()).toBe(201);
  const lista = ((await criada.json()) as { publicos: { id: string; nome: string }[] }).publicos.find((p) => p.nome === "Lista de exemplo")!;

  await noPlano(M);
  await page.goto("/painel/resultados/publicos");
  await expect(cartao()).toContainText("Vem no G, R$ 697 por mês.", { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Montar um público" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Apagar “Lista de exemplo”" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "O que a Girumo avisa para o anúncio" })).toBeVisible();
  await conferirLarguras("publicos-no-m");

  const ligar = (ligado: boolean) => page.request.patch("/api/jornada/publicos", { data: { id: lista.id, plataforma: "google", ligado } });
  expect(await (await ligar(true)).json()).toMatchObject({ code: "fora_do_plano", size: "g" });
  expect((await ligar(false)).status()).toBe(200);
  expect((await page.request.delete(`/api/jornada/publicos/${lista.id}`)).status()).toBe(200);
});

const RECUSA_DO_SITE = { code: "fora_do_plano", size: "m" };
/** O banner de desenvolvimento cobre a barra de cima. */
async function fechaBannerDev(page: Page) {
  const fechar = page.getByRole("button", { name: "Fechar banner dev" });
  if (await fechar.isVisible()) await fechar.click();
}

/** Produtos mora no "Mais" da barra: abre, conta e fecha. Campanhas está lá sempre, e prova que o menu abriu. */
async function produtosNoMenu(quantos: 0 | 1): Promise<void> {
  await fechaBannerDev(page);
  await page.getByRole("navigation", { name: "Módulos" }).getByRole("button", { name: "Mais" }).click();
  const menu = page.getByTestId("painel-menu-mais");
  await expect(menu.getByRole("link", { name: /^Campanhas/ })).toBeVisible({ timeout: 30_000 });
  await expect(menu.getByRole("link", { name: /^Produtos/ })).toHaveCount(quantos);
  await page.keyboard.press("Escape");
}
/** O menu só mostra Produtos depois de a casca perguntar o estado das páginas. */
async function abrirPaginas(): Promise<void> {
  const estado = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/site/status");
  await page.goto("/painel/pages");
  await estado;
}

test("no P, a galeria põe o grupo na frente, os outros modelos vêm no M e só o grupo é criado", async () => {
  await banco.from("site_pages").delete().eq("tenant_id", loja);
  await noPlano([]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await abrirPaginas();
  const galeria = page.getByRole("region", { name: "Modelos" });
  await expect(galeria.getByRole("listitem").first()).toContainText("Grupo VIP");
  await expect(galeria.getByRole("button", { name: /^Usar este modelo/ })).toHaveCount(1);
  await expect(galeria.getByRole("listitem").nth(1)).toContainText("Vem no M");
  await expect(cartao()).toHaveCount(1);
  await expect(cartao()).toContainText("Vem no M, R$ 297 por mês.");
  await produtosNoMenu(0);
  await conferirLarguras("galeria-no-p");

  const recusado = await page.request.post("/api/site/paginas", { data: { modelo: "loja" } });
  expect(recusado.status()).toBe(403);
  expect(await recusado.json()).toMatchObject(RECUSA_DO_SITE);

  await page.setViewportSize({ width: 1280, height: 900 });
  await galeria.getByRole("button", { name: "Usar este modelo: Grupo VIP" }).click();
  await expect(page).toHaveURL(/\/painel\/pages\/site\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByTestId("modelo-fora-do-plano")).toHaveCount(0);
});

test("no P, a página de outro modelo abre com Publicar desligado e o motivo à vista", async () => {
  // Criada com o plano de antes: é a página que a loja já tinha.
  await noPlano(null);
  const criada = await page.request.post("/api/site/paginas", { data: { modelo: "loja" } });
  expect(criada.status(), await criada.text()).toBe(201);
  const { id } = (await criada.json()) as { id: string };

  await noPlano([]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/painel/pages/site/${id}`);
  const motivo = page.getByTestId("modelo-fora-do-plano");
  await expect(motivo.first()).toContainText("Este modelo vem no M, R$ 297 por mês.", { timeout: 30_000 });
  await expect(motivo.first().getByRole("link", { name: "Quero o M" })).toBeVisible();
  // Começar teste também: o motivo está no cartão, no lugar do botão.
  await expect(page.getByRole("region", { name: "Teste A/B" })).toContainText("Este modelo vem no M", { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Publicar", exact: true })).toBeDisabled();
  await conferirLarguras("editor-travado");
  const lida = (await (await page.request.get(`/api/site/paginas/${id}`)).json()) as { pagina: { rev: number } };
  const publicar = await page.request.post(`/api/site/paginas/${id}/publicar`, { data: { rev: lida.pagina.rev } });
  expect(publicar.status()).toBe(403);
  expect(await publicar.json()).toMatchObject(RECUSA_DO_SITE);
});

test("no M e na loja de antes, o menu tem Produtos e a galeria não tem trava", async () => {
  for (const [nome, lista] of [["m", M], ["antes", null]] as const) {
    await noPlano(lista ? [...lista] : null);
    await page.setViewportSize({ width: 1280, height: 900 });
    await abrirPaginas();
    await produtosNoMenu(1);
    await expect(page.getByRole("region", { name: "Modelos" })).toBeVisible();
    await expect(cartao()).toHaveCount(0);
    await conferirLarguras(`galeria-${nome}`);
  }
  await banco.from("site_pages").delete().eq("tenant_id", loja);
});
