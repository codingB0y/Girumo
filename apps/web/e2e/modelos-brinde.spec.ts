import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloLoja } from "../src/lib/modelos/loja";
import { modeloProduto } from "../src/lib/modelos/produto";
import { ehBancoDeTeste } from "./banco-de-teste";

/**
 * O brinde da Yampi na página (F3), com banco: o bilhete da loja, a página de produto e a meta na sacola, pela rota
 * real. O brinde é gravado como o cron grava. Fotos são respondidas pelo teste. Loja FIXA própria. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const LOJA = "e2e-brinde-fixa";
const ENDERECO = "e2e-brinde";
const PAGINA = `/s/${ENDERECO}/loja`;
const PRODUTO = `/s/${ENDERECO}/produto/p-970001`;
const PAGAR = "pagar.loja-exemplo.com.br";
const CONTA = "loja-exemplo";

type Extra = { showcase?: Record<string, unknown>; stock?: number; host?: string };
const produto = (sku_id: number, name: string, price: number, o: Extra = {}) => ({
  sku_id, product_id: sku_id, name, slug: `p-${sku_id}`, category: "Roupas", price, promo_price: null, stock: o.stock ?? 20, active: true,
  showcase: o.showcase ?? {}, images: [{ url: `https://images.yampi.me/e2e/${sku_id}.jpg`, alt: "" }],
  checkout_host: o.host ?? PAGAR, checkout_token: `TOKEN${sku_id}`,
});
const PRODUTOS = [
  produto(970001, "Short de Praia", 55),
  produto(970002, "Meia Listrada", 55),
  produto(970003, "Mochila Verde", 100),
  // Outro caixa: paga à parte, e não soma no pedido dos outros.
  produto(970004, "Boné de Outro Caixa", 96, { host: "outro.loja-exemplo.com.br" }),
  // A última unidade.
  produto(970005, "Chaveiro Raro", 60, { stock: 1 }),
  produto(970009, "Garrafa Exemplo", 25, { showcase: { visivel: false } }),
];
const VENDIDOS = PRODUTOS.slice(0, 5).map((p) => String(p.sku_id));
const FOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 } });
test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
let loja = "";

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

/** Como o cron grava. `null` = a loja não tem brinde; `lidoHa` em minutos. */
async function brinde(o: { minimo?: number | null; ate?: string | null; nome?: string } | null, lidoHa = 0): Promise<void> {
  const gift = o && {
    sku: "970009", nome: o.nome ?? "Garrafa Exemplo", foto: "https://images.yampi.me/e2e/970009.jpg", minimo: o.minimo === undefined ? 150 : o.minimo,
    ate: o.ate ?? null, conta: CONTA,
  };
  ok(
    await banco
      .from("store_product_sync")
      .upsert({ tenant_id: loja, alias: CONTA, gift, gift_read_at: new Date(Date.now() - lidoHa * 60_000).toISOString() }, { onConflict: "tenant_id" })
      .select("tenant_id"),
  );
}

async function publicar(path: string, model: string, versao: number, conteudo: unknown): Promise<void> {
  const paginas = ok(await banco.from("site_pages").select("id, rev").eq("tenant_id", loja).eq("path", path).limit(1));
  const linha =
    paginas[0] ??
    ok(await banco.from("site_pages").insert({ tenant_id: loja, path, name: `Página ${path}`, model, model_version: versao }).select("id, rev").single());
  ok(await banco.from("site_pages").update({ draft: conteudo, rev: linha.rev + 1 }).eq("tenant_id", loja).eq("id", linha.id).select("id"));
  ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: linha.id, p_rev: linha.rev + 1, p_por: null }));
}

async function semear(): Promise<void> {
  const existente = ok(await banco.from("organizations").select("id").eq("slug", LOJA).limit(1));
  loja = existente[0]?.id ?? randomUUID();
  if (!existente[0]) {
    ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo", slug: LOJA, status: "active" }).select("id"));
  }
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(
    await banco
      .from("site_settings")
      .upsert({ tenant_id: loja, slug: ENDERECO, brand: { nome: "Loja Exemplo", whatsapp: "11900000001" } }, { onConflict: "tenant_id" })
      .select("tenant_id"),
  );
  ok(await banco.from("store_products").upsert(PRODUTOS.map((p) => ({ tenant_id: loja, ...p })), { onConflict: "tenant_id,sku_id" }).select("sku_id"));
  await publicar("/loja", "loja", modeloLoja.versao, {
    ...modeloLoja.exemplo, sacola_brinde_mais: "e o brinde vai junto (faltam {falta})", destaque_produtos: VENDIDOS, prateleiras: [{ titulo: "Acessórios", menu: "Acessórios", produtos: [VENDIDOS[2]] }],
  });
  await publicar("/produto", "produto", modeloProduto.versao, { ...modeloProduto.exemplo, botao_sacola: "Pôr na sacola" });
}

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  await semear();
});

let erros: string[] = [];
test.beforeEach(async ({ page }) => {
  test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");
  erros = [];
  page.on("pageerror", (e) => erros.push(e.message));
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  await page.route(/\/(_next\/image|api\/p\/media)|images\.yampi\.me/, (r) => r.fulfill({ contentType: "image/png", body: FOTO }));
});
test.afterEach(() => expect(erros).toEqual([]));

const gaveta = (page: Page) => page.getByRole("dialog", { name: "Sua sacola" });
const meta = (page: Page) => gaveta(page).locator(".gs-meta");
const frase = (page: Page) => meta(page).locator(".gs-frase");
const oferta = (page: Page) => meta(page).locator(".gs-um");
const linhaDoPremio = (page: Page) => gaveta(page).locator(".gs-contas div", { has: page.locator("dt", { hasText: /^Brinde$/ }) }).locator("dd");
const bilhete = (page: Page) => page.locator(".bilhete");
const por = (page: Page, nome: string) => page.getByRole("button", { name: `Adicionar ${nome}` }).first().click();
const semSobra = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
/** A gaveta entra deslizando: a foto espera ela parar. */
const foto = async (page: Page, nome: string) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath(`${nome}.png`) });
};

test("com valor mínimo: falta, o botão que fecha a diferença, ganhou, e falta de novo ao tirar", async ({ page }) => {
  await brinde({ minimo: 150 });
  await page.goto(PAGINA);
  await expect(bilhete(page)).toContainText("Brinde nas compras a partir de R$ 150");
  await expect(bilhete(page)).toContainText("Garrafa Exemplo");
  await bilhete(page).scrollIntoViewIfNeeded();
  await foto(page, "bilhete-390");

  await por(page, "Short de Praia");
  await expect(frase(page)).toHaveText("Faltam R$ 95 para ganhar Garrafa Exemplo");
  await expect(meta(page).locator(".gs-marca")).toContainText("R$ 150");
  await expect(gaveta(page).locator("[aria-live=polite]", { hasText: "Faltam" })).toHaveText("Faltam R$ 95 para ganhar Garrafa Exemplo");
  await expect(linhaDoPremio(page)).toHaveCount(0);
  // Só a mochila fecha a diferença sozinha.
  await expect(oferta(page)).toContainText("Pôr Mochila Verde (R$ 100)");
  await expect(oferta(page)).toContainText("e o brinde vai junto (faltam R$ 95)");
  expect((await oferta(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await foto(page, "sacola-falta-390");

  await oferta(page).focus();
  await page.keyboard.press("Enter");
  await expect(frase(page)).toHaveText("Você ganhou Garrafa Exemplo!");
  await expect(meta(page)).toHaveClass(/gs-cheia/);
  await expect(oferta(page)).toBeHidden();
  await expect(frase(page)).toBeFocused();
  // O foco já leu a frase: a região viva não a repete.
  await expect(gaveta(page).locator("p.gs-sr[aria-live]", { hasText: "ganhou" })).toHaveCount(0);
  await expect(linhaDoPremio(page)).toHaveText("Garrafa Exemplo");
  await page.waitForTimeout(700);
  await foto(page, "sacola-ganhou-390");

  await gaveta(page).getByRole("button", { name: "Tirar Mochila Verde" }).click();
  await expect(frase(page)).toHaveText("Faltam R$ 95 para ganhar Garrafa Exemplo");
  await expect(linhaDoPremio(page)).toHaveCount(0);
  await expect(meta(page)).not.toHaveClass(/gs-cheia/);

  // O brilho é uma vez só.
  await oferta(page).click();
  await expect(meta(page)).toHaveClass(/gs-cheia/);
  await expect(meta(page)).not.toHaveClass(/gs-brilha/);
});

test("no empate ganha mais um do que já está na sacola; se ninguém fecha sozinho, não há botão; vazia, não há meta", async ({ page }) => {
  await brinde({ minimo: 150 });
  await page.goto(PAGINA);
  await por(page, "Short de Praia");
  await gaveta(page).getByRole("button", { name: "Aumentar Short de Praia" }).click();
  await expect(frase(page)).toHaveText("Faltam R$ 40 para ganhar Garrafa Exemplo");
  await expect(oferta(page)).toContainText("Pôr mais um: Short de Praia");
  await gaveta(page).getByRole("button", { name: "Tirar Short de Praia" }).click();
  await expect(meta(page)).toBeHidden();

  await brinde({ minimo: 400 });
  await page.reload();
  await por(page, "Short de Praia");
  await expect(frase(page)).toHaveText("Faltam R$ 345 para ganhar Garrafa Exemplo");
  await expect(oferta(page)).toBeHidden();
});

test("sem valor mínimo: todo pedido leva", async ({ page }) => {
  await brinde({ minimo: null });
  await page.goto(PAGINA);
  await expect(bilhete(page)).toContainText("Todo pedido leva");
  await por(page, "Meia Listrada");
  await expect(frase(page)).toHaveText("Todo pedido leva Garrafa Exemplo");
  await expect(meta(page).locator(".gs-barra")).toHaveCount(0);
  await expect(oferta(page)).toBeHidden();
  await expect(linhaDoPremio(page)).toHaveText("Garrafa Exemplo");
});

test("brinde que acabou ontem, que sumiu entre uma leitura e outra ou lido há mais de uma hora não aparece", async ({ page }) => {
  const ontem = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(Date.now() - 86_400_000);
  const semBrinde = async () => {
    await expect(page.locator("li.cartao").first()).toBeVisible();
    await expect(bilhete(page)).toHaveCount(0);
    await expect(page.locator(".gs-meta")).toHaveCount(0);
    expect(await page.content()).not.toContain("Garrafa Exemplo");
  };
  await brinde({ ate: ontem });
  await page.goto(PAGINA);
  await semBrinde();

  await brinde({});
  await page.reload();
  await expect(bilhete(page)).toBeVisible();
  await brinde(null);
  await page.reload();
  await semBrinde();

  await brinde({}, 61);
  await page.reload();
  await semBrinde();
});

test("regra recusada pela Yampi: a página pública fica como sem brinde", async ({ page }) => {
  ok(
    await banco
      .from("store_product_sync")
      .upsert(
        { tenant_id: loja, alias: CONTA, gift: { recusados: [{ motivo: "desativado", campos: ["active:false"] }], conta: CONTA }, gift_read_at: new Date().toISOString() },
        { onConflict: "tenant_id" },
      )
      .select("tenant_id"),
  );
  for (const endereco of [PAGINA, PRODUTO]) {
    await page.goto(endereco);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator(".bilhete, .linha-brinde, .faixa-brinde, .gs-meta")).toHaveCount(0);
    expect(await page.content()).not.toContain("desligado");
  }
});

test("produto: a linha, a faixa, a barra e a meta na gaveta com as contas; sem corte em 360 px", async ({ page }) => {
  await brinde({ minimo: 150 });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(PRODUTO);
  await expect(page.locator(".linha-brinde")).toContainText("Compras a partir de R$ 150 levam Garrafa Exemplo");
  await expect(page.locator(".faixa-brinde")).toContainText("Garrafa Exemplo");
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
  await page.locator(".linha-brinde").scrollIntoViewIfNeeded();
  await foto(page, "produto-linha-360");
  // A barra entra quando o botão do começo sai da tela e o do fecho ainda não chegou.
  await page.setViewportSize({ width: 360, height: 420 });
  await page.evaluate(() => window.scrollTo(0, document.querySelector(".acao")!.getBoundingClientRect().bottom + window.scrollY + 1));
  await expect(page.locator(".barra")).toHaveClass(/on/);
  await expect(page.locator(".barra .com-brinde")).toHaveText("brinde a partir de R$ 150");
  await foto(page, "produto-faixa-barra-360");
  await page.setViewportSize({ width: 360, height: 800 });

  await page.getByRole("button", { name: "Pôr na sacola" }).first().click();
  await expect(frase(page)).toHaveText("Faltam R$ 95 para ganhar Garrafa Exemplo");
  await expect(gaveta(page).locator(".gs-contas")).toBeVisible();
  // Esta página só vende o produto dela: um só a mais não fecha a diferença.
  await expect(oferta(page)).toBeHidden();
  expect(await gaveta(page).evaluate((g) => g.scrollWidth - g.clientWidth)).toBeLessThanOrEqual(0);
  await foto(page, "produto-sacola-360");
});

test("em 1280: o bilhete tem no máximo 520 px", async ({ page }) => {
  await brinde({ minimo: 150 });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(PAGINA);
  await bilhete(page).scrollIntoViewIfNeeded();
  expect((await bilhete(page).boundingBox())!.width).toBeLessThanOrEqual(520);
  await foto(page, "bilhete-1280");
  await por(page, "Mochila Verde");
  await expect(frase(page)).toContainText("Faltam R$ 50");
  await foto(page, "sacola-1280");
  await page.goto(PRODUTO);
  await page.locator(".linha-brinde").scrollIntoViewIfNeeded();
  await foto(page, "produto-1280");
});

test("o desenho da hora do toque não comemora: só o que o servidor confirmou", async ({ page }) => {
  await brinde({ minimo: 150 });
  await page.goto(PAGINA);
  await por(page, "Mochila Verde");
  await expect(frase(page)).toContainText("Faltam R$ 50");
  let soltar = () => {};
  const presa = new Promise<void>((r) => (soltar = r));
  await page.route("**/api/p/site/sacola", async (r) => {
    await presa;
    await r.continue();
  });
  await gaveta(page).getByRole("button", { name: "Aumentar Mochila Verde" }).click();
  await expect(gaveta(page).locator(".gs-n")).toHaveText("2");
  await expect(frase(page)).toContainText("Faltam R$ 50");
  await expect(meta(page)).not.toHaveClass(/gs-cheia|gs-brilha/);
  await expect(linhaDoPremio(page)).toHaveCount(0);
  await expect(gaveta(page).locator("p.gs-sr[aria-live]", { hasText: "ganhou" })).toHaveCount(0);
  soltar();
  await expect(frase(page)).toHaveText("Você ganhou Garrafa Exemplo!");
  await expect(meta(page)).toHaveClass(/gs-cheia/);
  await expect(linhaDoPremio(page)).toHaveText("Garrafa Exemplo");
});

test("quem voltou sem estoque não é oferecido de novo", async ({ page }) => {
  await brinde({ minimo: 120 });
  await page.goto(PAGINA);
  await por(page, "Chaveiro Raro");
  await expect(oferta(page)).toContainText("Pôr mais um: Chaveiro Raro");
  await oferta(page).click();
  await expect(gaveta(page)).toContainText("só temos 1.");
  await expect(oferta(page)).toContainText("Pôr Mochila Verde");
});

test("a meta que some com o foco dentro manda o foco para o título da sacola", async ({ page }) => {
  await brinde({ minimo: 150 });
  await page.goto(PAGINA);
  await por(page, "Short de Praia");
  await oferta(page).focus();
  // Outra aba põe um item de outro caixa: viram dois pagamentos.
  await page.evaluate(() => {
    const chave = document.querySelector("dialog[data-girumo-sacola]")!.getAttribute("data-girumo-sacola")!;
    localStorage.setItem(chave, "1|970001:1,970004:1");
    window.dispatchEvent(new StorageEvent("storage", { key: chave }));
  });
  await expect(meta(page)).toBeHidden();
  await expect(gaveta(page).getByRole("heading", { name: "Sua sacola" })).toBeFocused();
});

test("alvos de 44 px na quantidade e no Tirar, na loja e no produto", async ({ page }) => {
  await brinde({ minimo: 150 });
  for (const endereco of [PAGINA, PRODUTO]) {
    await page.goto(endereco);
    if (endereco === PAGINA) await por(page, "Short de Praia");
    else await page.getByRole("button", { name: "Pôr na sacola" }).first().click();
    for (const nome of ["Diminuir Short de Praia", "Aumentar Short de Praia", "Tirar Short de Praia"]) {
      const caixa = (await gaveta(page).getByRole("button", { name: nome }).boundingBox())!;
      expect(Math.min(caixa.width, caixa.height), `${endereco} ${nome}`).toBeGreaterThanOrEqual(44);
    }
    // A área de toque é maior que a palavra: ela acaba onde o preço acaba.
    const fora = await gaveta(page).evaluate((g) => {
      const fim = (classe: string) => {
        const texto = document.createRange();
        texto.selectNodeContents(g.querySelector(classe)!);
        return texto.getBoundingClientRect().right;
      };
      return Math.abs(fim(".gs-tirar") - fim(".gs-preco"));
    });
    expect(fora, `${endereco} Tirar`).toBeLessThanOrEqual(1);
    await page.evaluate(() => localStorage.clear());
  }
});

test("nome comprido sem espaço não é cortado em 360 px", async ({ page }) => {
  await brinde({ minimo: 150, nome: "GarrafaTermicaExemploEdicaoLimitadaSemEspacoNenhum2026" });
  await page.setViewportSize({ width: 360, height: 800 });
  const cabe = (seletor: string) =>
    page.locator(seletor).first().evaluate((e) => Math.max(...[e, ...e.querySelectorAll("*")].map((x) => x.getBoundingClientRect().right)) - e.getBoundingClientRect().right);
  await page.goto(PRODUTO);
  expect(await cabe(".linha-brinde")).toBeLessThanOrEqual(0.5);
  expect(await cabe(".faixa-brinde")).toBeLessThanOrEqual(0.5);
  await page.getByRole("button", { name: "Pôr na sacola" }).first().click();
  await expect(meta(page)).toBeVisible();
  expect(await cabe(".gs-meta")).toBeLessThanOrEqual(0.5);
  await page.goto(PAGINA);
  expect(await cabe(".bilhete")).toBeLessThanOrEqual(0.5);
});
