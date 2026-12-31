import { randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloCatalogo } from "../src/lib/modelos/catalogo";
import { modeloLoja } from "../src/lib/modelos/loja";
import { modeloProduto } from "../src/lib/modelos/produto";
import { ehBancoDeTeste } from "./banco-de-teste";
import { abrir as pedirNoHost, cabecalho } from "./dominio-cenario";
import { ESTADO_LOGADO, exigeCredenciais, TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * A página de produto com banco (Jornada, M11): o endereço `/produto/<slug>`, a variação, a compra, o que acontece sem
 * estoque, sem foto ou sem produto, e a prévia do editor. Fotos, frete e a etiqueta são respondidos pelo teste. Lojas
 * FIXAS próprias. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const PAGAR = "pagar.loja-exemplo.com.br";
const CHAVE_DA_ETIQUETA = "gs_e2eproduto000000";
const NAVEGADOR = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const FOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const NOME_TORTO = `Kit "Aspas" </script><img src=x onerror=alert(1)>`;

/**
 * `a`: Loja e Catálogo no ar. `b`: só o Catálogo. `c`: nenhum dos dois, e sem a Jornada. `d`: páginas prontas desligadas.
 * `e` e `f`: com a Jornada, para contar quem viu (produtos que nenhum outro teste abre: o número fica 60 s guardado).
 * A `f` não escreve a frase da meia hora. `g`: o produto dela tem um endereço mantido, e o site dela tem domínio.
 */
const LOJAS = { a: "e2e-produto-a", b: "e2e-produto-b", c: "e2e-produto-c", d: "e2e-produto-d", e: "e2e-produto-e", f: "e2e-produto-f", g: "e2e-produto-g" } as const;
const pagina = (slug: string, loja: keyof typeof LOJAS = "a") => `/s/${LOJAS[loja]}/produto/${slug}`;

type Extra = { product_id?: number; stock?: number; promo?: number; fotos?: number; showcase?: Record<string, unknown> };
const produto = (sku_id: number, name: string, slug: string, price: number, o: Extra = {}) => ({
  sku_id, product_id: o.product_id ?? sku_id, name, slug, category: "Kits", price, promo_price: o.promo ?? null,
  stock: o.stock ?? 20, active: true, showcase: o.showcase ?? { noKit: ["10 peças"], idades: "2 a 8 anos", resumo: "Peças variadas de exemplo." },
  images: Array.from({ length: o.fotos ?? 2 }, (_v, n) => ({ url: `https://images.yampi.me/e2e/${sku_id}-${n}.jpg`, alt: `Foto ${n + 1} do ${sku_id}` })),
  checkout_host: PAGAR, checkout_token: `TOKEN${sku_id}`,
});

const SOLO = produto(970101, "Kit Solo Exemplo", "kit-solo", 200);
/** A primeira acabou (a página abre na segunda) e só a terceira está em promoção. */
const VESTIDOS = [2, 4, 6, 8, 10, 12].map((t, i) =>
  produto(970201 + i, `Vestido Exemplo Tamanho ${t}`, "vestido", [100, 120, 150, 140, 160, 180][i]!, {
    product_id: 970201, stock: i === 0 ? 0 : 20, ...(i === 2 ? { promo: 99 } : {}),
  }),
);
const ESGOTADO = [
  produto(970301, "Conjunto Esgotado P", "conjunto-esgotado", 90, { product_id: 970301, stock: 0 }),
  produto(970302, "Conjunto Esgotado M", "conjunto-esgotado", 90, { product_id: 970301, stock: 0 }),
];
const SEM_FOTO = produto(970401, "Kit Sem Foto", "kit-sem-foto", 80, { fotos: 0 });
const TORTOS = [
  produto(970501, `${NOME_TORTO} P`, "kit-aspas", 70, { product_id: 970501 }),
  produto(970502, `${NOME_TORTO} M`, "kit-aspas", 75, { product_id: 970501 }),
];
/** Sem as peças: o preço comprido é o da etiqueta. */
const CARO = produto(970601, "Kit Supercalifragilisticoexpialidocioso", "kit-caro", 12345.6);
/** Uma palavra de 12 letras: passa da coluna da etiqueta no celular, mas cabe na tela. */
const INTEIRO = produto(970602, "Kit Aconchegante", "kit-aconchegante", 200);
const DOIS = produto(970941, "Kit Duas Vistas", "kit-duas", 60);
const TRES = [
  produto(970942, "Kit Trio P", "kit-trio", 60, { product_id: 970942 }),
  produto(970943, "Kit Trio M", "kit-trio", 65, { product_id: 970942 }),
];
const NOVE = produto(970951, "Kit Nove Vistas", "kit-nove", 60);
const DEZ = produto(970952, "Kit Dez Vistas", "kit-dez", 60);
const DA_A = [SOLO, ...VESTIDOS, ...ESGOTADO, SEM_FOTO, ...TORTOS, CARO];
const DA_G = [produto(970961, "Kit Mantido", "kit-exemplo", 60), produto(970962, "Kit Comum", "kit-comum", 70)];
const MANTIDO = "/comprar/kit-exemplo";
const SITE_DA_G = "e2e-produto-g.test";
const SO_DA_C = produto(970901, "Produto de Outra Loja", "de-outra-loja", 50);

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 }, userAgent: NAVEGADOR });

let banco: SupabaseClient;

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

const foto = (n: number) => ({ midia: `e2e-produto-${n}`, alt: `Foto de exemplo ${n}` });

/** O exemplo do modelo com as fotos "da loja" e as peças de cada SKU. */
const conteudoDoProduto = (skus: readonly { sku_id: number }[]) => ({
  ...modeloProduto.exemplo,
  loja_capa: foto(1),
  prova_fotos: [{ foto: foto(2), legenda: "Identificado" }],
  extras: skus.filter((s) => s.sku_id !== CARO.sku_id).map((s) => ({ produto: [String(s.sku_id)], pecas: "10", revenda: "R$ 35,00" })),
});

async function publicar(loja: string, path: string, model: string, versao: number, conteudo: unknown): Promise<void> {
  const paginas = ok(await banco.from("site_pages").select("id, rev").eq("tenant_id", loja).eq("path", path).limit(1));
  const linha =
    paginas[0] ??
    ok(await banco.from("site_pages").insert({ tenant_id: loja, path, name: `Página ${path}`, model, model_version: versao }).select("id, rev").single());
  ok(await banco.from("site_pages").update({ draft: conteudo, rev: linha.rev + 1 }).eq("tenant_id", loja).eq("id", linha.id).select("id"));
  ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: linha.id, p_rev: linha.rev + 1, p_por: null }));
}

async function semear(letra: keyof typeof LOJAS, produtos: ReturnType<typeof produto>[], vitrines: readonly ("loja" | "catalogo")[]): Promise<void> {
  const slug = LOJAS[letra];
  const existente = ok(await banco.from("organizations").select("id").eq("slug", slug).limit(1));
  const loja: string = existente[0]?.id ?? randomUUID();
  if (!existente[0]) ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo", slug, status: "active" }).select("id"));
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true, journey_enabled: letra === "a" || letra === "e" || letra === "f" }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(await banco.from("site_settings").upsert({ tenant_id: loja, slug, brand: {
    nome: "Loja Exemplo", whatsapp: "11900000001",
    // A loja "a" não tem conexão com a Yampi: a retirada é tudo o que a rota de verdade responde.
    retirada: letra === "a" ? { nome: "Retirar na loja", prazo: "Pronto em 1 dia útil" } : null,
  } }, { onConflict: "tenant_id" }).select("tenant_id"));
  if (letra === "a" || letra === "e" || letra === "f") {
    const consent = {
      modo: "aviso", versao: 1, texto: "Esta loja de exemplo anota a sua visita. Podemos usar também para anúncios?",
      link: "https://loja-exemplo.com.br/privacidade", sem_visita: true, declarado_em: null, declarado_por: null,
    };
    ok(await banco.from("journey_sites").upsert({ tenant_id: loja, site_key: letra === "a" ? CHAVE_DA_ETIQUETA : `${CHAVE_DA_ETIQUETA.slice(0, -1)}${letra}`, consent }, { onConflict: "tenant_id" }).select("tenant_id"));
  }
  ok(await banco.from("store_products").upsert(produtos.map((p) => ({ tenant_id: loja, ...p })), { onConflict: "tenant_id,sku_id" }).select("sku_id"));
  await publicar(loja, "/produto", "produto", modeloProduto.versao, { ...conteudoDoProduto(produtos), ...(letra === "f" ? { status_agora: "" } : {}) });
  for (const v of vitrines) {
    const modelo = v === "loja" ? modeloLoja : modeloCatalogo;
    const prateleiras = letra === "g" ? { prateleiras: [{ titulo: "Kits", menu: "Kits", produtos: produtos.map((p) => String(p.sku_id)) }] } : {};
    await publicar(loja, `/${v}`, v, modelo.versao, { ...modelo.exemplo, ...prateleiras });
  }
  if (letra === "d") ok(await banco.from("tenant_settings").update({ site_enabled: false }).eq("tenant_id", loja).select("tenant_id"));
}

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  await semear("a", DA_A, ["loja", "catalogo"]);
  await semear("b", [SOLO, INTEIRO], ["catalogo"]);
  await semear("c", [SO_DA_C], []);
  await semear("d", [SOLO], []);
  await semear("e", [DOIS, ...TRES], []);
  await semear("f", [NOVE, DEZ], []);
  await semear("g", DA_G, ["loja"]);
  const { id: g } = ok(await banco.from("organizations").select("id").eq("slug", LOJAS.g).single());
  ok(await banco.from("site_redirects").upsert([
    { tenant_id: g, from_path: MANTIDO, to_path: "/produto/kit-exemplo", keep: true },
    { tenant_id: g, from_path: "/velho", to_path: "/produto/kit-exemplo", keep: false },
  ], { onConflict: "tenant_id,from_path" }).select("from_path"));
  ok(await banco.from("custom_domains").upsert(
    { tenant_id: g, purpose: "site", hostname: SITE_DA_G, alias_hostname: `www.${SITE_DA_G}`, status: "active", verification_token: "e2e-produto" },
    { onConflict: "tenant_id,purpose" },
  ).select("id"));
});

let erros: string[] = [];
/** O que a etiqueta da Jornada mandou. */
/** `r` é o produto do evento (`EventoDoPacote`). */
let eventos: { t: string; r?: string }[] = [];
let fretes: string[] = [];

test.beforeEach(async ({ page }) => {
  test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");
  erros = [];
  eventos = [];
  fretes = [];
  page.on("pageerror", (e) => erros.push(e.message));
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  page.on("dialog", (d) => { erros.push(`alert: ${d.message()}`); void d.dismiss(); });
  await page.route(/\/(_next\/image|api\/p\/media)|images\.yampi\.me/, (r) => r.fulfill({ contentType: "image/png", body: FOTO }));
  await page.route(`https://${PAGAR}/**`, (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Pagamento</title>" }));
  await page.route("**/api/p/site/frete", (r) => {
    fretes.push(r.request().postData() ?? "");
    return r.fulfill({ json: { opcoes: [{ nome: "Correios", preco: 19.9, prazo: "5 dias" }] } });
  });
  // A etiqueta: os arquivos do repo, uma configuração inventada, e os pacotes guardados em vez de enviados.
  await page.exposeBinding("__beacon", (_f, corpo: string) => {
    const lido = JSON.parse(corpo) as { e?: typeof eventos };
    eventos.push(...(lido.e ?? []));
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __beacon(c: string): Promise<void> };
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: (_u: string, c: string) => (void w.__beacon(c), true) });
  });
  await page.route(/\/j\/[tapf]\.js$/, (r) =>
    r.fulfill({ contentType: "application/javascript", body: readFileSync(resolve(__dirname, "../public", `.${new URL(r.request().url()).pathname}`), "utf8") }));
  await page.route("**/api/p/j/c/*", (r) =>
    r.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        ligado: true, loja: "abcd1234", dominios: ["localhost"], checkout: [PAGAR], forms: [],
        aviso: { versao: 1, texto: "Esta loja de exemplo anota a sua visita. Podemos usar também para anúncios?", link: "https://loja-exemplo.com.br/privacidade" },
      },
    }));
  await page.route("**/api/p/j", (r) => {
    eventos.push(...((JSON.parse(r.request().postData() ?? "{}") as { e?: typeof eventos }).e ?? []));
    return r.fulfill({ status: 204 });
  });
});
test.afterEach(() => expect(erros).toEqual([]));

async function abrir(page: Page, slug: string): Promise<void> {
  expect((await page.goto(pagina(slug)))?.status(), slug).toBe(200);
}

const semSobra = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const visivel = (page: Page, seletor: string) => page.locator(seletor).filter({ visible: true });
const comprar = (page: Page) => visivel(page, ".hero a[data-sacola-direto]");
const gaveta = (page: Page) => page.getByRole("dialog", { name: "Sua sacola" });
const escolher = (page: Page, tamanho: string) => page.locator(".opcoes label", { hasText: new RegExp(`^${tamanho}$`) }).click();
const barra = (page: Page) => page.locator(".barra");

async function dadosDaBusca(page: Page): Promise<{ name: string; sku?: string; offers: { sku: string; price: string; availability: string }[] }[]> {
  const textos = await page.locator('script[type="application/ld+json"]').allTextContents();
  return textos.map((t) => JSON.parse(t));
}

async function calcular(frete: Locator): Promise<void> {
  await frete.locator("input").fill("01001000");
  await frete.getByRole("button", { name: "Calcular" }).click();
  await expect(frete).toContainText("19,90");
}

test("uma variação só: sem seletor; o preço, o frete, o dado da busca e um evento de produto", async ({ page }) => {
  await abrir(page, "kit-solo");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kit Solo Exemplo");
  await expect(page.locator(".opcoes, g-v")).toHaveCount(0);
  await expect(page.locator(".etiqueta .preco")).toContainText("20");
  await expect(page.locator(".etiqueta .total")).toContainText("R$ 200");
  await expect(comprar(page)).toHaveAttribute("href", new RegExp(`^https://${PAGAR}/r/TOKEN970101:1\\?`));
  await expect(visivel(page, ".hero [data-frete-sku]").locator("input")).toHaveAttribute("placeholder", "Seu CEP");
  // Por estas duas o site da loja na frente sabe onde o balão do chat não pode ficar; a sacola abre por cima dele.
  await expect(visivel(page, ".fb input, .fb button")).toHaveCount(2);
  await expect(page.locator(".gs .fb")).toHaveCount(0);
  await calcular(visivel(page, ".hero [data-frete-sku]"));
  expect(fretes.join()).toContain("970101");
  const [dados] = await dadosDaBusca(page);
  expect(dados).toMatchObject({ name: "Kit Solo Exemplo", sku: "970101", offers: [{ sku: "970101", price: "200.00" }] });
  await expect.poll(() => eventos.filter((e) => e.t === "produto").map((e) => e.r)).toEqual(["970101"]);
  await semSobra(page);
});

test("frete no bloco: três mais baratas em duas linhas, grátis, prazos, avisos, teclado e a troca de tamanho", async ({ page }) => {
  const VARIAS = [
    { nome: "Entrega expressa", preco: 45, prazo: "1 dia" },
    { nome: "Entrega comum", preco: 23.5, prazo: "7 dias úteis" },
    { nome: "Ponto de coleta", preco: 0, prazo: "Entre 3 e 5 dias" },
    { nome: "Transportadora", preco: 31.9, prazo: null },
  ];
  let resposta: { opcoes: typeof VARIAS } | null = { opcoes: VARIAS };
  const pedidas: string[] = [];
  await page.route("**/api/p/site/frete", (r) => {
    pedidas.push(r.request().postData() ?? "");
    return resposta ? r.fulfill({ json: resposta }) : r.fulfill({ status: 503, json: { error: "indisponivel" } });
  });
  await abrir(page, "vestido");
  const bloco = visivel(page, ".hero [data-frete-sku]");
  const resultado = bloco.locator(".gf-resultado");
  const campo = bloco.locator("input");
  const enviar = async (cep: string) => {
    await campo.fill(cep);
    await bloco.getByRole("button", { name: "Calcular" }).click();
  };
  await enviar("0100");
  await expect(bloco.getByRole("alert")).toHaveText("Digite os 8 números do CEP.");
  expect(pedidas).toEqual([]);

  await enviar("01001000");
  await expect(resultado.locator(".gf-frase")).toHaveText("Você escolhe a entrega na hora de pagar.");
  await expect(resultado.locator("li > span")).toHaveText([
    "Ponto de coletaEntre 3 e 5 dias",
    "Entrega comumChega em até 7 dias úteis",
    "Transportadora",
  ]);
  await expect(resultado.locator("li > strong")).toHaveText(["Grátis", "R$\u00a023,50", "R$\u00a031,90"]);
  await semSobra(page);
  await bloco.screenshot({ path: test.info().outputPath("frete-produto.png") });

  // O contorno do teclado é o da página.
  await campo.focus();
  await page.keyboard.press("Tab");
  const botao = bloco.getByRole("button", { name: "Calcular" });
  await expect(botao).toBeFocused();
  await expect(botao).toHaveCSS("outline-width", "3px");
  await expect(botao).toHaveCSS("outline-offset", "3px");
  await expect(botao).toHaveCSS("outline-color", "rgb(233, 139, 43)");

  // Outro tamanho: o mesmo CEP, cotado de novo.
  await escolher(page, "6");
  await expect(resultado.locator("li")).toHaveCount(3);
  await expect.poll(() => pedidas.some((p) => p.includes("970203"))).toBe(true);

  resposta = { opcoes: [] };
  await enviar("20040020");
  await expect(resultado).toHaveText("O frete aparece na tela de pagamento, antes de você pagar.");
  resposta = null;
  await enviar("30110000");
  await expect(resultado).toHaveText("Não deu para calcular agora. O frete aparece na tela de pagamento, antes de você pagar.");
  // O toque seguinte tenta de novo.
  resposta = { opcoes: VARIAS };
  await bloco.getByRole("button", { name: "Calcular" }).click();
  await expect(resultado.locator("li")).toHaveCount(3);
  erros = erros.filter((e) => !e.includes("503"));
});

test("seis variações: trocar muda preço, link, foto e frete sem buscar o produto; a esgotada não se compra", async ({ page }) => {
  const pedidas: string[] = [];
  page.on("request", (r) => pedidas.push(decodeURIComponent(r.url())));
  await abrir(page, "vestido");
  await expect(page.locator(".opcoes label")).toHaveCount(6);
  // A primeira acabou: abre na segunda.
  await expect(page.getByRole("radio", { name: "4", exact: true })).toBeChecked();
  // A esgotada se escolhe (riscada), para perguntar quando volta.
  await expect(page.locator(".opcoes label.fora")).toHaveText("2");
  await expect(page.locator(".hero [data-aviso]")).toHaveText("");
  const preco = visivel(page, ".etiqueta .preco");
  const total = visivel(page, ".etiqueta .total");
  const fotos = visivel(page, ".trilho img");
  await expect(total).toContainText("R$ 120");
  await expect(total.locator("s")).toHaveCount(0);
  await page.locator('[data-parte="galeria"]').scrollIntoViewIfNeeded();
  // A capa e as fotos são as da escolhida; as das outras não baixam.
  await expect(visivel(page, ".hero .filme img")).toHaveAttribute("src", /970202-0/);
  await expect(fotos.first()).toHaveAttribute("src", /970202-0/);
  await expect.poll(() => pedidas.some((u) => u.includes("970202-0.jpg"))).toBe(true);
  expect(pedidas.filter((u) => /97020[13456]-\d\.jpg/.test(u))).toEqual([]);

  const buscas: string[] = [];
  page.on("request", (r) => ["fetch", "xhr", "document"].includes(r.resourceType()) && !r.url().includes("/api/p/j") && buscas.push(r.url()));

  await escolher(page, "6");
  await expect(preco).toContainText("9,90");
  await expect(total.locator("s")).toHaveText("R$ 150");
  await expect(total).toContainText("R$ 99");
  await expect(comprar(page)).toHaveCount(1);
  await expect(comprar(page)).toHaveAttribute("href", /\/r\/TOKEN970203:1\?/);
  await expect(fotos.first()).toHaveAttribute("src", /970203-0/);
  await expect(visivel(page, ".hero .filme img")).toHaveAttribute("src", /970203-0/);
  await expect(visivel(page, ".ficha dd").last()).toHaveText("R$ 99");
  await expect(visivel(page, ".hero [data-frete-sku]")).toHaveAttribute("data-frete-sku", "970203");

  await escolher(page, "2");
  await expect(comprar(page)).toHaveCount(0);
  expect(await page.content()).not.toContain("TOKEN970201");
  await escolher(page, "6");
  await expect(comprar(page)).toHaveAttribute("href", /TOKEN970203:1/);
  expect(buscas).toEqual([]);

  await calcular(visivel(page, ".hero [data-frete-sku]"));
  expect(fretes.at(-1)).toContain("970203");
  expect(fretes.at(-1)).not.toContain("970202");

  // Trocar de variação não perde o frete: a nova é cotada com o mesmo CEP, sem digitar de novo.
  const frete = visivel(page, ".hero [data-frete-sku]");
  for (const [tamanho, sku] of [["8", "970204"], ["6", "970203"], ["8", "970204"]] as const) {
    await escolher(page, tamanho);
    await expect(frete).toHaveAttribute("data-frete-sku", sku);
    await expect(frete).toContainText("19,90");
    await expect(frete.locator("input")).toHaveValue("01001-000");
    await expect.poll(() => fretes.some((f) => f.includes(sku))).toBe(true);
  }
  // CEP novo numa variação vale também na que já tinha sido cotada com o antigo.
  await frete.locator("input").fill("20040020");
  await frete.getByRole("button", { name: "Calcular" }).click();
  await expect.poll(() => fretes.at(-1)).toContain("20040020");
  await escolher(page, "6");
  await expect(frete.locator("input")).toHaveValue("20040-020");
  await expect.poll(() => fretes.at(-1)).toMatch(/20040020.*970203/);
  // E quem ouve a tela fica sabendo do preço novo.
  await expect(page.locator(".hero [data-aviso]")).toHaveText(/^6: R\$\s99 .*disponível$/);
  await escolher(page, "8");
  await expect(page.locator(".hero [data-aviso]")).toHaveText(/^8: R\$\s140 .*disponível$/);

  const [dados] = await dadosDaBusca(page);
  // O mesmo nome da tela Produtos.
  expect(dados!.name).toBe("Vestido Exemplo Tamanho");
  expect(dados!.sku).toBeUndefined();
  expect(dados!.offers.map((o) => [o.sku, o.price, o.availability.split("/").pop()])).toEqual(
    [["970201", "100.00", "OutOfStock"], ["970202", "120.00", "InStock"], ["970203", "99.00", "InStock"], ["970204", "140.00", "InStock"], ["970205", "160.00", "InStock"], ["970206", "180.00", "InStock"]],
  );
  // Trocar de variação não conta o produto de novo.
  await expect.poll(() => eventos.filter((e) => e.t === "produto").map((e) => e.r)).toEqual(["Vestido Exemplo Tamanho"]);
});

test("a escolhida vai para a sacola e dela ao pagamento", async ({ page }) => {
  await abrir(page, "vestido");
  await escolher(page, "8");
  await visivel(page, ".hero a[data-sacola-por]").click();
  await expect(gaveta(page)).toContainText("Vestido Exemplo Tamanho 8");
  const ir = gaveta(page).getByRole("link", { name: "Fechar o pedido" });
  await expect(ir).toHaveAttribute("href", /\/r\/TOKEN970204:1\?/);
  await ir.click();
  await page.waitForURL(`https://${PAGAR}/r/TOKEN970204:1?**`);
});

test("sem JavaScript o grupo não aparece e vale a primeira à venda", async ({ browser }) => {
  const contexto = await browser.newContext({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
  const page = await contexto.newPage();
  await page.route(/\/(_next\/image|api\/p\/media)|images\.yampi\.me/, (r) => r.fulfill({ contentType: "image/png", body: FOTO }));
  await abrir(page, "vestido");
  await expect(page.locator(".opcoes")).toBeHidden();
  await expect(comprar(page)).toHaveCount(1);
  await expect(comprar(page)).toHaveAttribute("href", /TOKEN970202:1/);
  await contexto.close();
});

const perguntar = (page: Page) => visivel(page, ".hero a.zap[data-girumo-produto]");
const mensagemDe = async (link: Locator) => decodeURIComponent(new URL((await link.getAttribute("href"))!).searchParams.get("text")!);

test("tamanho esgotado: escolher troca a linha de cima, o carimbo e o botão por uma pergunta no WhatsApp", async ({ page }) => {
  await abrir(page, "vestido");
  await escolher(page, "2");
  await expect(visivel(page, ".hero .status")).toHaveText("Esgotado no momento");
  await expect(visivel(page, ".etiqueta .carimbo")).toHaveText("Acabou");
  await expect(comprar(page)).toHaveCount(0);
  await expect(visivel(page, ".hero [data-frete-sku]")).toHaveCount(0);
  await expect(perguntar(page)).toHaveText("Perguntar quando volta");
  expect(await mensagemDe(perguntar(page))).toBe("Olá! Quando o Vestido Exemplo (código 970201) volta?");
  // O outro tamanho segue vendendo.
  await escolher(page, "4");
  await expect(comprar(page)).toHaveAttribute("href", /TOKEN970202:1/);
  await expect(visivel(page, ".etiqueta .carimbo")).toHaveText("20 em estoque");
  await semSobra(page);
});

test("tudo esgotado: pergunta no lugar da compra, sem sacola nem frete, e os parecidos logo depois do começo", async ({ page }) => {
  await abrir(page, "conjunto-esgotado");
  await expect(perguntar(page)).toBeVisible();
  await expect(visivel(page, ".etiqueta .carimbo")).toHaveText("Acabou");
  await expect(page.locator(".hero .acabou, [data-frete-sku], [data-sacola-direto], [data-sacola-por]")).toHaveCount(0);
  await expect(page.locator(".barra a.zap")).not.toHaveCount(0);
  const partes = await page.locator("main [data-parte]").evaluateAll((els) => els.map((e) => e.getAttribute("data-parte")));
  expect(partes.slice(0, 2)).toEqual(["capa", "parecidos"]);
  const cartoes = page.locator(".parecidos li a");
  await expect(cartoes.filter({ hasText: "Kit Solo Exemplo" })).toHaveAttribute("href", pagina("kit-solo"));
  await expect(cartoes.filter({ hasText: "Conjunto Esgotado" })).toHaveCount(0);
  await semSobra(page);
});

test("foto ampliada: o toque na própria foto fecha, e o foco volta a quem a abriu", async ({ page }) => {
  await abrir(page, "kit-solo");
  const abre = page.getByRole("button", { name: "Ampliar a foto 2" });
  await abre.click();
  const janela = page.getByRole("dialog", { name: "Foto ampliada" });
  await janela.getByRole("img").click();
  await expect(janela).toBeHidden();
  await expect(abre).toBeFocused();
});

test("produto sem foto: abre, vende e não mostra imagem quebrada nem fotos vazias", async ({ page }) => {
  await abrir(page, "kit-sem-foto");
  await expect(page.locator(".hero .filme, .trilho, .lb")).toHaveCount(0);
  await expect(comprar(page)).toHaveAttribute("href", /TOKEN970401:1/);
  const [dados] = await dadosDaBusca(page);
  expect(dados).not.toHaveProperty("image");
  // Sozinha na linha, a etiqueta não leva o teto de quando divide a tela com a foto.
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await page.locator(".pendura").evaluate((e) => (e as HTMLElement).offsetWidth)).toBe(300);
  await semSobra(page);
  await page.screenshot({ path: test.info().outputPath("sem-foto.png") });
});

test("nome com aspas e </script>: o dado da busca é lido, um Offer por SKU, e nada escapa do lugar", async ({ page }) => {
  await abrir(page, "kit-aspas");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(NOME_TORTO);
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  const [dados] = await dadosDaBusca(page);
  expect(dados!.name).toBe(NOME_TORTO);
  expect(dados!.offers.map((o) => o.sku)).toEqual(["970501", "970502"]);
  await semSobra(page);
});

test("em 360px, nome sem espaço e preço comprido cabem na etiqueta", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await abrir(page, "kit-caro");
  await expect(page.locator(".etiqueta .preco")).toContainText("12.345,60");
  // A seção corta o que sobra: a medida é a de cada caixa contra a tela e contra a etiqueta.
  const medidas = await page.locator(".etiqueta").evaluate((e) => {
    const direita = (s: string) => Math.max(...[...e.querySelectorAll(s)].map((n) => n.getBoundingClientRect().right));
    const h1 = e.querySelector("h1")!;
    return { etiqueta: e.getBoundingClientRect().right, preco: direita(".preco b"), h1: h1.scrollWidth - h1.clientWidth, tela: window.innerWidth };
  });
  expect(medidas.etiqueta).toBeLessThanOrEqual(medidas.tela - 8);
  expect(medidas.preco).toBeLessThanOrEqual(medidas.etiqueta - 8);
  expect(medidas.h1).toBeLessThanOrEqual(0);
  await semSobra(page);
  await page.screenshot({ path: test.info().outputPath("preco-comprido.png") });
});

/** Em quantas linhas a palavra do nome saiu e onde ela termina na tela. */
const medirPalavra = (page: Page, palavra: string) =>
  page.locator(".etiqueta h1").evaluate(async (h1, procurada) => {
    await document.fonts.ready;
    const texto = h1.firstChild!;
    const trecho = document.createRange();
    trecho.setStart(texto, texto.textContent!.indexOf(procurada));
    trecho.setEnd(texto, texto.textContent!.length);
    return { pedacos: trecho.getClientRects().length, direita: trecho.getBoundingClientRect().right };
  }, palavra);

test("no celular a etiqueta alarga: a palavra do nome sai inteira e dentro da tela", async ({ page }) => {
  for (const width of [320, 360, 390, 412]) {
    await page.setViewportSize({ width, height: 800 });
    expect((await page.goto(pagina("kit-aconchegante", "b")))?.status()).toBe(200);
    const palavra = await medirPalavra(page, "Aconchegante");
    expect(palavra.pedacos, `${width} px`).toBe(1);
    expect(palavra.direita, `${width} px`).toBeLessThanOrEqual(width);
    await semSobra(page);
  }
  // Letras largas demais para a tela mais estreita: a etiqueta para na borda, e a palavra quebra em vez de sair.
  await page.setViewportSize({ width: 320, height: 800 });
  const larga = "M".repeat(13);
  await page.locator(".etiqueta h1").evaluate((h1, palavra) => void (h1.textContent = `Kit ${palavra}`), larga);
  expect((await medirPalavra(page, larga)).direita).toBeLessThanOrEqual(320);
});

test("com o mouse, a seta das fotos aparece e passa a faixa", async ({ page }) => {
  await abrir(page, "kit-solo");
  const seta = page.getByRole("button", { name: "Próxima foto" });
  await expect(seta).toHaveCSS("opacity", "0");
  await page.locator(".trilho-caixa").hover();
  await expect(seta).toHaveCSS("opacity", "1");
  await seta.click();
  await expect.poll(() => page.locator(".trilho").evaluate((t) => t.scrollLeft)).toBeGreaterThan(0);
  await expect(page.locator(".lb:popover-open")).toHaveCount(0);
});

test("pelo teclado, a faixa em foco já mostra a seta das fotos", async ({ page }) => {
  await abrir(page, "kit-solo");
  await page.locator(".trilho").focus();
  await expect(page.getByRole("button", { name: "Próxima foto" })).toHaveCSS("opacity", "1");
});

test.describe("no toque", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("a seta das fotos, que não aparece, não pega o toque: na borda, a foto amplia", async ({ page }) => {
    await abrir(page, "kit-solo");
    const caixa = page.locator(".trilho-caixa");
    await caixa.scrollIntoViewIfNeeded();
    await expect(caixa.locator(".seta.prox")).not.toHaveAttribute("hidden");
    const { x, y, width, height } = (await caixa.boundingBox())!;
    await page.touchscreen.tap(x + width - 26, y + height / 2);
    await expect(page.locator(".lb:popover-open")).toBeVisible();
  });

  test("com teclado ligado ao aparelho, a seta em foco aparece e passa a faixa", async ({ page }) => {
    await abrir(page, "kit-solo");
    const seta = page.getByRole("button", { name: "Próxima foto" });
    await seta.focus();
    await expect(seta).toHaveCSS("opacity", "1");
    await page.keyboard.press("Enter");
    await expect.poll(() => page.locator(".trilho").evaluate((t) => t.scrollLeft)).toBeGreaterThan(0);
  });
});

test("slug inventado e produto de outra loja: 404 com a cara da loja", async ({ page }) => {
  for (const slug of ["nao-existe", "de-outra-loja", "Nome%20Torto"]) {
    const r = await page.goto(pagina(slug));
    expect(r?.status(), slug).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Página não encontrada");
    await expect(page.locator("main")).toContainText("Loja Exemplo");
  }
  expect((await page.request.get(pagina("de-outra-loja", "c"))).status()).toBe(200);
  // O Chromium escreve um erro no console para cada 404.
  erros = erros.filter((e) => !e.includes("status of 404"));
});

test("/produto sozinho leva à Loja; sem ela, ao Catálogo; sem nenhuma, 404", async ({ page }) => {
  const ir = (loja: keyof typeof LOJAS) => page.request.get(`/s/${LOJAS[loja]}/produto?utm_source=x`, { maxRedirects: 0 });
  for (const [loja, destino] of [["a", "loja"], ["b", "catalogo"]] as const) {
    const r = await ir(loja);
    expect([r.status(), r.headers().location]).toEqual([302, `/s/${LOJAS[loja]}/${destino}?utm_source=x`]);
  }
  const nada = await ir("c");
  expect(nada.status()).toBe(404);
  expect(await nada.text()).toContain("Loja Exemplo");
});

test("endereço mantido: abre no lugar, o de dentro leva a ele, o cartão da Loja aponta para ele e a sacola responde", async ({ page }) => {
  const raiz = `/s/${LOJAS.g}`;
  for (const de of ["/produto/kit-exemplo", "/velho"]) {
    const r = await page.request.get(`${raiz}${de}?utm_source=x`, { maxRedirects: 0 });
    expect([r.status(), r.headers().location], de).toEqual([301, `${raiz}${MANTIDO}?utm_source=x`]);
  }
  await page.goto(`${raiz}/loja`);
  const cartao = page.locator(`a[href="${raiz}${MANTIDO}"]`).first();
  await expect(cartao).toBeAttached();
  await expect(page.locator(`a[href="${raiz}/produto/kit-comum"]`).first()).toBeAttached();
  await expect(page.locator(`a[href*="/produto/kit-exemplo"]`)).toHaveCount(0);

  expect((await page.goto((await cartao.getAttribute("href"))!))?.status()).toBe(200);
  await expect(page).toHaveURL(new RegExp(`${raiz}${MANTIDO}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kit Mantido");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${raiz}${MANTIDO}$`));
  const conferida = page.waitForResponse("**/api/p/site/sacola");
  await visivel(page, ".hero a[data-sacola-por]").click();
  expect((await conferida).status()).toBe(200);
  await expect(gaveta(page)).toContainText("Kit Mantido");
  await expect(gaveta(page).getByRole("link", { name: "Fechar o pedido" })).toHaveAttribute("href", /\/r\/TOKEN970961:1\?.*comprar%2Fkit-exemplo/);
});

test("endereço mantido no domínio da loja: 200 com a canônica dele, no sitemap, e o de dentro leva a ele", async () => {
  const r = await pedirNoHost(SITE_DA_G, MANTIDO);
  expect(r.status).toBe(200);
  expect(r.corpo).toContain(`<link rel="canonical" href="https://${SITE_DA_G}${MANTIDO}">`);
  expect(cabecalho(r, "x-robots-tag")).toEqual([]);
  const de = await pedirNoHost(SITE_DA_G, "/produto/kit-exemplo?a=1");
  expect([de.status, cabecalho(de, "location")]).toEqual([301, [`${MANTIDO}?a=1`]]);
  const mapa = [...(await pedirNoHost(SITE_DA_G, "/sitemap.xml")).corpo.matchAll(/<loc>([^<]+)/g)].map((m) => m[1]);
  expect(mapa).toContain(`https://${SITE_DA_G}${MANTIDO}`);
  expect(mapa).toContain(`https://${SITE_DA_G}/produto/kit-comum`);
  expect(mapa).not.toContain(`https://${SITE_DA_G}/produto/kit-exemplo`);
});

test("loja com as páginas prontas desligadas: 404 sem dizer nada dela", async ({ page }) => {
  for (const caminho of [pagina("kit-solo", "d"), `/s/${LOJAS.d}/produto`]) {
    const r = await page.request.get(caminho, { maxRedirects: 0 });
    expect([r.status(), await r.text()]).toEqual([404, "Página não encontrada."]);
  }
});

// Seis tamanhos descem o botão do topo: no computador ele só está na tela, no começo, numa janela mais alta. Em 360,
// também, por causa do carimbo na etiqueta.
for (const [largura, altura] of [[360, 900], [390, 740], [1280, 900]]) {
  test(`barra de compra em ${largura}px: some no começo e no fim, e não cobre o aviso de cookies`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: altura });
    await abrir(page, "vestido");
    const aviso = page.getByRole("region", { name: "Aviso de cookies" });
    await expect(aviso).toBeVisible();
    await expect(barra(page)).toBeHidden();
    await semSobra(page);
    await page.locator('[data-parte="galeria"]').scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 300);
    await expect(barra(page)).toHaveClass(/\bon\b/);
    await expect(barra(page)).toBeInViewport({ ratio: 1 });
    // O botão da barra é o da escolhida.
    await expect(visivel(page, ".barra a[data-sacola-direto]")).toHaveAttribute("href", /TOKEN970202:1/);
    const [a, b] = [(await aviso.boundingBox())!, (await barra(page).boundingBox())!];
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
    await semSobra(page);
    await page.screenshot({ path: test.info().outputPath(`barra-${largura}.png`) });
    await page.locator('[data-parte="fim"]').scrollIntoViewIfNeeded();
    await expect(barra(page)).toBeHidden();
    // Respondido o aviso, o botão que o reabre fica no fim da página, sem nada por cima.
    await aviso.getByRole("button", { name: "Só medir a visita" }).click();
    const reabrir = page.getByRole("button", { name: "Preferências de cookies" });
    await reabrir.scrollIntoViewIfNeeded();
    await expect(barra(page)).toBeHidden();
    await reabrir.click({ trial: true });
  });
}

test.describe("prévia do editor", () => {
  test.use({ storageState: ESTADO_LOGADO, viewport: { width: 1280, height: 900 } });

  const BASE = 969000000 + randomInt(900_000);
  const meus = [
    produto(BASE, `Prévia Alfa ${BASE}`, `previa-alfa-${BASE}`, 111, { showcase: { ordem: 0 } }),
    produto(BASE + 1, `Prévia Beta ${BASE}`, `previa-beta-${BASE}`, 222, { showcase: { ordem: 1 } }),
  ];
  let loja = "";
  let id = "";
  let liberadaAntes: boolean | null = null;

  test.beforeAll(async ({ playwright }, info) => {
    if (!TEM_BANCO || !TEM_CREDENCIAIS) return;
    const api = await playwright.request.newContext({ baseURL: info.project.use.baseURL, storageState: ESTADO_LOGADO });
    loja = ((await (await api.get("/api/auth/me")).json()) as { tenantId: string }).tenantId;
    await api.dispose();
    const ajustes = ok(await banco.from("tenant_settings").select("site_enabled").eq("tenant_id", loja).limit(1));
    liberadaAntes = ajustes[0] ? Boolean(ajustes[0].site_enabled) : null;
    ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
    ok(await banco.from("store_products").upsert(meus.map((p) => ({ tenant_id: loja, ...p })), { onConflict: "tenant_id,sku_id" }).select("sku_id"));
    const linha = { tenant_id: loja, path: `/e2e-previa-${BASE}`, name: `Produto ${BASE}`, model: "produto", model_version: modeloProduto.versao, draft: modeloProduto.exemplo };
    id = ok(await banco.from("site_pages").insert(linha).select("id").single()).id;
  });

  test.afterAll(async () => {
    if (!loja) return;
    if (id) ok(await banco.from("site_pages").delete().eq("tenant_id", loja).eq("id", id).select("id"));
    ok(await banco.from("store_products").delete().eq("tenant_id", loja).in("sku_id", meus.map((p) => p.sku_id)).select("sku_id"));
    if (liberadaAntes !== true) ok(await banco.from("tenant_settings").update({ site_enabled: liberadaAntes ?? false }).eq("tenant_id", loja).select("tenant_id"));
  });

  test("mostra um produto de verdade e o seletor troca", async ({ page }) => {
    exigeCredenciais();
    await page.goto(`/painel/pages/site/${id}`);
    const seletor = page.getByLabel("Ver com o produto");
    await expect(seletor).toBeVisible({ timeout: 30_000 });
    const titulo = page.frameLocator('iframe[title="Prévia da página"]').locator("h1");
    for (const p of meus) {
      await seletor.selectOption(p.slug);
      await expect(titulo).toHaveText(p.name);
    }
    // Do painel, não da página: a casca pergunta se há admin (403), e o iframe sem script recusa o `autofocus` das janelas.
    erros = erros.filter((e) => !/status of 403|Blocked autofocusing/.test(e));
  });

  test("o cartão do teste A/B diz por que a página de produto não aceita teste", async ({ page }) => {
    exigeCredenciais();
    await publicar(loja, `/e2e-previa-${BASE}`, "produto", modeloProduto.versao, modeloProduto.exemplo);
    // Com a Jornada desligada o cartão diz isso antes de tudo: ligada, sobra o motivo da página.
    const ajustes = () => banco.from("tenant_settings");
    const antes = Boolean(ok(await ajustes().select("journey_enabled").eq("tenant_id", loja).limit(1))[0]?.journey_enabled);
    ok(await ajustes().update({ journey_enabled: true }).eq("tenant_id", loja).select("tenant_id"));
    try {
      await page.goto(`/painel/pages/site/${id}`);
      const cartao = page.getByRole("region", { name: "Teste A/B" });
      await expect(cartao.getByText("Essa página abre outras páginas embaixo dela, e por isso ainda não dá para testar.")).toBeVisible({ timeout: 30_000 });
      await expect(cartao.getByRole("button", { name: "Criar teste" })).toHaveCount(0);
    } finally {
      ok(await ajustes().update({ journey_enabled: antes }).eq("tenant_id", loja).select("tenant_id"));
    }
    erros = erros.filter((e) => !/status of 403|Blocked autofocusing/.test(e));
  });
});

test("retirada no bloco: as três entregas mais baratas e a retirada por último; sozinha, com a frase e sem evento", async ({ page }) => {
  const RETIRADA = { nome: "Retirar na loja", preco: 0, prazo: "2 dias", retirada: true };
  const ENTREGAS = [45, 23.5, 61, 31.9].map((preco, i) => ({ nome: `Entrega ${i + 1}`, preco, prazo: "7 dias" }));
  let opcoes: object[] = [...ENTREGAS, RETIRADA];
  await page.route("**/api/p/site/frete", (r) => r.fulfill({ json: { opcoes } }));
  await abrir(page, "kit-solo");
  const bloco = visivel(page, ".hero [data-frete-sku]");
  const resultado = bloco.locator(".gf-resultado");
  await bloco.locator("input").fill("01001000");
  await bloco.getByRole("button", { name: "Calcular" }).click();
  await expect(resultado.locator(".gf-frase")).toHaveText("Você escolhe a entrega na hora de pagar.");
  await expect(resultado.locator("li > span")).toHaveText([
    "Entrega 2Chega em até 7 dias",
    "Entrega 4Chega em até 7 dias",
    "Entrega 1Chega em até 7 dias",
    // O prazo da retirada sai como a loja escreveu.
    "Retirar na loja2 dias",
  ]);
  await expect(resultado.locator("li > strong").last()).toHaveText("Grátis");
  await semSobra(page);
  // O evento leva a entrega mais barata, nunca o zero da retirada.
  const fretesContados = () => (eventos as { t: string; n?: number }[]).filter((e) => e.t === "frete").map((e) => e.n);
  await expect.poll(fretesContados, { timeout: 10_000 }).toEqual([23.5]);

  opcoes = [RETIRADA];
  await bloco.locator("input").fill("20040020");
  await bloco.getByRole("button", { name: "Calcular" }).click();
  await expect(resultado.locator(".gf-frase")).toHaveText("O frete aparece na tela de pagamento, antes de você pagar.");
  await expect(resultado.locator("li")).toHaveCount(1);
  await page.waitForTimeout(3000);
  expect(fretesContados()).toEqual([23.5]);
});

test("retirada pela rota de verdade: sem conexão com a Yampi, a loja que a escreveu ainda a oferece", async ({ page }) => {
  await page.unroute("**/api/p/site/frete");
  await abrir(page, "kit-solo");
  const res = await page.request.post("/api/p/site/frete", {
    headers: { origin: new URL(page.url()).origin },
    data: { pagina: page.url(), cep: "01001000", itens: [{ sku: "970101", quantidade: 1 }] },
  });
  expect(await res.json()).toEqual({ opcoes: [{ nome: "Retirar na loja", preco: 0, prazo: "Pronto em 1 dia útil", retirada: true }] });
});

/** `n` visitantes diferentes viram o produto agora. Chaves fixas: rodar de novo só traz a hora para o presente. */
async function viram(letra: keyof typeof LOJAS, sku: number, n: number, gravado = String(sku)): Promise<void> {
  const loja: string = ok(await banco.from("organizations").select("id").eq("slug", LOJAS[letra]).limit(1))[0]!.id;
  const chave = (i: number) => `${sku}${String(i).padStart(20, "0")}`;
  const numeros = Array.from({ length: n }, (_v, i) => i + 1);
  const agora = new Date().toISOString();
  const visitantes = ok(await banco.from("journey_visitors")
    .upsert(numeros.map((i) => ({ tenant_id: loja, visitor_key: chave(i) })), { onConflict: "tenant_id,visitor_key" }).select("id, visitor_key"));
  const visitas = ok(await banco.from("journey_visits").upsert(
    visitantes.map((v) => ({ tenant_id: loja, visitor_id: v.id, visit_key: v.visitor_key, surface: "site", kind: "direto", consent: "pode", origin: "etiqueta" })),
    { onConflict: "tenant_id,visit_key" },
  ).select("id, visit_key"));
  ok(await banco.from("journey_events").upsert(
    visitas.map((v) => ({ tenant_id: loja, visit_id: v.id, event_key: v.visit_key, kind: "produto", at: agora, host: "loja-exemplo.com.br", path: "/produto", product: gravado })),
    { onConflict: "tenant_id,event_key" },
  ).select("id"));
}

const linha = (page: Page) => visivel(page, ".hero .status");
/** Abre e espera o número chegar. */
async function abrirContando(page: Page, slug: string, letra: keyof typeof LOJAS = "a"): Promise<unknown> {
  const resposta = page.waitForResponse((r) => r.url().includes("/api/p/site/vistos"));
  expect((await page.goto(pagina(slug, letra)))?.status()).toBe(200);
  return (await resposta).json();
}

test("quem viu: com 2 a linha não muda; com 3, a frase da meia hora, com o ponto pulsando e sem empurrar a página", async ({ page }) => {
  await viram("e", DOIS.sku_id, 2);
  expect(await abrirContando(page, "kit-duas", "e")).toEqual({ agora: 0, hoje: 0 });
  await expect(linha(page)).toHaveText("Disponível para envio");
  await expect(page.locator(".status.vivo")).toHaveCount(0);

  // Com vários tamanhos a etiqueta grava o nome do produto, e não um SKU.
  await viram("e", TRES[0]!.sku_id, 3, "Kit Trio");
  const resposta = page.waitForResponse((r) => r.url().includes("/api/p/site/vistos"));
  await page.goto(pagina("kit-trio", "e"));
  const antes = (await page.locator(".vitrine").boundingBox())!.y;
  expect(await (await resposta).json()).toEqual({ agora: 3, hoje: 0 });
  await expect(linha(page)).toHaveText("3 pessoas abriram este produto na última meia hora");
  await expect(linha(page)).toHaveClass(/\bvivo\b/);
  expect((await page.locator(".vitrine").boundingBox())!.y).toBe(antes);
  // O número é do produto: vale no outro tamanho.
  await escolher(page, "M");
  await expect(linha(page)).toHaveText("3 pessoas abriram este produto na última meia hora");
  await semSobra(page);
});

test("quem viu: a frase do dia a partir de 10", async ({ page }) => {
  await viram("f", NOVE.sku_id, 9);
  expect(await abrirContando(page, "kit-nove", "f")).toEqual({ agora: 0, hoje: 0 });
  await expect(linha(page)).toHaveText("Disponível para envio");
  await viram("f", DEZ.sku_id, 10);
  expect(await abrirContando(page, "kit-dez", "f")).toEqual({ agora: 0, hoje: 10 });
  await expect(linha(page)).toHaveText("10 pessoas viram este produto hoje");
});

test("quem viu: sem a Jornada não há número, e com a rota fora do ar a página segue igual", async ({ page }) => {
  const pedidos: string[] = [];
  page.on("request", (r) => r.url().includes("/api/p/site/vistos") && pedidos.push(r.url()));
  await viram("c", SO_DA_C.sku_id, 12);
  expect((await page.goto(pagina("de-outra-loja", "c")))?.status()).toBe(200);
  await expect(linha(page)).toHaveText("Disponível para envio");
  // O pedido sairia 1,2 s depois do `load`.
  await page.waitForTimeout(2000);
  expect(pedidos).toEqual([]);

  await page.route("**/api/p/site/vistos**", (r) => r.fulfill({ status: 503, contentType: "text/html", body: "fora" }));
  await abrirContando(page, "kit-solo").catch(() => undefined);
  await expect(linha(page)).toHaveText("Disponível para envio");
  await expect(comprar(page)).toBeVisible();
  // O navegador anota o 503 no console; é a falha que o teste provocou.
  erros = erros.filter((e) => !e.includes("503"));
});
