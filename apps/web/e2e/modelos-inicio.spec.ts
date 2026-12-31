import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloArtigo } from "../src/lib/modelos/blog/artigo";
import { modeloCatalogo } from "../src/lib/modelos/catalogo";
import { modeloInicio } from "../src/lib/modelos/inicio";
import { modeloLoja } from "../src/lib/modelos/loja";
import { modeloProduto } from "../src/lib/modelos/produto";
import { ehBancoDeTeste } from "./banco-de-teste";

/**
 * O Início da loja com banco (Jornada, M15): a raiz da loja no ar, com catálogo, blog, chat e vídeos. Loja FIXA própria,
 * dado todo inventado. Fotos e vídeos são respondidos pelo teste.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const LOJA = "e2e-inicio-fixa";
const ENDERECO = "e2e-inicio";
const PAGINA = `/s/${ENDERECO}`;
/** Outra loja, só com partes escondidas: a página publicada fica em cache, então não dá para republicar a primeira. */
const ENDERECO_B = "e2e-inicio-b";
/** Outra, com a Loja no ar e duas prateleiras. */
const ENDERECO_C = "e2e-inicio-c";
const CHAT = "gw_e2einiciolojaaaa";
/** O da loja C, que abre no botão. */
const CHAT_C = "gw_e2einiciolojaccc";
const NO_BOTAO = `/s/${ENDERECO_C}/no-botao`;
const PAGAR = "pagar.loja-exemplo.com.br";

const produto = (sku_id: number, name: string, category: string, price: number) => ({
  sku_id, product_id: sku_id, name, slug: `p-${sku_id}`, category, price, promo_price: null, stock: 20, active: true, showcase: {},
  images: [{ url: `https://images.yampi.me/e2e/${sku_id}.jpg`, alt: "" }], checkout_host: PAGAR, checkout_token: `TOKEN${sku_id}`,
});
const PRODUTOS = [produto(990001, "Pacote Azul", "Primeira linha", 300), produto(990002, "Pacote Verde", "Segunda linha", 500)];
const FOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const ROTEIRO = {
  v: 1,
  start: "p1",
  nodes: [
    { id: "p1", type: "pergunta", text: "Como posso ajudar?", label: "Ajuda", options: [{ id: "a", text: "Quero escolher" }] },
    { id: "f1", type: "fim", result: "qualificado", name: "Ajuda", text: "Já te chamo!", tag: "quente", code: "E2E" },
  ],
  edges: [{ from: "p1", out: "a", to: "f1" }],
};

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 } });
test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
let loja = "";
let lojaB = "";
let lojaC = "";

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

async function semearLoja(slug: string, endereco: string): Promise<string> {
  const existente = ok(await banco.from("organizations").select("id").eq("slug", slug).limit(1));
  const id = existente[0]?.id ?? randomUUID();
  if (!existente[0]) {
    ok(await banco.from("organizations").insert({ id, tenant_id: id, name: "Loja Exemplo Inicio", slug, status: "active" }).select("id"));
  }
  ok(await banco.from("tenant_settings").upsert({ tenant_id: id, site_enabled: true, chat_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(
    await banco
      .from("site_settings")
      .upsert(
        { tenant_id: id, slug: endereco, brand: { nome: "Loja Exemplo", whatsapp: "11900000001", endereco: "Rua de Exemplo, 1", cnpj: "00000000000191" } },
        { onConflict: "tenant_id" },
      )
      .select("tenant_id"),
  );
  return id;
}

async function semearChat(dona: string, publico: string): Promise<void> {
  const chat = ok(await banco.from("chat_flows").select("id, published_version").eq("tenant_id", dona).eq("public_id", publico).limit(1))[0] ?? ok(
    await banco
      .from("chat_flows")
      .insert({ tenant_id: dona, public_id: publico, name: "Chat do início (e2e)", draft: ROTEIRO, settings: { destino: { tipo: "mensagem" } }, allowed_domains: [] })
      .select("id, published_version")
      .single(),
  );
  if (chat.published_version === null) ok(await banco.rpc("chat_publicar", { p_tenant: dona, p_flow: chat.id, p_roteiro: ROTEIRO, p_por: null }));
}

async function publicar(dona: string, caminho: string, model: string, versao: number, conteudo: unknown, hidden: string[] = []): Promise<void> {
  const achada = ok(await banco.from("site_pages").select("id, rev").eq("tenant_id", dona).eq("path", caminho).limit(1));
  const pagina = achada[0] ?? ok(
    await banco.from("site_pages").insert({ tenant_id: dona, path: caminho, name: caminho, model, model_version: versao }).select("id, rev").single(),
  );
  ok(await banco.from("site_pages").update({ draft: conteudo, hidden, rev: pagina.rev + 1 }).eq("tenant_id", dona).eq("id", pagina.id).select("id"));
  ok(await banco.rpc("site_publish", { p_tenant: dona, p_page: pagina.id, p_rev: pagina.rev + 1, p_por: null }));
  ok(await banco.from("site_pages").update({ status: "no_ar" }).eq("tenant_id", dona).eq("id", pagina.id).select("id"));
}

const VIDEO = "https://videos.loja-exemplo.com.br/a.mp4";
const foto = (n: number) => ({ midia: `e2e-inicio-${n}`, alt: `Foto de exemplo ${n}` });
const conteudoDoInicio = () => ({
  ...modeloInicio.exemplo,
  foto_capa: foto(1), mapa_foto: foto(2), fecho_fotos: [{ foto: foto(3) }],
  menu: [
    { texto: "Produtos", destino: "produtos" }, { texto: "Endereço", destino: "loja" }, { texto: "Dúvidas", destino: "duvidas" },
  ],
  chat: CHAT,
  vendidos_produtos: PRODUTOS.map((p) => String(p.sku_id)),
  videos: [{ video: VIDEO, capa: foto(4), titulo: "Os pacotes", legenda: "Do pacote azul, {preco}", produto: ["990001"] }],
  botao_topo: "Conversar",
  mensagens: [{ foto: foto(5), nome: "Cliente" }],
  onde_video: VIDEO,
  selos: [{ texto: "Resposta humana" }],
});

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  loja = await semearLoja(LOJA, ENDERECO);
  lojaB = await semearLoja(`${LOJA}-b`, ENDERECO_B);
  ok(await banco.from("store_products").upsert(PRODUTOS.map((p) => ({ tenant_id: loja, ...p })), { onConflict: "tenant_id,sku_id" }).select("sku_id"));
  await semearChat(loja, CHAT);
  await publicar(loja, "/produto", "produto", modeloProduto.versao, modeloProduto.exemplo);
  await publicar(loja, "/catalogo", "catalogo", modeloCatalogo.versao, modeloCatalogo.exemplo);
  await publicar(loja, "/blog/um", "artigo", modeloArtigo.versao, { ...modeloArtigo.exemplo, titulo: "Artigo do início", data: "05/03/2026", capa: foto(6) });
  await publicar(loja, "/", "inicio", modeloInicio.versao, conteudoDoInicio());
  await publicar(lojaB, "/", "inicio", modeloInicio.versao, { ...conteudoDoInicio(), chat: null, botao: "", botao2: "" }, ["videos", "confere", "onde", "perguntas"]);
  lojaC = await semearLoja(`${LOJA}-c`, ENDERECO_C);
  ok(await banco.from("store_products").upsert(PRODUTOS.map((p) => ({ tenant_id: lojaC, ...p })), { onConflict: "tenant_id,sku_id" }).select("sku_id"));
  await publicar(lojaC, "/catalogo", "catalogo", modeloCatalogo.versao, modeloCatalogo.exemplo);
  await publicar(lojaC, "/loja", "loja", modeloLoja.versao, {
    ...modeloLoja.exemplo,
    destaque_menu: "Mais levados", destaque_produtos: ["990001"],
    prateleiras: [{ titulo: "Linha de inverno", bolha_nome: "Frio", produtos: ["990002"] }],
    rodape_catalogo: "Ver o catálogo",
  });
  await publicar(lojaC, "/produto", "produto", modeloProduto.versao, modeloProduto.exemplo);
  await publicar(lojaC, "/", "inicio", modeloInicio.versao, { ...conteudoDoInicio(), botao_comprar_abre: "produto" });
  await semearChat(lojaC, CHAT_C);
  await publicar(lojaC, "/no-botao", "inicio", modeloInicio.versao, { ...conteudoDoInicio(), chat: CHAT_C, chat_abre: "botao" });
});

let erros: string[] = [];
let pedidos: string[] = [];
test.beforeEach(async ({ page }) => {
  test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");
  erros = [];
  pedidos = [];
  page.on("pageerror", (e) => erros.push(e.message));
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  page.on("request", (r) => pedidos.push(r.url()));
  await page.route(/\/(_next\/image|api\/p\/media)|images\.yampi\.me/, (r) => r.fulfill({ contentType: "image/png", body: FOTO }));
  await page.route("https://videos.loja-exemplo.com.br/**", (r) => r.fulfill({ contentType: "video/mp4", body: Buffer.alloc(32) }));
});

const semSobra = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const partes = (page: Page) => page.locator("[data-parte]").evaluateAll((l) => l.map((e) => e.getAttribute("data-parte")));
const fundos = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("main > section, main > header, footer")].map((e) => /fundo-(\w+)/.exec(e.className)?.[1]));

for (const largura of [360, 390, 768, 1280]) {
  test(`na raiz, com tudo, em ${largura} px: sem corte, sem vídeo carregado e com o chat no bloco`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: 800 });
    expect((await page.goto(PAGINA))?.status()).toBe(200);
    expect(await partes(page)).toEqual(
      expect.arrayContaining(["topo", "chamada", "categorias", "vendidos", "videos", "prova", "confere", "atendimento", "onde", "perguntas", "blog", "fecho", "rodape"]),
    );
    expect(await semSobra(page)).toBeLessThanOrEqual(0);
    await expect(page.locator("video")).toHaveCount(0);
    expect(pedidos.filter((u) => u.includes(".mp4"))).toEqual([]);
    const quadro = page.locator("[data-girumo-chat-inline] iframe[data-girumo-chat-quadro]");
    await expect(quadro).toHaveCSS("visibility", "visible");
    await expect(page.locator(".at-atende .reserva")).toBeHidden();
    expect(erros).toEqual([]);
  });
}

const QUADRO = "iframe[data-girumo-chat-quadro]";

test("em 320 px o botão de compra não corta a palavra no meio", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(PAGINA);
  const pedacos = await page.locator(".vend-btn").evaluateAll(async (botoes) => {
    await document.fonts.ready;
    return botoes.map((b) => {
      const trecho = document.createRange();
      trecho.selectNode(b.firstChild!);
      return `${b.firstChild!.textContent!.trim()}: ${trecho.getClientRects().length}`;
    });
  });
  expect(pedacos).toEqual(PRODUTOS.map(() => "Comprar: 1"));
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
});

test("chat no botão, no celular: o balão espera a barra e fica acima dela; o toque abre a conversa por cima da página", async ({ page }) => {
  expect((await page.goto(NO_BOTAO))?.status()).toBe(200);
  const quadro = page.locator(`body > ${QUADRO}`), barra = page.locator(".barra"), botao = page.locator(".at-atende .btn-wa");
  await expect(quadro).toHaveCSS("visibility", "visible");
  await expect(page.locator("[data-girumo-chat-inline]")).toHaveCount(0);
  // No alto, a barra está fora da tela e o balão também: ali a página já tem o botão.
  await expect(barra).toHaveClass(/off/);
  expect((await quadro.boundingBox())!.y).toBeGreaterThanOrEqual(800);

  await botao.scrollIntoViewIfNeeded();
  await expect(barra).not.toHaveClass(/off/);
  await expect.poll(async () => {
    const [q, b] = [await quadro.boundingBox(), await barra.boundingBox()];
    return Math.abs(q!.y + q!.height - b!.y);
  }).toBeLessThanOrEqual(1);

  const rolagem = await page.evaluate(() => scrollY);
  await botao.click();
  await expect(page.frameLocator(QUADRO).getByRole("button", { name: "Quero escolher" })).toBeVisible();
  // A conversa aberta fica na borda da tela: a regra do balão não vale para ela, nem no alto da página.
  const pe = async () => { const q = await quadro.boundingBox(); return q!.y + q!.height; };
  await expect.poll(pe).toBe(800);
  await page.waitForTimeout(4200);
  await expect(page).toHaveURL(new RegExp(`${NO_BOTAO}$`));
  expect(await page.evaluate(() => scrollY)).toBe(rolagem);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(barra).toHaveClass(/off/);
  expect(await pe()).toBe(800);
  expect(erros).toEqual([]);
});

test("chat no botão, com o celular deitado e no tablet: o balão também fica acima da barra", async ({ page }) => {
  for (const tela of [{ width: 844, height: 390 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(tela);
    expect((await page.goto(NO_BOTAO))?.status()).toBe(200);
    const quadro = page.locator(`body > ${QUADRO}`), barra = page.locator(".barra");
    await expect(quadro).toHaveCSS("visibility", "visible");
    await page.evaluate(() => scrollTo(0, 1200));
    await expect(barra).not.toHaveClass(/off/);
    await expect.poll(async () => {
      const [q, b] = [await quadro.boundingBox(), await barra.boundingBox()];
      return Math.abs(q!.y + q!.height - b!.y);
    }, { message: `${tela.width} px` }).toBeLessThanOrEqual(1);
  }
});

test("iPhone com recorte na tela: em pé a barra encosta no pé, com o botão acima do risco do sistema; deitado, nenhum texto fica embaixo do recorte", async ({ page }) => {
  const tela = await page.context().newCDPSession(page);
  const recorte = (insets: { bottom: number; left?: number; right?: number }) => tela.send("Emulation.setSafeAreaInsetsOverride", { insets });
  expect((await page.goto(PAGINA))?.status()).toBe(200);
  await recorte({ bottom: 34 });
  const barra = page.locator(".barra");
  await page.evaluate(() => scrollTo(0, 1200));
  await expect(barra).not.toHaveClass(/off/);
  const pe = async (o: Locator) => { const c = (await o.boundingBox())!; return Math.round(800 - c.y - c.height); };
  await expect.poll(() => pe(barra)).toBe(0);
  expect(await pe(barra.locator("a").last())).toBeGreaterThanOrEqual(34);

  await page.setViewportSize({ width: 844, height: 390 });
  await recorte({ bottom: 21, left: 47, right: 47 });
  const embaixo = await page.evaluate(() => {
    const achados: string[] = [];
    const textos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (textos.nextNode()) {
      const no = textos.currentNode, trecho = document.createRange();
      trecho.selectNodeContents(no);
      const c = trecho.getBoundingClientRect();
      // Faixa que passa de lado, texto só para leitor de tela e menu fechado ficam fora da conta.
      const passa = no.parentElement!.closest("script,style,.avisos,.esteira,.sr,.gs-sr,[inert]");
      if (!no.textContent!.trim() || passa || !no.parentElement!.checkVisibility() || c.width < 2) continue;
      if (c.left < 47 || c.right > 844 - 47) achados.push(`${Math.round(c.left)} a ${Math.round(c.right)}: ${no.textContent!.trim().slice(0, 40)}`);
    }
    return achados;
  });
  expect(embaixo).toEqual([]);
  const sacola = (await page.locator("header .saco").boundingBox())!;
  expect(sacola.x + sacola.width).toBeLessThanOrEqual(844 - 47);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("chat no botão, com o chat fora: em 4 segundos o botão abre o WhatsApp", async ({ page }) => {
  await page.route(`**/chat/${CHAT_C}`, () => {}); // nunca responde
  await page.route("https://wa.me/**", (r) => r.fulfill({ contentType: "text/html", body: "WhatsApp" }));
  await page.goto(NO_BOTAO, { waitUntil: "domcontentloaded" }); // o "load" esperaria o quadro que não responde
  await expect(page.locator(QUADRO)).toHaveCount(1);
  await page.locator(".at-atende .btn-wa").click();
  await expect(page).toHaveURL(/^https:\/\/wa\.me\/5511900000001/, { timeout: 6_000 });
});

test("o desenho dos ícones não ocupa lugar nem engole toque no alto da página", async ({ page }) => {
  for (const caminho of [PAGINA, `/s/${ENDERECO_C}/loja`, `${PAGINA}/produto/p-990001`]) {
    expect((await page.goto(caminho))?.status(), caminho).toBe(200);
    const achado = await page.evaluate(() => {
      const caixa = document.querySelector("svg.defs")!.getBoundingClientRect();
      // Sem nada posicionado por cima (o cabeçalho e a capa cobrem hoje), o que sobrar do desenho recebe o toque. São
      // os 300×150 px de um `<svg>` sem tamanho.
      for (const e of document.body.querySelectorAll<HTMLElement>(":not(.defs)")) e.style.setProperty("position", "static", "important");
      let noDesenho = 0;
      for (let x = 5; x < 300; x += 10) for (let y = 5; y < 150; y += 5) if (document.elementFromPoint(x, y)?.closest("svg.defs")) noDesenho++;
      return { largura: caixa.width, altura: caixa.height, noDesenho };
    });
    expect(achado, caminho).toEqual({ largura: 0, altura: 0, noDesenho: 0 });
  }
});

test("botão de compra em 'abrir o produto': leva à página dele, sem abrir a sacola", async ({ page }) => {
  await page.goto(`/s/${ENDERECO_C}`);
  const botao = page.locator(".vend", { hasText: "Pacote Azul" }).getByRole("link", { name: "Comprar" });
  expect((await botao.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await botao.click();
  await expect(page).toHaveURL(new RegExp(`/s/${ENDERECO_C}/produto/p-990001$`));
  await expect(page.getByRole("dialog", { name: "Sua sacola" })).toBeHidden();
  expect(erros).toEqual([]);
});

test("o toque carrega o vídeo dentro da moldura; a sacola abre pela rota real; categorias, blog e dados da busca", async ({ page }) => {
  await page.goto(PAGINA);
  await page.getByRole("button", { name: /Os pacotes/ }).click();
  await expect(page.locator(".videos video")).toHaveAttribute("src", VIDEO);
  await expect(page.locator(".videos figcaption")).toContainText("R$ 300");
  await expect(page.locator(".cats a b")).toHaveText(["Primeira linha", "Segunda linha"]);
  await expect(page.locator(".cats a").first()).toHaveAttribute("href", `/s/${ENDERECO}/catalogo/primeira-linha`);
  await expect(page.locator(".post-card h3")).toHaveText("Artigo do início");
  await page.locator(".vend", { hasText: "Pacote Azul" }).getByRole("button", { name: "Comprar" }).click();
  const gaveta = page.getByRole("dialog", { name: "Sua sacola" });
  await expect(gaveta).toBeVisible();
  await expect(gaveta).toContainText("Pacote Azul");
  const dados = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(dados.map((d) => (JSON.parse(d) as { "@type": string })["@type"])).toEqual(["Store", "WebSite", "FAQPage"]);
});

test("partes escondidas: sem buraco, sem fundo repetido e o menu acompanha", async ({ page }) => {
  expect((await page.goto(`/s/${ENDERECO_B}`))?.status()).toBe(200);
  const fora = await partes(page);
  for (const id of ["videos", "confere", "onde", "perguntas", "vendidos", "blog"]) expect(fora).not.toContain(id);
  const lista = await fundos(page);
  expect(lista.every((f, i) => i === 0 || f !== lista[i - 1])).toBe(true);
  await expect(page.locator(".cab-links a")).toHaveCount(0);
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
  expect(erros).toEqual([]);
});

test("menu no celular: os itens levam à parte certa", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(PAGINA);
  await page.locator(".cab-menu summary").click();
  await page.locator(".cab-gaveta").getByRole("link", { name: "Endereço" }).click();
  await expect(page.locator("#loja")).toBeInViewport();
});

test("teclado e toque: o foco do vídeo aparece por dentro e os links miúdos têm 44 px de alvo", async ({ page }) => {
  await page.goto(PAGINA);
  const play = page.locator(".videos .play");
  await play.scrollIntoViewIfNeeded();
  await page.keyboard.press("Tab");
  await play.focus();
  await expect(play).toHaveCSS("outline-offset", "-6px");
  for (const seletor of [".videos figcaption a", ".vend h4 a"]) {
    const link = page.locator(seletor).first();
    await link.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await expect(page.locator(".rv:has(h4 a), figure.rv").first()).toBeAttached();
    await page.waitForTimeout(1200);
    const pegou = await link.evaluate((e) => {
      const r = e.getClientRects()[0]!;
      const meio = r.top + r.height / 2;
      return [-21, 21].map((d) => document.elementFromPoint(r.left + 4, meio + d)?.closest("a") === e);
    });
    expect(pegou, seletor).toEqual([true, true]);
  }
});

test("chamada sem botão: a barra do celular ainda aparece ao rolar", async ({ page }) => {
  await page.goto(`/s/${ENDERECO_B}`);
  await expect(page.locator(".h-hero .ctas")).toHaveCount(0);
  await page.mouse.wheel(0, 4000);
  await expect(page.locator(".barra")).not.toHaveClass(/\boff\b/);
});

test("com a Loja no ar, o Início lista as prateleiras dela e cada link para na altura certa", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/s/${ENDERECO_C}`);
  await expect(page.locator(".cats a b")).toHaveText(["Mais levados", "Frio"]);
  await expect(page.locator(".cats a small")).toHaveText(["1 produto", "1 produto"]);
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
  const frio = page.locator(".cats a", { hasText: "Frio" });
  await expect(frio).toHaveAttribute("href", `/s/${ENDERECO_C}/loja#p-1`);
  await frio.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/s/${ENDERECO_C}/loja#p-1$`));
  await expect(page.locator("#p-1")).toBeInViewport();
  const catalogo = page.locator("footer").getByRole("link", { name: "Ver o catálogo" });
  await expect(catalogo).toHaveAttribute("href", `/s/${ENDERECO_C}/catalogo`);
  // O alvo de 44px fica fora da linha: 12px acima do texto ainda é o link.
  const acima = await catalogo.evaluate((link) => {
    link.scrollIntoView({ block: "center" });
    const r = link.getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top - 12) === link;
  });
  expect(acima).toBe(true);
  expect(erros).toEqual([]);
});
