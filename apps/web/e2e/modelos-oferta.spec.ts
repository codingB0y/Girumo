import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloOferta } from "../src/lib/modelos/oferta";
import { ehBancoDeTeste } from "./banco-de-teste";

/**
 * A oferta com checkout de verdade, com banco (Jornada, M12): a página no ar, o preço saindo da tabela, a compra direta
 * e a sacola na mesma página, pela rota real. A Yampi é respondida pelo teste. Loja FIXA própria. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const LOJA = "e2e-oferta-fixa";
const ENDERECO = "e2e-oferta";
const PAGINA = `/s/${ENDERECO}/oferta`;
const PAGAR = "pagar.loja-exemplo.com.br";
const produto = (sku_id: number, name: string, price: number) => ({
  sku_id, product_id: sku_id, name, slug: `p-${sku_id}`, category: "Pacotes", price, promo_price: null, stock: 20, active: true,
  checkout_host: PAGAR, checkout_token: `TOKEN${sku_id}`,
});
const PRODUTOS = [produto(970001, "Pacote Um", 200), produto(970002, "Pacote Dois", 360), produto(970003, "Pacote Três", 640)];
const VIDEOS = "https://videos.loja-exemplo.com.br";
const PONTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 } });
test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
let loja = "";

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

const gravar = async (produtos = PRODUTOS) =>
  ok(await banco.from("store_products").upsert(produtos.map((p) => ({ tenant_id: loja, ...p })), { onConflict: "tenant_id,sku_id" }).select("sku_id"));

async function semear(): Promise<void> {
  const existente = ok(await banco.from("organizations").select("id").eq("slug", LOJA).limit(1));
  loja = existente[0]?.id ?? randomUUID();
  if (!existente[0]) {
    ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo Oferta", slug: LOJA, status: "active" }).select("id"));
  }
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(
    await banco
      .from("site_settings")
      .upsert({ tenant_id: loja, slug: ENDERECO, brand: { nome: "Loja Exemplo", whatsapp: "11900000001" } }, { onConflict: "tenant_id" })
      .select("tenant_id"),
  );
  await gravar();
  const foto = (nome: string) => ({ midia: `e2e-oferta-${nome}`, alt: "Foto de exemplo" });
  const conteudo = {
    ...modeloOferta.exemplo,
    loja_video: `${VIDEOS}/loja.mp4`, loja_capa: foto("loja"), loja_video_titulo: "Por onde entrar", loja_video_texto: "Rua de Exemplo, 10",
    loja_video_botao: "Ver as opções",
    cliente_video: `${VIDEOS}/cliente.mp4`, cliente_capa: foto("cliente"), cliente_capa_mini: foto("mini"),
    kits: [
      ...PRODUTOS.map((p, i) => ({ produtos: [String(p.sku_id)], nome: p.name, pecas: String(20 * (i + 1)) })),
      { produtos: [String(PRODUTOS[0]!.sku_id), String(PRODUTOS[1]!.sku_id)], nome: "Os dois juntos", pecas: "60" },
    ],
    quantidade: true,
    sacola: true,
  };
  const paginas = ok(await banco.from("site_pages").select("id, rev").eq("tenant_id", loja).eq("path", "/oferta").limit(1));
  const pagina =
    paginas[0] ??
    ok(await banco.from("site_pages").insert({ tenant_id: loja, path: "/oferta", name: "Oferta", model: "oferta", model_version: 1 }).select("id, rev").single());
  ok(await banco.from("site_pages").update({ draft: conteudo, rev: pagina.rev + 1 }).eq("tenant_id", loja).eq("id", pagina.id).select("id"));
  ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: pagina.id, p_rev: pagina.rev + 1, p_por: null }));
}

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  await semear();
});
test.afterAll(async () => {
  if (TEM_BANCO) await gravar();
});

test.beforeEach(async ({ page }) => {
  test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");
  await gravar();
  await page.route(`https://${PAGAR}/**`, (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Pagamento</title>" }));
  await page.route(/\/(_next\/image|api\/p\/media)/, (r) => r.fulfill({ contentType: "image/png", body: PONTO }));
  await page.route(`${VIDEOS}/**`, (r) => r.fulfill({ contentType: "video/mp4", body: Buffer.alloc(32) }));
});

const ficha = (page: Page, nome: string) => page.locator("article.ficha", { has: page.getByRole("heading", { name: nome, exact: true }) });
const direto = (page: Page, nome: string) => ficha(page, nome).locator("[data-sacola-direto]");

test("no ar: preços da tabela, sem erro de política de segurança, sem corte em 360 e com o pagamento na própria página", async ({ page }) => {
  const erros: string[] = [];
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  await page.setViewportSize({ width: 360, height: 800 });
  expect((await page.goto(PAGINA))?.status()).toBe(200);
  await expect(ficha(page, "Pacote Um").locator(".preco .p")).toHaveText("R$ 10");
  await expect(ficha(page, "Pacote Dois").locator(".eco")).toContainText("Poupa R$ 40");
  await expect(direto(page, "Pacote Um")).toHaveAttribute("href", new RegExp(`^https://${PAGAR}/r/TOKEN970001:1\\?metadata\\[pagina\\]=`));
  await expect(page.locator(".barra")).toHaveClass(/off/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(erros.filter((e) => /Content Security Policy/i.test(e))).toEqual([]);
});

test("as fichas entram ao rolar; sem JavaScript já estão na tela", async ({ page, browser, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const opacidade = (p: Page) => ficha(p, "Os dois juntos").evaluate((el) => getComputedStyle(el).opacity);
  await page.goto(PAGINA);
  expect(await opacidade(page)).toBe("0");
  await ficha(page, "Os dois juntos").scrollIntoViewIfNeeded();
  await expect.poll(() => opacidade(page)).toBe("1");

  const semScript = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    const parada = await semScript.newPage();
    await parada.goto(PAGINA);
    expect(await opacidade(parada)).toBe("1");
  } finally {
    await semScript.close();
  }
});

test("preço e promoção mudados na tabela mudam a ficha, o fecho e o link no recarregar", async ({ page }) => {
  await page.goto(PAGINA);
  await gravar([{ ...PRODUTOS[0], promo_price: 150 as unknown as null, checkout_token: "TROCADO9700" }]);
  await page.reload();
  await expect(ficha(page, "Pacote Um").locator(".total")).toHaveText("R$ 200R$ 150 no total");
  await expect(page.locator(".fecho .escolha a").first()).toContainText("R$ 150");
  await expect(direto(page, "Pacote Um")).toHaveAttribute("href", /\/r\/TROCADO9700:1\?/);
});

test("compra direta leva a quantidade da ficha ao pagamento, com 9 e com 1", async ({ page }) => {
  await page.goto(PAGINA);
  const campo = ficha(page, "Pacote Um").getByLabel("Quantidade");
  await campo.fill("9");
  await expect(direto(page, "Pacote Um")).toHaveAttribute("href", /\/r\/TOKEN970001:9\?/);
  await campo.fill("1");
  await expect(direto(page, "Pacote Um")).toHaveAttribute("href", /\/r\/TOKEN970001:1\?/);
  await campo.fill("9");
  // O topo e o fecho vendem a mesma quantidade, e o botão diz quanto é.
  await expect(page.locator(".hc-kit a").first()).toHaveAttribute("href", /TOKEN970001:9\?/);
  await expect(page.locator(".fecho .escolha a").first()).toContainText("R$ 1.800");
  await expect(direto(page, "Pacote Um")).toContainText("R$ 1.800");
  await direto(page, "Pacote Um").click();
  await page.waitForURL(`https://${PAGAR}/r/TOKEN970001:9?**`);
});

test("a sacola pela rota de verdade: soma, confere antes de pagar e diz o que acabou com a página aberta", async ({ page }) => {
  await page.goto(PAGINA);
  const gaveta = page.getByRole("dialog", { name: "Seu pedido" });
  await ficha(page, "Pacote Um").getByRole("button", { name: "Pôr na sacola" }).click();
  await expect(gaveta).toContainText("Pacote Um");
  await gaveta.getByRole("button", { name: "Fechar a janela" }).click();
  await ficha(page, "Pacote Dois").getByRole("button", { name: "Pôr na sacola" }).click();
  await expect(gaveta.locator(".gs-total")).toContainText("560,00");
  await gravar([{ ...PRODUTOS[0], stock: 0 }]);
  const pagar = gaveta.getByRole("link", { name: "Ir para o pagamento" });
  await pagar.click();
  await expect(gaveta.getByRole("status")).toContainText("Pacote Um: acabou e saiu do pedido.");
  await expect(pagar).toHaveAttribute("href", /\/r\/TOKEN970002:1\?/);
  await pagar.click();
  await page.waitForURL(`https://${PAGAR}/r/TOKEN970002:1?**`);
  await page.goto(PAGINA);
  await expect(ficha(page, "Pacote Um")).toContainText("Acabou");
  await expect(direto(page, "Pacote Um")).toHaveCount(0);
});

test("vídeos: a capa pequena toca o do cliente onde ele está; o da loja abre com a capa e o botão dele leva às opções", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { tocou: string[] };
    w.tocou = [];
    const anotar = (feito: string) => function (this: HTMLMediaElement) { w.tocou.push(`${feito} ${this.closest("[id]")!.id}`); return Promise.resolve(); };
    HTMLMediaElement.prototype.play = anotar("toca");
    HTMLMediaElement.prototype.pause = anotar("para");
  });
  const tocou = () => page.evaluate(() => (window as unknown as { tocou: string[] }).tocou);
  await page.goto(PAGINA);
  await expect(page.locator(".player video[poster]")).toHaveCount(0);
  await page.getByRole("link", { name: "Ver o vídeo de um cliente" }).click();
  await expect(page.locator("#video")).toBeInViewport({ ratio: 0.9 });
  expect(await tocou()).toEqual(["toca video"]);

  await page.getByRole("button", { name: "Ver o vídeo da loja" }).click();
  const janela = page.getByRole("dialog", { name: "Por onde entrar" });
  await expect(janela).toContainText("Rua de Exemplo, 10");
  await expect(janela.locator("video")).toHaveAttribute("poster", /e2e-oferta-loja/);
  // A faixa ao lado do vídeo já é fora dele.
  await page.mouse.click(5, 400);
  await expect(janela).toBeHidden();
  await page.getByRole("button", { name: "Ver o vídeo da loja" }).click();
  await janela.getByRole("button", { name: "Ver as opções" }).click();
  await expect(janela).toBeHidden();
  await expect.poll(tocou).toEqual(["toca video", "toca v-loja", "para v-loja", "toca v-loja", "para v-loja"]);
  await expect.poll(() => page.locator("#kits").evaluate((el) => Math.abs(Math.round(el.getBoundingClientRect().top)))).toBeLessThanOrEqual(2);
});

test("frete na chamada: a opção escolhida vai inteira, com a quantidade da ficha, em 360 px", async ({ page }) => {
  const pedidos: { cep: string; itens: { sku: string; quantidade: number }[] }[] = [];
  await page.route("**/api/p/site/frete", (r) => {
    pedidos.push(r.request().postDataJSON() as (typeof pedidos)[number]);
    return r.fulfill({ json: { opcoes: [{ nome: "Correios", preco: 10 * pedidos.length, prazo: "5 dias" }] } });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(PAGINA);
  const bloco = page.locator(".hc-lista [data-frete-sku]");
  await bloco.getByLabel("Quanto fica o frete?").fill("01001000");
  await bloco.getByRole("button", { name: "Calcular" }).click();
  await expect(bloco).toContainText("10,00");
  expect(pedidos[0]).toMatchObject({ cep: "01001000", itens: [{ sku: "970001", quantidade: 1 }] });
  await bloco.getByLabel("Qual opção").selectOption({ label: "Os dois juntos" });
  await expect(bloco).toContainText("20,00");
  expect(pedidos[1]?.itens).toEqual([{ sku: "970001", quantidade: 1 }, { sku: "970002", quantidade: 1 }]);
  await ficha(page, "Pacote Um").getByLabel("Quantidade").fill("9");
  await expect(bloco).toContainText("30,00");
  expect(pedidos[2]?.itens[0]).toEqual({ sku: "970001", quantidade: 9 });
  await bloco.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  for (const alvo of [bloco.getByRole("button"), bloco.locator("input"), bloco.locator("select")]) {
    expect((await alvo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await bloco.screenshot({ path: test.info().outputPath("frete-oferta.png") });
});

test("com a etiqueta: pôr na sacola conta `sacola` e seguir para o pagamento conta `checkout`, uma vez cada", async ({ browser }) => {
  // A etiqueta é injetada com a configuração respondida aqui: a Jornada da loja segue desligada no banco.
  const contexto = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 }, bypassCSP: true });
  const enviados: string[] = [];
  await contexto.exposeBinding("__beacon", (_fonte, corpo: string) => void enviados.push(corpo));
  await contexto.addInitScript(() => {
    const w = window as unknown as { __beacon(c: string): Promise<void> };
    navigator.sendBeacon = (_url, corpo) => (void w.__beacon(String(corpo)), true);
  });
  const page = await contexto.newPage();
  await page.route("**/api/p/j/c/*", (r) => r.fulfill({ json: { ligado: true, loja: "e2e", dominios: [], checkout: [PAGAR], aviso: null } }));
  // A Yampi demora o bastante para o último pacote sair antes de a página fechar.
  await page.route(`https://${PAGAR}/**`, async (r) => {
    await new Promise((pronto) => setTimeout(pronto, 600));
    await r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Pagamento</title>" });
  });
  await page.goto(PAGINA);
  await page.addScriptTag({ content: 'var s=document.createElement("script");s.src="/j/t.js";s.dataset.girumo="gs_e2eoferta0000000";document.head.appendChild(s);' });
  await page.waitForFunction(() => Boolean((window as unknown as { Girumo?: { visita(): string } }).Girumo?.visita()));
  await page.evaluate(() => window.addEventListener("click", () => setTimeout(() => window.dispatchEvent(new Event("pagehide")), 0)));
  const gaveta = page.getByRole("dialog", { name: "Seu pedido" });
  await ficha(page, "Pacote Um").getByRole("button", { name: "Pôr na sacola" }).click();
  await gaveta.getByRole("link", { name: "Ir para o pagamento" }).click();
  await page.waitForURL(`https://${PAGAR}/**`);
  const eventos = () =>
    enviados.flatMap((c) => (JSON.parse(c) as { e?: { t: string; r?: string }[] }).e ?? []).filter((e) => e.t === "sacola" || e.t === "checkout").map((e) => `${e.t}:${e.r}`);
  await expect.poll(eventos).toEqual(["sacola:970001", "checkout:970001"]);
  await contexto.close();
});
