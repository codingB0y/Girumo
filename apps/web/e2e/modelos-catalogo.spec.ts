import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloCatalogo } from "../src/lib/modelos/catalogo";
import { ehBancoDeTeste } from "./banco-de-teste";

/**
 * O catálogo de verdade, com banco (Jornada, M13): a página geral e as de categoria saindo de uma linha, o filtro pela
 * URL, a ficha, o botão do WhatsApp e o que a etiqueta conta. Loja FIXA própria. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const LOJA = "e2e-catalogo-fixa";
const ENDERECO = "e2e-catalogo";
const PAGINA = `/s/${ENDERECO}/catalogo`;
const CHAVE = "gs_e2ecatalogo00000";
const PRODUTOS = [
  { sku_id: 980001, product_id: 98001, name: "Conjunto Exemplo - 2", slug: "conjunto-exemplo", category: "Conjuntos", price: 100, stock: 3, active: true },
  { sku_id: 980002, product_id: 98001, name: "Conjunto Exemplo - 4", slug: "conjunto-exemplo", category: "Conjuntos", price: 120, stock: 0, active: true },
  { sku_id: 980003, product_id: 98003, name: "Vestido Exemplo", slug: "vestido-exemplo", category: "Meninos/Meninas", price: 50, stock: 0, active: true },
  { sku_id: 980004, product_id: 98004, name: "Fora de Linha", slug: "fora-de-linha", category: "Coleção Antiga", price: 10, stock: 1, active: false },
];

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 } });
test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

async function semear(): Promise<void> {
  const existente = ok(await banco.from("organizations").select("id").eq("slug", LOJA).limit(1));
  const loja = existente[0]?.id ?? randomUUID();
  if (!existente[0]) {
    ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo Catálogo", slug: LOJA, status: "active" }).select("id"));
  }
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(
    await banco
      .from("site_settings")
      .upsert({ tenant_id: loja, slug: ENDERECO, brand: { nome: "Loja Exemplo", whatsapp: "11900000000" } }, { onConflict: "tenant_id" })
      .select("tenant_id"),
  );
  ok(
    await banco
      .from("store_products")
      .upsert(PRODUTOS.map((p) => ({ tenant_id: loja, ...p })), { onConflict: "tenant_id,sku_id" })
      .select("sku_id"),
  );

  const paginas = ok(await banco.from("site_pages").select("id, rev").eq("tenant_id", loja).eq("path", "/catalogo").limit(1));
  const pagina =
    paginas[0] ??
    ok(await banco.from("site_pages").insert({ tenant_id: loja, path: "/catalogo", name: "Catálogo", model: "catalogo", model_version: 1 }).select("id, rev").single());
  ok(
    await banco
      .from("site_pages")
      .update({ draft: modeloCatalogo.exemplo, seo: { titulo: "Atacado da {loja}", descricao: "Peças no atacado" }, rev: pagina.rev + 1 })
      .eq("tenant_id", loja)
      .eq("id", pagina.id)
      .select("id"),
  );
  ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: pagina.id, p_rev: pagina.rev + 1, p_por: null }));
}

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  await semear();
});

test.beforeEach(() => test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)"));

const titulos = (page: Page) => page.locator("article.card h3");
const chip = (page: Page, nome: string) => page.getByRole("navigation", { name: "Filtrar por categoria" }).getByRole("link", { name: new RegExp(`^${nome} `) });
const semCorte = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("a geral abre com um cartão por produto, sem erro de política de segurança e sem corte em 360", async ({ page }) => {
  const erros: string[] = [];
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  await page.setViewportSize({ width: 360, height: 800 });
  const resposta = await page.goto(PAGINA);
  expect(resposta?.status()).toBe(200);
  await expect(titulos(page)).toHaveText(["Conjunto Exemplo", "Vestido Exemplo"]);
  await expect(page).toHaveTitle("Atacado da Loja Exemplo");
  await semCorte(page);
  expect(erros.filter((e) => /Content Security Policy/i.test(e))).toEqual([]);
});

test("o filtro está na URL, volta ao recarregar e no voltar; categoria vazia leva à geral e inventada dá 404", async ({ page }) => {
  await page.goto(PAGINA);
  await chip(page, "Meninos/Meninas").click();
  await expect(page).toHaveURL(new RegExp(`${PAGINA}/meninos-meninas#kits$`));
  await expect(titulos(page)).toHaveText(["Vestido Exemplo"]);
  await expect(page).toHaveTitle("Meninos/Meninas · Atacado da Loja Exemplo");
  await expect(chip(page, "Meninos/Meninas")).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(titulos(page)).toHaveText(["Vestido Exemplo"]);
  await page.goBack();
  await expect(titulos(page)).toHaveCount(2);

  await expect(chip(page, "Coleção Antiga")).toHaveCount(0);
  await page.goto(`${PAGINA}/colecao-antiga`);
  await expect(page).toHaveURL(new RegExp(`${PAGINA}$`));
  const inventada = await page.goto(`${PAGINA}/nao-existe`);
  expect(inventada?.status()).toBe(404);
  await expect(page.getByText("Loja Exemplo").first()).toBeVisible();
});

test.describe("sem JavaScript", () => {
  // Sem animação: a rolagem suave até a grade deixa o botão em movimento na hora do toque.
  test.use({ javaScriptEnabled: false, contextOptions: { reducedMotion: "reduce" } });

  test("filtro, ficha e botão do WhatsApp funcionam", async ({ page }) => {
    await page.goto(PAGINA);
    await chip(page, "Conjuntos").click();
    await expect(titulos(page)).toHaveText(["Conjunto Exemplo"]);
    await page.getByRole("button", { name: /Ver o kit/ }).click();
    const ficha = page.getByRole("dialog", { name: "Conjunto Exemplo" });
    await expect(ficha).toBeVisible();
    const href = await ficha.getByRole("link", { name: "Chamar no WhatsApp" }).getAttribute("href");
    expect(new URL(href!).searchParams.get("text")).toContain("Conjunto Exemplo (cód. 980001)");
  });
});

test("pelo teclado: abre a ficha, Esc fecha e o foco volta ao botão", async ({ page }) => {
  await page.goto(PAGINA);
  const ver = page.getByRole("button", { name: /Ver o kit.*Vestido Exemplo/ });
  await ver.focus();
  await page.keyboard.press("Enter");
  const ficha = page.getByRole("dialog", { name: "Vestido Exemplo" });
  await expect(ficha).toBeVisible();
  await expect(ficha.getByText("Esgotado")).toBeVisible();
  await expect(ficha.getByRole("button", { name: "Fechar" })).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    // Fora de um campo o foco pode ir para a barra do navegador; o que não pode é cair atrás da ficha.
    expect(await ficha.evaluate((f) => document.activeElement === document.body || f.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(ficha).toBeHidden();
  await expect(ver).toBeFocused();
});

test("com a etiqueta: abrir a ficha e tocar no WhatsApp contam `produto` e `whatsapp` com o SKU, uma vez", async ({ browser }) => {
  // A etiqueta é injetada com a configuração respondida aqui: a Jornada da loja segue desligada no banco.
  const contexto = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 }, bypassCSP: true });
  await contexto.addInitScript(() => {
    const enviados: string[] = [];
    Object.assign(window, { enviados });
    navigator.sendBeacon = (_url, corpo) => Boolean(enviados.push(String(corpo)));
  });
  const page = await contexto.newPage();
  await page.route("**/api/p/j/c/*", (r) => r.fulfill({ json: { ligado: true, loja: "e2e", dominios: [], checkout: [], aviso: null } }));
  await page.goto(PAGINA);
  await page.evaluate((chave) => {
    // O WhatsApp não abre no teste: o clique segue, só a navegação para.
    window.addEventListener("click", (e) => (e.target as Element).closest('a[href*="wa.me"]') && e.preventDefault());
    const s = document.createElement("script");
    s.src = "/j/t.js";
    s.dataset.girumo = chave;
    document.head.appendChild(s);
  }, CHAVE);
  await page.waitForFunction(() => Boolean((window as unknown as { Girumo?: { visita(): string } }).Girumo?.visita()));

  const ver = page.getByRole("button", { name: /Ver o kit.*Conjunto Exemplo/ });
  const ficha = page.getByRole("dialog", { name: "Conjunto Exemplo" });
  for (let vez = 0; vez < 2; vez++) {
    await ver.click();
    await expect(ficha).toBeVisible();
    if (vez === 0) await ficha.getByRole("link", { name: "Chamar no WhatsApp" }).click();
    await ficha.getByRole("button", { name: "Fechar" }).click();
    await expect(ficha).toBeHidden();
  }

  const eventos = async () => {
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
    const corpos = await page.evaluate(() => (window as unknown as { enviados: string[] }).enviados);
    return corpos.flatMap((c) => (JSON.parse(c) as { e?: { t: string; r?: string }[] }).e ?? []).filter((e) => e.t === "produto" || e.t === "whatsapp").map((e) => `${e.t}:${e.r}`);
  };
  await expect.poll(async () => (await eventos()).sort()).toEqual(["produto:980001", "whatsapp:980001"]);
  await contexto.close();
});
