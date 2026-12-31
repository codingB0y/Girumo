import { randomUUID } from "node:crypto";

import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloCatalogo } from "../src/lib/modelos/catalogo";
import { ehBancoDeTeste } from "./banco-de-teste";

/**
 * O catálogo de verdade, com banco (Jornada, M13): a página geral e as de categoria saindo de uma linha, o filtro pela
 * URL, a ficha, o botão do WhatsApp e o que a etiqueta conta. No fim, o catálogo em que cada produto tem a própria página
 * (F21). Uma loja FIXA para cada um. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const PAGINA = "/s/e2e-catalogo/catalogo";
const CHAVE = "gs_e2ecatalogo00000";
const FOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const PRODUTOS = [
  { sku_id: 980001, product_id: 98001, name: "Conjunto Exemplo - 2", slug: "conjunto-exemplo", category: "Conjuntos", price: 100, stock: 3, active: true },
  { sku_id: 980002, product_id: 98001, name: "Conjunto Exemplo - 4", slug: "conjunto-exemplo", category: "Conjuntos", price: 120, stock: 0, active: true },
  { sku_id: 980003, product_id: 98003, name: "Vestido Exemplo", slug: "vestido-exemplo", category: "Meninos/Meninas", price: 50, stock: 0, active: true },
  { sku_id: 980004, product_id: 98004, name: "Fora de Linha", slug: "fora-de-linha", category: "Coleção Antiga", price: 10, stock: 1, active: false },
];
const FIXA: Loja = { slug: "e2e-catalogo-fixa", endereco: "e2e-catalogo", produtos: PRODUTOS, conteudo: modeloCatalogo.exemplo };

type Loja = { slug: string; endereco: string; produtos: readonly { sku_id: number }[]; conteudo: unknown };

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 } });
test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

async function semear({ slug, endereco, produtos, conteudo }: Loja): Promise<void> {
  const existente = ok(await banco.from("organizations").select("id").eq("slug", slug).limit(1));
  const loja = existente[0]?.id ?? randomUUID();
  if (!existente[0]) {
    ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo Catálogo", slug, status: "active" }).select("id"));
  }
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(
    await banco
      .from("site_settings")
      .upsert({ tenant_id: loja, slug: endereco, brand: { nome: "Loja Exemplo", whatsapp: "11900000000" } }, { onConflict: "tenant_id" })
      .select("tenant_id"),
  );
  ok(
    await banco
      .from("store_products")
      .upsert(produtos.map((p) => ({ tenant_id: loja, ...p })), { onConflict: "tenant_id,sku_id" })
      .select("sku_id"),
  );

  const paginas = ok(await banco.from("site_pages").select("id, rev").eq("tenant_id", loja).eq("path", "/catalogo").limit(1));
  const pagina =
    paginas[0] ??
    ok(await banco.from("site_pages").insert({ tenant_id: loja, path: "/catalogo", name: "Catálogo", model: "catalogo", model_version: 1 }).select("id, rev").single());
  ok(
    await banco
      .from("site_pages")
      .update({ draft: conteudo, seo: { titulo: "Atacado da {loja}", descricao: "Peças no atacado" }, rev: pagina.rev + 1 })
      .eq("tenant_id", loja)
      .eq("id", pagina.id)
      .select("id"),
  );
  ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: pagina.id, p_rev: pagina.rev + 1, p_por: null }));
}

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  await semear(FIXA);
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
  // Na tela mais estreita, o texto do botão continua numa linha.
  await page.setViewportSize({ width: 320, height: 800 });
  const linhas = await page.locator(".card .ver").evaluateAll(async (botoes) => {
    await document.fonts.ready;
    return botoes.map((b) => {
      const trecho = document.createRange();
      trecho.selectNode(b.firstChild!);
      return trecho.getClientRects().length;
    });
  });
  expect(linhas).toEqual([1, 1]);
  await semCorte(page);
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

/** Abre `endereco` com a etiqueta, faz os `passos` e confere os eventos de produto e de WhatsApp. */
async function conta(browser: Browser, endereco: string, passos: (page: Page) => Promise<void>, esperados: string[]): Promise<void> {
  // A etiqueta é injetada com a configuração respondida aqui: a Jornada da loja segue desligada no banco.
  const contexto = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 }, bypassCSP: true });
  await contexto.addInitScript(() => {
    const enviados: string[] = [];
    Object.assign(window, { enviados });
    navigator.sendBeacon = (_url, corpo) => Boolean(enviados.push(String(corpo)));
  });
  const page = await contexto.newPage();
  await page.route("**/api/p/j/c/*", (r) => r.fulfill({ json: { ligado: true, loja: "e2e", dominios: [], checkout: [], aviso: null } }));
  await page.route(/images\.yampi\.me|_next\/image/, (r) => r.fulfill({ contentType: "image/png", body: FOTO }));
  await page.goto(endereco);
  await page.evaluate((chave) => {
    // O WhatsApp não abre no teste: o clique segue, só a navegação para.
    window.addEventListener("click", (e) => (e.target as Element).closest('a[href*="wa.me"]') && e.preventDefault());
    const s = document.createElement("script");
    s.src = "/j/t.js";
    s.dataset.girumo = chave;
    document.head.appendChild(s);
  }, CHAVE);
  await page.waitForFunction(() => Boolean((window as unknown as { Girumo?: { visita(): string } }).Girumo?.visita()));

  await passos(page);

  const eventos = async () => {
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
    const corpos = await page.evaluate(() => (window as unknown as { enviados: string[] }).enviados);
    return corpos.flatMap((c) => (JSON.parse(c) as { e?: { t: string; r?: string }[] }).e ?? []).filter((e) => e.t === "produto" || e.t === "whatsapp").map((e) => `${e.t}:${e.r}`);
  };
  await expect.poll(async () => (await eventos()).sort()).toEqual(esperados);
  await contexto.close();
}

test("com a etiqueta: abrir a ficha e tocar no WhatsApp contam `produto` e `whatsapp` com o SKU, uma vez", async ({ browser }) => {
  await conta(browser, PAGINA, async (page) => {
    const ficha = page.getByRole("dialog", { name: "Conjunto Exemplo" });
    for (let vez = 0; vez < 2; vez++) {
      await page.getByRole("button", { name: /Ver o kit.*Conjunto Exemplo/ }).click();
      await expect(ficha).toBeVisible();
      if (vez === 0) await ficha.getByRole("link", { name: "Chamar no WhatsApp" }).click();
      await ficha.getByRole("button", { name: "Fechar" }).click();
      await expect(ficha).toBeHidden();
    }
  }, ["produto:980001", "whatsapp:980001"]);
});

test.describe("com uma página por produto", () => {
  const CATALOGO = "/s/e2e-catalogo-produto/catalogo";
  const VIDEO = "https://videos.loja-exemplo.com.br/praia.mp4";
  const kit = (n: number, nome: string, slug: string, o: { stock?: number; fotos?: number; showcase?: object } = {}) => ({
    sku_id: 981000 + n, product_id: 981000 + n, name: nome, slug, category: "Conjuntos", price: 200, stock: o.stock ?? 5, active: true, showcase: o.showcase ?? {},
    images: Array.from({ length: o.fotos ?? 0 }, (_v, i) => ({ url: `https://images.yampi.me/e2e/${981000 + n}-${i}.jpg`, alt: "" })),
  });
  const POR_PRODUTO: Loja = {
    slug: "e2e-catalogo-produto", endereco: "e2e-catalogo-produto",
    produtos: [
      kit(1, "Kit Praia", "kit-praia", {
        fotos: 3,
        showcase: { idades: "2 a 8 anos", resumo: "Dez peças de exemplo, do 2 ao 8. Cada camiseta vem com um detalhe diferente na estampa, e as cores mudam de um kit para o outro.", video: VIDEO },
      }),
      kit(2, "Kit Campo", "kit-campo"),
      kit(3, "Kit Frio", "kit-frio", { stock: 0 }),
    ],
    conteudo: {
      ...modeloCatalogo.exemplo, cartao_abre: "aqui", prod_mensagem: "Quero o {produto}: {kit}, {idades}, por {total}. ({codigo})", prod_sob: "Frase de exemplo embaixo do botão.",
      extras: [{ produto: ["981001"], pecas: "10", quantidade: "10 peças", revenda: "R$ 35,00" }],
      paginas: [{ produto: ["981001"], codigo: "PRAIA" }],
    },
  };
  const barra = (page: Page) => page.locator(".barra");
  const pedir = (page: Page) => page.locator(".compra a.btn-zap");
  const pedido = async (page: Page) => new URL((await pedir(page).getAttribute("href"))!).searchParams.get("text");

  test.beforeAll(async () => {
    if (TEM_BANCO) await semear(POR_PRODUTO);
  });
  test.beforeEach(async ({ page }) => {
    await page.route(/images\.yampi\.me|_next\/image/, (r) => r.fulfill({ contentType: "image/png", body: FOTO }));
    await page.route("https://videos.loja-exemplo.com.br/**", (r) => r.fulfill({ contentType: "video/mp4", body: Buffer.alloc(32) }));
  });

  test("o cartão abre a página dele, o pedido leva o que é do produto e o fim volta ao catálogo", async ({ page }) => {
    const erros: string[] = [];
    page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
    page.on("pageerror", (e) => erros.push(e.message));
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(CATALOGO);
    await page.getByRole("link", { name: /Ver o kit.*Kit Praia/ }).click();
    await expect(page).toHaveURL(new RegExp(`${CATALOGO}/kit-praia$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kit Praia");
    await expect(page).toHaveTitle("Kit Praia · Loja Exemplo");
    expect(await pedido(page)).toBe("Quero o Kit Praia: 10 peças, 2 a 8 anos, por R$ 200. (PRAIA)");
    await semCorte(page);
    await page.locator(".outros").getByRole("link", { name: /Ver o kit.*Kit Frio/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kit Frio");
    // Esgotado: a mensagem da ficha, que pergunta por ele, e nenhuma barra de comprar.
    await expect(page.locator(".chips .esgotado")).toBeVisible();
    expect(await pedido(page)).toContain("Kit Frio (cód. 981003)");
    await expect(barra(page)).toHaveCount(0);
    await page.getByRole("link", { name: "Ver o catálogo inteiro" }).click();
    await expect(titulos(page)).toHaveText(["Kit Campo", "Kit Frio", "Kit Praia"]);
    expect((await page.goto(`${CATALOGO}/kit-inventado`))?.status()).toBe(404);
    expect(erros.filter((e) => !/status of 404/.test(e))).toEqual([]);
  });

  test("a barra do celular aparece quando o botão sai da tela, e some quando ele volta", async ({ page }) => {
    await page.goto(`${CATALOGO}/kit-praia`);
    await expect(barra(page)).toHaveJSProperty("inert", true);
    await expect(barra(page)).not.toBeInViewport();
    // O botão acabou de sair, e boa parte da caixa dele ainda está à vista.
    const aVista = await page.evaluate(() => {
      window.scrollBy({ top: document.querySelector(".compra .btn-zap")!.getBoundingClientRect().bottom + 2, behavior: "instant" });
      const caixa = document.querySelector(".compra")!.getBoundingClientRect();
      return caixa.bottom / caixa.height;
    });
    expect(aVista).toBeGreaterThan(0.2);
    await expect(barra(page)).toBeInViewport({ ratio: 1 });
    await expect(barra(page)).toHaveJSProperty("inert", false);
    await expect(barra(page).getByRole("link")).toHaveAttribute("href", (await pedir(page).getAttribute("href"))!);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(barra(page)).not.toBeInViewport();
    await page.setViewportSize({ width: 1000, height: 700 });
    await expect(barra(page)).toBeHidden();
  });

  test("o vídeo só é pedido no toque e abre no lugar da capa", async ({ page }) => {
    const pedidos: string[] = [];
    page.on("request", (r) => pedidos.push(r.url()));
    await page.goto(`${CATALOGO}/kit-praia`);
    expect(pedidos.filter((u) => u.includes(".mp4"))).toEqual([]);
    await page.locator(".phone").getByRole("button").click();
    const video = page.locator(".phone video");
    await expect(video).toHaveAttribute("src", VIDEO);
    await expect(video).toBeFocused();
  });

  test("a foto ampliada fecha no toque em volta, sem acionar o que está atrás", async ({ page }) => {
    await page.goto(`${CATALOGO}/kit-praia`);
    const abre = page.getByRole("button", { name: "Ampliar a foto 2" });
    const janela = page.getByRole("dialog", { name: "Foto ampliada" });
    await abre.click();
    await page.evaluate(() => {
      Object.assign(window, { atras: 0 });
      document.addEventListener("click", (e) => { if (!(e.target as Element).closest("[popover]")) (window as unknown as { atras: number }).atras++; }, true);
    });
    await page.mouse.click(6, 6);
    await expect(janela).toBeHidden();
    await expect(abre).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as { atras: number }).atras)).toBe(0);
    await abre.click();
    await janela.getByRole("img").click();
    await expect(janela).toBeVisible();
  });

  test.describe("sem JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("a foto abre grande e fecha", async ({ page }) => {
      await page.goto(`${CATALOGO}/kit-praia`);
      await page.getByRole("button", { name: "Ampliar a foto 2" }).click();
      const janela = page.getByRole("dialog", { name: "Foto ampliada" });
      await expect(janela).toBeVisible();
      await expect(janela.getByRole("img")).toHaveAttribute("alt", "Kit Praia, foto 2");
      await janela.getByRole("button", { name: "Fechar a foto" }).click();
      await expect(janela).toBeHidden();
    });
  });

  test("com a etiqueta: a visita à página conta o produto, e o toque no botão, o WhatsApp dele", async ({ browser }) => {
    await conta(browser, `${CATALOGO}/kit-praia`, (page) => pedir(page).click(), ["produto:981001", "whatsapp:981001"]);
  });
});
