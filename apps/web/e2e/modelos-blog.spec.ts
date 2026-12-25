import { randomInt } from "node:crypto";

import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { idDoCampo } from "../src/lib/modelos/editor";
import { ehBancoDeTeste } from "./banco-de-teste";
import { ESTADO_LOGADO, exigeCredenciais, semErroDeRuntime, TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * Blog e artigo de ponta a ponta: a lojista cria as duas páginas no painel, cola um texto pronto (com HTML hostil no
 * meio), envia fotos, põe produtos, publica; a visita abre o artigo e a lista; o segundo artigo de mesmo título ganha
 * outro endereço; pausar tira da lista; mudar o endereço redireciona. Banco, rotas e Storage de verdade, na loja do
 * usuário de teste. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const SORTE = randomInt(1_000_000);
const TITULO = `Guia de estoque exemplo ${SORTE}`;
const SLUG = `guia-de-estoque-exemplo-${SORTE}`;
const SKUS = [970001, 970002];
const HOSTIL = "hostil.example.invalid";

/** O que se cola: estrutura de verdade, e junto o que nunca pode rodar, pedir nada ou ficar gravado. */
const COLADO = `<meta charset="utf-8">
<h2>Como contar o estoque</h2>
<p>Separe um dia do mês e <b>conte peça por peça</b>. Veja o <a href="https://loja-exemplo.com.br/estoque">modelo de planilha</a>.</p>
<ul><li>Anote o tamanho</li><li>Anote a cor</li></ul>
<table><tr><th>Tamanho</th><th>Quantidade</th></tr><tr><td>P</td><td>4</td></tr></table>
<h3>Cuidados na contagem</h3>
<p onclick="window.__rodou=5">Peça parada há meses pede outra conversa.<img src="x-hostil" onerror="window.__rodou=1"></p>
<script>window.__rodou=2</script>
<iframe src="https://${HOSTIL}/quadro" onload="window.__rodou=3"></iframe>
<p><a href="javascript:window.__rodou=4">clique aqui</a></p>
<p>https://loja-exemplo.com.br/${"endereco-bem-comprido-sem-espaco-".repeat(6)}</p>
<img src="https://${HOSTIL}/foto.png">`;

test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
let loja = "";
let endereco = "";
let liberadaAntes: boolean | null = null;
let ajustesAntes: Record<string, unknown> | null = null;
let primeiro = "";

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

async function limpar() {
  ok(await banco.from("site_pages").delete().eq("tenant_id", loja).in("model", ["blog", "artigo"]).select("id"));
  ok(await banco.from("site_redirects").delete().eq("tenant_id", loja).like("from_path", "/blog%").select("from_path"));
  ok(await banco.from("journey_pages").delete().eq("tenant_id", loja).like("path", "%/blog%").select("path"));
  ok(await banco.from("store_products").delete().eq("tenant_id", loja).in("sku_id", SKUS).select("sku_id"));
}

test.beforeAll(async ({ playwright }, info) => {
  if (!TEM_BANCO || !TEM_CREDENCIAIS) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });

  const api = await playwright.request.newContext({ baseURL: info.project.use.baseURL, storageState: ESTADO_LOGADO });
  const eu = (await (await api.get("/api/auth/me")).json()) as { tenantId?: string };
  expect(eu.tenantId, "loja do usuário de teste").toBeTruthy();
  loja = eu.tenantId!;

  const ligado = ok(await banco.from("tenant_settings").select("site_enabled").eq("tenant_id", loja).limit(1));
  liberadaAntes = ligado[0] ? Boolean(ligado[0].site_enabled) : null;
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ajustesAntes = ok(await banco.from("site_settings").select("*").eq("tenant_id", loja).limit(1))[0] ?? null;
  // Pela rota, que derruba o cache do app: gravado aqui, a página no ar leria por 5 min o endereço de outra rodada e daria 404.
  const { atualizadoEm } = (await (await api.get("/api/site/loja")).json()) as { atualizadoEm: string | null };
  const cores = { principal: "", destaque: "", fundo: "", texto: "" };
  const form = { nome: "Loja Exemplo", logo: null, cores, cnpj: "", endereco: "", whatsapp: "11900000001", instagram: "", politicas: [], pixel: "", ga4: "" };
  const dados = await api.put("/api/site/loja", { data: { atualizadoEm, form } });
  expect(dados.status(), await dados.text()).toBe(200);
  await api.dispose();
  endereco = ok(await banco.from("site_settings").select("slug").eq("tenant_id", loja).single()).slug;
  await limpar();
  ok(
    await banco
      .from("store_products")
      .insert([
        { tenant_id: loja, sku_id: SKUS[0], product_id: 97001, name: "Conjunto Exemplo", slug: "conjunto-exemplo-blog", price: 100, stock: 3, active: true },
        { tenant_id: loja, sku_id: SKUS[1], product_id: 97002, name: "Vestido Exemplo", slug: "vestido-exemplo-blog", price: 50, stock: 0, active: true },
      ])
      .select("sku_id"),
  );
});

test.afterAll(async () => {
  if (!loja) return;
  await limpar();
  if (ajustesAntes) ok(await banco.from("site_settings").upsert(ajustesAntes, { onConflict: "tenant_id" }).select("tenant_id"));
  else ok(await banco.from("site_settings").delete().eq("tenant_id", loja).select("tenant_id"));
  if (liberadaAntes !== true) {
    ok(await banco.from("tenant_settings").update({ site_enabled: liberadaAntes ?? false }).eq("tenant_id", loja).select("tenant_id"));
  }
});

test.beforeEach(() => {
  exigeCredenciais();
  test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");
});

const campo = (page: Page, id: string) => page.locator(`[id="${idDoCampo(id)}"]`);
const noAr = (page: Page) => page.getByRole("dialog", { name: "Sua página está no ar" });
const salvo = (page: Page) => expect(page.getByText("Rascunho salvo", { exact: true })).toBeVisible({ timeout: 30_000 });

async function abrirParte(page: Page, nome: string) {
  await page.getByRole("navigation", { name: "Partes da página" }).getByRole("button", { name: new RegExp(`^${nome}`) }).click();
}

async function criar(page: Page, modelo: string): Promise<string> {
  await page.goto("/painel/pages");
  await page.getByRole("button", { name: `Usar este modelo: ${modelo}`, exact: true }).click({ timeout: 30_000 });
  await page.waitForURL(/\/painel\/pages\/site\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByRole("navigation", { name: "Partes da página" })).toBeVisible({ timeout: 30_000 });
  return new URL(page.url()).pathname.split("/").pop()!;
}

/** Publica e fecha a folha; devolve o caminho público. */
async function publicar(page: Page): Promise<string> {
  await salvo(page);
  await page.locator("#modelo-publicar").click();
  await expect(noAr(page).or(page.getByRole("dialog", { name: "Falta para publicar" }))).toBeVisible({ timeout: 30_000 });
  const falta = page.getByRole("dialog", { name: "Falta para publicar" });
  if (await falta.isVisible()) throw new Error(`Faltou: ${await falta.innerText()}`);
  const url = await noAr(page).getByRole("link", { name: "Abrir" }).getAttribute("href");
  await noAr(page).getByRole("button", { name: "Fechar" }).click();
  await expect(noAr(page)).toHaveCount(0);
  return new URL(url!).pathname;
}

/** O evento de colar como o navegador o entrega. Devolve se a tela segurou a colagem padrão. */
async function colar(alvo: Locator, html: string, texto = ""): Promise<boolean> {
  return alvo.evaluate((el, dados) => {
    const area = new DataTransfer();
    if (dados.html) area.setData("text/html", dados.html);
    area.setData("text/plain", dados.texto);
    const evento = new ClipboardEvent("paste", { clipboardData: area, bubbles: true, cancelable: true });
    el.dispatchEvent(evento);
    return evento.defaultPrevented;
  }, { html, texto });
}

/** Uma foto de verdade, desenhada no navegador. */
async function png(page: Page, largura: number, altura: number): Promise<Buffer> {
  const url = await page.evaluate(([w, h]) => {
    const tela = document.createElement("canvas");
    tela.width = w;
    tela.height = h;
    const c = tela.getContext("2d")!;
    c.fillStyle = "#1b6b5a";
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#f2c14e";
    c.fillRect(w / 4, h / 4, w / 2, h / 2);
    return tela.toDataURL("image/png");
  }, [largura, altura]);
  return Buffer.from(url.split(",")[1], "base64");
}

async function enviarFoto(page: Page, grupo: Locator, largura: number, altura: number, descricao: string) {
  await grupo.locator('input[type="file"]').setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: await png(page, largura, altura) });
  await grupo.getByLabel("Descrição da foto").fill(descricao, { timeout: 30_000 });
}

const blocos = (page: Page) => campo(page, "corpo").locator("ol > li");
const adicionar = (page: Page, nome: string) =>
  page.getByRole("group", { name: "Adicionar bloco no fim do texto" }).getByRole("button", { name: `Adicionar ${nome}` }).click();

async function visitante(browser: Browser) {
  const contexto = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  return { contexto, tela: await contexto.newPage() };
}

test("o blog vai ao ar pelo painel", async ({ page }) => {
  test.setTimeout(120_000);
  await criar(page, "Blog");
  // Sem as fotos de exemplo.
  await abrirParte(page, "Quem escreve");
  await page.getByRole("group", { name: "Foto (opcional)" }).getByRole("button", { name: "Remover" }).click();
  await abrirParte(page, "Fecho com contato");
  await page.getByRole("button", { name: "Esconder esta parte" }).click();
  expect(await publicar(page)).toBe(`/s/${endereco}/blog`);
  await semErroDeRuntime(page);
});

test("artigo: texto colado, HTML hostil, fotos, produtos e publicação", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const pedidosHostis: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(HOSTIL) || r.url().includes("x-hostil")) pedidosHostis.push(r.url());
  });
  const rodou = () => page.evaluate(() => (window as unknown as { __rodou?: number }).__rodou ?? null);

  primeiro = await criar(page, "Artigo do blog");
  await abrirParte(page, "Título e capa");
  await campo(page, "titulo").fill(TITULO);
  await enviarFoto(page, campo(page, "capa"), 1200, 900, "Prateleira com peças dobradas");

  await abrirParte(page, "Texto");
  await page.getByRole("button", { name: "Apagar todos os blocos" }).click();
  await expect(blocos(page)).toHaveCount(0);
  const areaDeColar = page.getByLabel("Colar um texto pronto");
  expect(await colar(areaDeColar, COLADO)).toBe(true);
  await expect(page.getByText(/2 fotos ficaram de fora: envie pelo bloco Foto\./)).toBeVisible();
  await expect(areaDeColar).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "Bloco 1: subtítulo", exact: true })).toHaveValue("Como contar o estoque");
  await expect(page.getByRole("textbox", { name: "Bloco 2: parágrafo", exact: true })).toHaveValue(
    "Separe um dia do mês e **conte peça por peça**. Veja o [modelo de planilha](https://loja-exemplo.com.br/estoque).",
  );

  await test.step("colar HTML dentro de um bloco vazio troca o bloco; texto corrido cola normal", async () => {
    await adicionar(page, "parágrafo");
    const total = await blocos(page).count();
    const vazio = page.getByRole("textbox", { name: `Bloco ${total}: parágrafo`, exact: true });
    expect(await colar(vazio, "<p>só texto</p>", "só texto")).toBe(false);
    expect(await colar(vazio, "<ul><li>um</li><li>dois</li></ul>")).toBe(true);
    await expect(blocos(page)).toHaveCount(total);
    await expect(blocos(page).last().getByRole("textbox", { name: "Itens da lista (um por linha)" })).toHaveValue("um\ndois");
  });

  await test.step("texto sem formato com parágrafos vira blocos, sem cortar", async () => {
    await adicionar(page, "parágrafo");
    const total = await blocos(page).count();
    const vazio = page.getByRole("textbox", { name: `Bloco ${total}: parágrafo`, exact: true });
    expect(await colar(vazio, "", "primeiro trecho\n\nsegundo trecho")).toBe(true);
    await expect(blocos(page)).toHaveCount(total + 1);
    await expect(page.getByText(/O texto colado virou blocos para não perder nada\./)).toBeVisible();
  });

  await test.step("lista acima do teto é recusada com aviso, sem cortar", async () => {
    await adicionar(page, "lista");
    const itens = blocos(page).last().getByRole("textbox", { name: "Itens da lista (um por linha)" });
    await itens.fill("um\ndois");
    await itens.fill(Array.from({ length: 51 }, (_, i) => `item ${i}`).join("\n"));
    await expect(blocos(page).last().getByRole("alert")).toContainText("vai até 50 linhas");
    await expect(itens).toHaveValue("um\ndois");
  });

  await test.step("negrito e link pelos botões; endereço perigoso é recusado", async () => {
    await adicionar(page, "parágrafo");
    const texto = page.getByRole("textbox", { name: `Bloco ${await blocos(page).count()}: parágrafo`, exact: true });
    await texto.fill("peça parada");
    const ultimo = blocos(page).last();
    await texto.selectText();
    await ultimo.getByRole("button", { name: "Negrito" }).press("Enter");
    await expect(texto).toHaveValue("**peça parada**");
    await ultimo.getByRole("button", { name: "Link" }).click();
    await ultimo.getByLabel("Endereço do link").fill("javascript:alert(1)");
    await ultimo.getByRole("button", { name: "Pôr o link" }).click();
    await expect(ultimo.getByRole("alert")).toContainText("Esse link não é aceito.");
    await ultimo.getByLabel("Endereço do link").fill("https://loja-exemplo.com.br/ajuda");
    await ultimo.getByLabel("Endereço do link").press("Enter");
    await expect(texto).toHaveValue(/\]\(https:\/\/loja-exemplo\.com\.br\/ajuda\)/);
  });

  await test.step("um bloco de foto, dois produtos e a chamada", async () => {
    await adicionar(page, "foto");
    const foto = blocos(page).last();
    await enviarFoto(page, foto.getByRole("group", { name: "Foto" }), 1200, 800, "Contagem na bancada");
    await foto.getByLabel("Legenda (opcional)").fill("A bancada da contagem");
    for (const nome of ["Conjunto Exemplo", "Vestido Exemplo"]) {
      await adicionar(page, "produto");
      await blocos(page).last().getByRole("checkbox", { name: new RegExp(nome) }).click();
      await expect(blocos(page).last().getByRole("button", { name: "Trocar produto" })).toBeFocused();
    }
    await adicionar(page, "chamada");
  });

  await test.step("um erro do servidor num bloco leva até ele", async () => {
    await salvo(page);
    await page.route(`**/api/site/paginas/${primeiro}`, (rota) =>
      rota.request().method() === "PATCH"
        ? rota.fulfill({ status: 400, json: { error: "Essa foto não é desta loja. Envie de novo.", campo: "corpo.1.foto" } })
        : rota.continue());
    await abrirParte(page, "Título e capa");
    await campo(page, "categoria").fill("Estoque");
    await page.getByRole("button", { name: "Ver onde" }).click({ timeout: 30_000 });
    await expect(campo(page, "corpo.1")).toBeFocused();
    await expect(campo(page, "corpo.1")).toContainText("Essa foto não é desta loja.");
    await page.unroute(`**/api/site/paginas/${primeiro}`);
    await page.getByRole("button", { name: "Tentar de novo" }).click();
    await salvo(page);
  });

  await salvo(page);
  expect(await rodou()).toBeNull();
  expect(pedidosHostis).toEqual([]);
  const { draft } = ok(await banco.from("site_pages").select("draft").eq("tenant_id", loja).eq("id", primeiro).single());
  const gravado = JSON.stringify(draft);
  for (const ruim of ["javascript:", "<script", "onerror", "onclick", "__rodou", "iframe", HOSTIL, "x-hostil"]) {
    expect(gravado.toLowerCase(), ruim).not.toContain(ruim.toLowerCase());
  }
  expect(gravado).toContain("clique aqui");

  const caminho = await publicar(page);
  expect(caminho).toBe(`/s/${endereco}/blog/${SLUG}`);
  await semErroDeRuntime(page);

  await test.step("quem visita lê o artigo", async () => {
    const { contexto, tela } = await visitante(browser);
    expect((await tela.goto(caminho))?.status()).toBe(200);
    await expect(tela.getByRole("heading", { level: 1 })).toHaveText(TITULO);
    await expect(tela.locator("h1")).toHaveCount(1);
    const indice = await tela.locator("nav.indice a").evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    expect(indice).toContain("#como-contar-o-estoque");
    for (const href of indice) await expect(tela.locator(`[id="${href.slice(1)}"]`)).toHaveCount(1);
    const jsonld = await tela.locator('script[type="application/ld+json"]').allTextContents();
    expect(jsonld.join("\n")).toContain('"BlogPosting"');
    await expect(tela.getByRole("table")).toContainText("Quantidade");
    await expect(tela.locator("article.kit-site").filter({ hasText: "Conjunto Exemplo" })).toContainText("R$");
    await expect(tela.locator("article.kit-site").filter({ hasText: "Vestido Exemplo" })).toContainText("Acabou");
    await expect(tela.getByText("A bancada da contagem")).toBeVisible();
    await expect(tela.locator("article iframe, article [onclick], article [onerror], a[href^='javascript:']")).toHaveCount(0);
    expect(await tela.evaluate(() => (window as unknown as { __rodou?: number }).__rodou ?? null)).toBeNull();
    for (const img of await tela.locator("article img").all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    }
    await tela.goto(`/s/${endereco}/blog`);
    await expect(tela.getByRole("heading", { name: TITULO })).toBeVisible();
    // No celular estreito, endereço colado no texto não alarga a tela.
    await tela.setViewportSize({ width: 360, height: 800 });
    for (const onde of [`/s/${endereco}/blog`, caminho]) {
      await tela.goto(onde);
      expect(await tela.evaluate(() => document.documentElement.scrollWidth), onde).toBe(360);
    }
    await contexto.close();
  });
});

test("segundo artigo de mesmo título, texto grande, pausar e mudar o endereço", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await criar(page, "Artigo do blog");
  await abrirParte(page, "Título e capa");
  await campo(page, "titulo").fill(TITULO);
  await enviarFoto(page, campo(page, "capa"), 1200, 900, "Outra prateleira");
  await abrirParte(page, "Texto");
  await page.getByRole("button", { name: "Apagar todos os blocos" }).click();

  // Cem mil letras coladas de uma vez: cabem no corpo do salvar.
  const grande = Array.from({ length: 250 }, (_, i) => `Parágrafo ${i + 1}: ${"coleção de verão com peças leves. ".repeat(12)}`).join("\n");
  expect(grande.length).toBeGreaterThan(100_000);
  const salvou = page.waitForResponse((r) => r.request().method() === "PATCH" && (r.request().postData()?.length ?? 0) > 100_000);
  await colar(page.getByLabel("Colar um texto pronto"), "", grande);
  expect((await salvou).status()).toBe(200);
  await expect(blocos(page)).toHaveCount(250);
  const inicio = Date.now();
  await page.getByRole("textbox", { name: "Bloco 125: parágrafo", exact: true }).press("End");
  await page.keyboard.type(" digitando com o texto grande", { delay: 0 });
  const porLetra = (Date.now() - inicio) / 30;
  console.log(`digitar com 250 blocos: ${porLetra.toFixed(0)} ms por letra`);
  expect(porLetra).toBeLessThan(250);

  const caminho = await publicar(page);
  expect(caminho).toBe(`/s/${endereco}/blog/${SLUG}-2`);

  const { contexto, tela } = await visitante(browser);
  const artigos = () => tela.locator(`section[data-parte="artigos"] a[href*="${SLUG}"]`);
  const enderecos = () => artigos().evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")!))]);
  await tela.goto(`/s/${endereco}/blog`);
  expect(await enderecos()).toEqual([`/s/${endereco}/blog/${SLUG}-2`, `/s/${endereco}/blog/${SLUG}`]);

  await test.step("pausado sai da lista e do continue lendo", async () => {
    await page.getByRole("button", { name: "Pausar", exact: true }).click();
    await page.getByRole("dialog", { name: "Pausar a página?" }).getByRole("button", { name: "Pausar", exact: true }).click();
    await expect(page.getByText("Pausada", { exact: true })).toBeVisible();
    await tela.goto(`/s/${endereco}/blog`);
    expect(await enderecos()).toEqual([`/s/${endereco}/blog/${SLUG}`]);
    await tela.goto(`/s/${endereco}/blog/${SLUG}`);
    await expect(tela.locator(".relacionados")).toHaveCount(0);
  });

  await test.step("mudar o endereço redireciona o antigo com 301", async () => {
    await page.goto(`/painel/pages/site/${primeiro}`);
    const novo = `blog/contagem-exemplo-${SORTE}`;
    await page.locator("#modelo-endereco").fill(novo, { timeout: 30_000 });
    await page.getByRole("button", { name: "Mudar endereço" }).click();
    await expect(page.getByText(/^Endereço mudado/)).toBeVisible({ timeout: 30_000 });
    const antigo = await tela.request.get(`/s/${endereco}/blog/${SLUG}`, { maxRedirects: 0 });
    expect(antigo.status()).toBe(301);
    expect(antigo.headers().location).toContain(`/s/${endereco}/${novo}`);
    expect((await tela.goto(`/s/${endereco}/${novo}`))?.status()).toBe(200);
  });

  await contexto.close();
  await semErroDeRuntime(page);
});

test("artigo: a abertura com negrito e link, e o continue lendo com o mesmo assunto na frente", async ({ page, browser }) => {
  test.setTimeout(240_000);
  ok(await banco.from("site_pages").delete().eq("tenant_id", loja).eq("model", "artigo").select("id"));
  const id = await criar(page, "Artigo do blog");
  await abrirParte(page, "Título e capa");
  await campo(page, "titulo").fill(`Aberto ${SORTE}`);
  await campo(page, "categoria").fill("Vitrine");
  await enviarFoto(page, campo(page, "capa"), 1200, 900, "Vitrine arrumada");
  const abertura = campo(page, "sub");
  const botoes = page.getByRole("group", { name: "Formatar: Abertura embaixo do título" });
  const marcar = async (trecho: string, botao: string) => {
    await abertura.evaluate((el: HTMLTextAreaElement, t) => {
      el.focus();
      el.setSelectionRange(el.value.indexOf(t), el.value.indexOf(t) + t.length);
    }, trecho);
    await botoes.getByRole("button", { name: botao }).click();
  };
  const porLink = async (trecho: string, destino: string) => {
    await marcar(trecho, "Link");
    await page.getByLabel("Endereço do link").fill(destino);
    await page.getByRole("button", { name: "Pôr o link" }).click();
  };
  await abertura.fill("Antes de arrumar, veja o blog e o guia.");
  await porLink("blog", "javascript:alert(1)");
  await expect(page.getByRole("alert").filter({ hasText: "Esse link não é aceito." })).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();
  // No próprio toque, sem esperar o quadro seguinte: a seleção que voltava depois passava por cima da próxima.
  const noToque = await botoes.getByRole("button", { name: "Negrito" }).evaluate((botao: HTMLButtonElement, id) => {
    const area = document.getElementById(id) as HTMLTextAreaElement;
    area.setSelectionRange(0, "Antes de arrumar".length);
    botao.click();
    return [area.value, area.value.slice(area.selectionStart, area.selectionEnd)];
  }, idDoCampo("sub"));
  expect(noToque).toEqual(["**Antes de arrumar**, veja o blog e o guia.", "Antes de arrumar"]);
  await porLink("blog", "/blog");
  await porLink("guia", "https://loja-exemplo.com.br/guia");
  await expect(abertura).toHaveValue("**Antes de arrumar**, veja o [blog](/blog) e o [guia](https://loja-exemplo.com.br/guia).");

  await abrirParte(page, "Texto");
  await page.getByRole("button", { name: "Apagar todos os blocos" }).click();
  await adicionar(page, "parágrafo");
  await page.getByRole("textbox", { name: "Bloco 1: parágrafo", exact: true }).fill("Texto de exemplo.");
  const caminho = await publicar(page);

  // Os outros cinco são cópias do publicado: dois do mesmo assunto, mais velhos, e três de outro, mais novos.
  const base = ok(await banco.from("site_pages").select("*").eq("tenant_id", loja).eq("id", id).single()) as Record<string, unknown>;
  const publicado = base.published as { conteudo: Record<string, unknown> };
  const outros = [
    ["irmao-a", "vitrine ", "02/01/2026"], ["irmao-b", "VITRINE", "01/01/2026"],
    ["outro-a", "Estoque", "05/01/2026"], ["outro-b", "Estoque", "04/01/2026"], ["outro-c", "Estoque", "03/01/2026"],
  ];
  const molde = { ...base };
  delete molde.id;
  ok(
    await banco
      .from("site_pages")
      .insert(outros.map(([nome, categoria, data]) => ({
        ...molde,
        path: `/blog/${nome}-${SORTE}`,
        published: { ...publicado, conteudo: { ...publicado.conteudo, titulo: nome, categoria, data } },
      })))
      .select("id"),
  );

  const { contexto, tela } = await visitante(browser);
  await tela.goto(caminho);
  const relacionados = tela.locator(".relacionados a.post-card");
  expect(await relacionados.evaluateAll((as) => as.map((a) => a.getAttribute("href")!.split("/").pop()))).toEqual(
    [`irmao-a-${SORTE}`, `irmao-b-${SORTE}`, `outro-a-${SORTE}`],
  );
  const lead = tela.locator(".p-hero .sub");
  await expect(lead.locator("strong")).toHaveText("Antes de arrumar");
  await expect(lead.getByRole("link", { name: "guia" })).toHaveAttribute("href", "https://loja-exemplo.com.br/guia");
  await expect(lead.getByRole("link", { name: "guia" })).toHaveAttribute("rel", "noopener");
  expect(await lead.getByRole("link", { name: "blog" }).getAttribute("rel")).toBeNull();

  await page.goto(`/painel/pages/site/${id}`);
  const previa = page.frameLocator('iframe[title="Prévia da página"]').locator(".p-hero .sub");
  const publico = await lead.innerHTML();
  await expect.poll(() => previa.innerHTML(), { timeout: 30_000 }).toBe(publico);

  await lead.getByRole("link", { name: "blog" }).click();
  await expect(tela).toHaveURL(new RegExp(`/s/${endereco}/blog$`));
  await contexto.close();
  await semErroDeRuntime(page);
});
