import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloLoja } from "../src/lib/modelos/loja";
import { ehBancoDeTeste } from "./banco-de-teste";

/**
 * A loja com sacola de verdade, com banco (Jornada, M10): a página no ar, o menu, o giro dos destaques, os tamanhos e a
 * gaveta pela rota real. Fotos e frete são respondidos pelo teste. Loja FIXA própria. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const LOJA = "e2e-loja-fixa";
const ENDERECO = "e2e-loja";
const PAGINA = `/s/${ENDERECO}/loja`;
const PAGAR = "pagar.loja-exemplo.com.br";

type Extra = { product_id?: number; stock?: number; showcase?: Record<string, unknown> };
const produto = (sku_id: number, name: string, price: number, o: Extra = {}) => ({
  sku_id, product_id: o.product_id ?? sku_id, name, slug: `p-${o.product_id ?? sku_id}`, category: "Roupas", price, promo_price: null,
  stock: o.stock ?? 20, active: true, showcase: o.showcase ?? {}, images: [{ url: `https://images.yampi.me/e2e/${sku_id}.jpg`, alt: "" }],
  checkout_host: PAGAR, checkout_token: `TOKEN${sku_id}`,
});
const PRODUTOS = [
  produto(980001, "Camiseta Listrada Tamanho P", 40, { product_id: 980001, showcase: { video: "https://videos.loja-exemplo.com.br/camiseta.mp4" } }),
  produto(980002, "Camiseta Listrada Tamanho M", 42, { product_id: 980001 }),
  produto(980003, "Camiseta Listrada Tamanho G", 44, { product_id: 980001, stock: 0 }),
  produto(980010, "Short de Praia", 55),
  produto(980011, "Boné Azul", 30, { stock: 0 }),
  produto(980012, "Meia Escondida", 10, { showcase: { visivel: false } }),
  produto(980020, "Mochila Verde", 90),
];
const [P, M, G, SHORT, BONE, MEIA, MOCHILA] = PRODUTOS.map((p) => String(p.sku_id)) as [string, string, string, string, string, string, string];
const FOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 } });
test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
let loja = "";

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

async function semear(): Promise<void> {
  const existente = ok(await banco.from("organizations").select("id").eq("slug", LOJA).limit(1));
  loja = existente[0]?.id ?? randomUUID();
  if (!existente[0]) {
    ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo Prateleiras", slug: LOJA, status: "active" }).select("id"));
  }
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(
    await banco
      .from("site_settings")
      .upsert({ tenant_id: loja, slug: ENDERECO, brand: { nome: "Loja Exemplo", whatsapp: "11900000001" } }, { onConflict: "tenant_id" })
      .select("tenant_id"),
  );
  ok(await banco.from("store_products").upsert(PRODUTOS.map((p) => ({ tenant_id: loja, ...p })), { onConflict: "tenant_id,sku_id" }).select("sku_id"));

  const foto = (n: number) => ({ midia: `e2e-loja-${n}`, alt: `Foto de exemplo ${n}` });
  const conteudo = {
    ...modeloLoja.exemplo,
    oferta_foto: foto(1), loja_banner_foto: foto(2), envio_foto: foto(3), loja_capa: foto(4),
    prova_prints: [{ foto: foto(5), nome: "Cliente" }],
    loja_video: "https://videos.loja-exemplo.com.br/loja.mp4", loja_video_titulo: "Como chegar", loja_duracao: "", loja_video_rodape: "Centro da cidade",
    destaque_produtos: [P, M, G, SHORT, BONE, MEIA],
    prateleiras: [
      { titulo: "Acessórios", menu: "Acessórios", produtos: [MOCHILA] },
      { titulo: "Prateleira vazia", menu: "Vazia", produtos: [MEIA] },
    ],
  };
  const paginas = ok(await banco.from("site_pages").select("id, rev").eq("tenant_id", loja).eq("path", "/loja").limit(1));
  const pagina =
    paginas[0] ??
    ok(await banco.from("site_pages").insert({ tenant_id: loja, path: "/loja", name: "Loja", model: "loja", model_version: 1 }).select("id, rev").single());
  ok(await banco.from("site_pages").update({ draft: conteudo, rev: pagina.rev + 1 }).eq("tenant_id", loja).eq("id", pagina.id).select("id"));
  ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: pagina.id, p_rev: pagina.rev + 1, p_por: null }));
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
  await page.route(`https://${PAGAR}/**`, (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Pagamento</title>" }));
});
test.afterEach(() => expect(erros).toEqual([]));

const cartao = (page: Page, nome: string) => page.locator("li.cartao", { has: page.getByRole("heading", { name: nome, exact: true }) });
const gaveta = (page: Page) => page.getByRole("dialog", { name: "Sua sacola" });
const tamanhos = (page: Page) => page.getByRole("dialog", { name: "Camiseta Listrada" });
const tamanho = (janela: Locator, t: string) => janela.locator("li", { has: janela.page().locator("b", { hasText: new RegExp(`^${t}$`) }) });
/** O valor de uma linha das contas (produtos, entrega, total). */
const linhaDe = (page: Page, nome: string) => gaveta(page).locator(".gs-contas div", { has: page.locator("dt", { hasText: new RegExp(`^${nome}$`) }) }).locator("dd");
const semSobra = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("no ar em 360 px: sem corte; prateleira vazia e produto escondido ficam fora do menu, das bolhas e da compra", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  expect((await page.goto(PAGINA))?.status()).toBe(200);
  await expect(cartao(page, "Mochila Verde")).toBeVisible();
  await expect(page.locator(".bolhas a b")).toHaveText(["Acessórios"]);
  await expect(page.locator(".cab-gaveta ul a")).toHaveText(["Os queridinhos", "Acessórios"]);
  await expect(page.getByText("Prateleira vazia")).toHaveCount(0);
  await expect(page.getByText("Meia Escondida")).toHaveCount(0);
  const html = await page.content();
  expect(html).not.toContain(`TOKEN${MEIA}`);
  await expect(cartao(page, "Boné Azul")).toContainText("Acabou");
  await expect(cartao(page, "Boné Azul").locator("[data-sacola-direto], [data-sacola-por]")).toHaveCount(0);
  expect(html).not.toContain(`TOKEN${BONE}`);
  expect(html).not.toContain(`TOKEN${G}`);
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
  // A rota também não vende o que a página não mostra como comprável.
  const res = await page.request.post("/api/p/site/sacola", {
    headers: { origin: new URL(page.url()).origin },
    data: { pagina: page.url(), itens: [{ sku: MEIA, quantidade: 1 }, { sku: BONE, quantidade: 1 }, { sku: G, quantidade: 1 }] },
  });
  expect((await res.json()).itens.map((i: { situacao: string }) => i.situacao)).toEqual(["saiu", "acabou", "acabou"]);
});

test("menu: o Tab fica dentro dele e o Esc fecha e devolve o foco", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(PAGINA);
  const resumo = page.locator(".cab-menu summary");
  await resumo.click();
  const menu = page.locator(".cab-menu");
  await expect(menu).toHaveAttribute("open", "");
  const links = await menu.locator("a").count();
  for (const tecla of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i <= links + 2; i++) {
      await page.keyboard.press(tecla);
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".cab-menu")))).toBe(true);
    }
  }
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(menu).not.toHaveAttribute("open", "");
  await expect(resumo).toBeFocused();
});

const posicao = (page: Page) => page.locator("[data-trilho]").evaluate((t) => Math.round(t.scrollLeft));
/** Espera a rolagem suave acabar. */
async function parada(page: Page): Promise<number> {
  let antes = -1;
  await expect
    .poll(async () => {
      const agora = await posicao(page);
      const igual = agora === antes;
      antes = agora;
      return igual;
    }, { intervals: [300] })
    .toBe(true);
  return antes;
}

test("destaques: giram sozinhos no celular e param no primeiro toque", async ({ page }) => {
  await page.clock.install();
  await page.goto(PAGINA);
  await expect(page.locator("[data-trilho] article")).toHaveCount(3);
  await page.clock.runFor(6500);
  await expect.poll(() => posicao(page)).toBeGreaterThan(100);
  await page.locator("#bolhas-t").dispatchEvent("pointerdown");
  const ficou = await parada(page);
  await page.clock.runFor(20_000);
  expect(await parada(page)).toBe(ficou);
});

test("destaques: com movimento reduzido não giram nunca", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await page.goto(PAGINA);
  await page.clock.runFor(30_000);
  expect(await parada(page)).toBe(0);
});

test("vídeo da loja: a capa entra no toque, e o rodapé com o nome dela cabe na tela", async ({ page }) => {
  await page.route("https://videos.loja-exemplo.com.br/**", (r) => r.fulfill({ contentType: "video/mp4", body: Buffer.alloc(32) }));
  await page.goto(PAGINA);
  const janela = page.getByRole("dialog", { name: "Como chegar" });
  await expect(page.locator("#v-loja video[poster]")).toHaveCount(0);
  await page.getByRole("button", { name: "Assistir: Como chegar" }).click();
  await expect(janela.locator("video")).toHaveAttribute("poster", /e2e-loja-4/);
  await expect(janela.getByText("Centro da cidade")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(janela).toBeHidden();
});

for (const antigo of [false, true]) {
  test(`janelas${antigo ? " em navegador sem popover" : ""}: o toque no escuro só fecha, e a de tamanhos abre de dentro da do vídeo e vende`, async ({ page }) => {
    // O iPhone até o iOS 16 e o Chrome até o 113 não conhecem o recurso: aqui ele chega com outro nome na página inteira.
    if (antigo) {
      await page.route(`**${PAGINA}`, async (rota) => {
        const resposta = await rota.fetch();
        await rota.fulfill({ response: resposta, body: (await resposta.text()).replaceAll("popover", "xpopover") });
      });
      // E o <dialog> deles não avisa sozinho que abriu e fechou, como o de hoje.
      await page.addInitScript(() => addEventListener("toggle", (e) => void (e.isTrusted && e.target instanceof HTMLDialogElement && e.stopImmediatePropagation()), true));
    }
    await page.addInitScript(() => {
      const tocou: string[] = [];
      Object.assign(window, { tocou });
      HTMLMediaElement.prototype.play = async () => void tocou.push("toca");
      HTMLMediaElement.prototype.pause = () => void tocou.push("para");
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(PAGINA);
    expect(await page.locator("[popover], [xpopover]").evaluateAll((js) => js.filter((j) => j.getClientRects().length).length)).toBe(0);

    const abre = page.getByRole("button", { name: "Assistir: Camiseta Listrada" });
    const video = page.getByRole("dialog", { name: "Vídeo: Camiseta Listrada" });
    await abre.scrollIntoViewIfNeeded();
    const link = (await page.locator(".cab a").filter({ visible: true }).first().boundingBox())!;
    const [x, y] = [link.x + link.width / 2, link.y + link.height / 2];
    expect(await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x!, y!)?.closest("a")), [x, y])).toBe(true);
    await abre.click();
    await expect(video.getByRole("button", { name: "Fechar vídeo" })).toBeFocused();
    // O navegador só avisa que abriu no quadro seguinte. Fechada antes, os dois avisos viram um, e o vídeo nem começa.
    const tocou = () => page.evaluate(() => (window as unknown as { tocou: string[] }).tocou);
    await expect.poll(tocou).toEqual(["toca"]);
    await page.mouse.click(x!, y!);
    await expect(video).toBeHidden();
    await expect(abre).toBeFocused();
    expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe(PAGINA);
    await expect.poll(tocou).toEqual(["toca", "para"]);

    await abre.click();
    // Arrastar a barra do vídeo e soltar fora não fecha.
    const barra = (await video.locator(".pbar").boundingBox())!;
    await page.mouse.move(barra.x + 8, barra.y + 8);
    await page.mouse.down();
    await page.mouse.move(x!, y!);
    await page.mouse.up();
    await expect(video).toBeVisible();
    await video.getByRole("button", { name: "Comprar" }).click();
    const janela = page.getByRole("dialog", { name: "Camiseta Listrada", exact: true });
    // A folga de dentro da caixa ainda é a janela.
    const caixa = (await janela.boundingBox())!;
    await page.mouse.click(caixa.x + 4, caixa.y + caixa.height / 2);
    await expect(janela).toBeVisible();
    await tamanho(janela, "M").getByRole("button", { name: /^(Adicionar|Escolher o tamanho de) / }).click();
    await expect(gaveta(page)).toContainText("Camiseta Listrada Tamanho M");
    await page.keyboard.press("Escape");
    for (const j of [gaveta(page), janela, video]) await expect(j).toBeHidden();

    // No celular o vídeo toma a tela inteira, a página de trás não rola, e a de tamanhos vai de margem a margem.
    await page.setViewportSize({ width: 390, height: 844 });
    await abre.click();
    expect(await video.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).toBe("hidden");
    await video.getByRole("button", { name: "Comprar" }).click();
    expect(await janela.boundingBox()).toMatchObject({ x: 12, width: 366 });
  });
}

test("navegador sem popover e sem <dialog>: nenhuma janela solta na página", async ({ page }) => {
  await page.addInitScript(() => void delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).showModal);
  await page.route(`**${PAGINA}`, async (rota) => {
    const resposta = await rota.fetch();
    // Sem a regra do estilo, que um navegador desses pode não ler, quem esconde é o script.
    await rota.fulfill({ response: resposta, body: (await resposta.text()).replace("[popover]:not([open]){display:none}", "").replaceAll("popover", "xpopover") });
  });
  await page.goto(PAGINA);
  await expect(page.getByRole("button", { name: "Assistir: Camiseta Listrada" })).toBeVisible();
  expect(new Set(await page.locator("[xpopover]").evaluateAll((js) => js.map((j) => j.getClientRects().length)))).toEqual(new Set([0]));
});

test("produto com tamanhos: o escolhido é o que vai no link; o esgotado pergunta quando volta", async ({ page }) => {
  await page.goto(PAGINA);
  await cartao(page, "Camiseta Listrada").getByRole("button", { name: "Comprar" }).click();
  const janela = tamanhos(page);
  await expect(janela).toBeVisible();
  await expect(tamanho(janela, "G").locator("[data-sacola-direto], [data-sacola-por]")).toHaveCount(0);
  const volta = tamanho(janela, "G").getByRole("link", { name: "Perguntar quando volta" });
  await expect(volta).toHaveAttribute("href", /^https:\/\/wa\.me\/5511900000001\?text=.*980003/);
  await expect(tamanho(janela, "M").locator("[data-sacola-direto]")).toHaveAttribute("href", new RegExp(`^https://${PAGAR}/r/TOKEN${M}:1\\?`));
  await tamanho(janela, "M").locator("[data-sacola-direto]").click();
  await page.waitForURL(`https://${PAGAR}/r/TOKEN${M}:1?**`);
});

test("sacola: abre com o foco preso, o frete visível, o tamanho escolhido no pagamento, e devolve o foco ao cartão", async ({ page }) => {
  await page.route("**/api/p/site/frete", (r) => r.fulfill({ json: { opcoes: [{ nome: "Correios", preco: 19.9, prazo: "5 dias" }, { nome: "Motoboy", preco: 30, prazo: "Entre 3 e 5 dias" }] } }));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(PAGINA);
  const abre = cartao(page, "Camiseta Listrada").getByRole("button", { name: /Escolher o tamanho/ });
  await abre.click();
  await tamanho(tamanhos(page), "M").getByRole("button", { name: /^(Adicionar|Escolher o tamanho de) / }).click();
  await expect(tamanhos(page)).toBeHidden();
  await expect(gaveta(page)).toContainText("Camiseta Listrada Tamanho M");
  await expect(gaveta(page).getByRole("link", { name: "Fechar o pedido" })).toHaveAttribute("href", new RegExp(`/r/TOKEN${M}:1\\?`));
  const frete = gaveta(page).locator("[data-sacola-frete]");
  await expect(frete).toBeVisible();
  await frete.getByLabel("Para onde vai a entrega?").fill("01001000");
  await frete.getByRole("button", { name: "Calcular" }).click();
  await expect(frete).toContainText("19,90");
  await expect(frete).toContainText("Entrega em 5 dias");
  // O texto livre sai como veio, e o campo tem o contorno fino na cor da borda.
  await expect(frete.locator(".gf-opcao small").last()).toHaveText("Entre 3 e 5 dias");
  const campoDoCep = frete.getByLabel("Para onde vai a entrega?");
  await campoDoCep.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(campoDoCep).toHaveCSS("outline-width", "2px");
  for (const tecla of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press(tecla);
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog.gs")))).toBe(true);
    }
  }
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
  expect(await gaveta(page).evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(gaveta(page)).toBeHidden();
  await expect(abre).toBeFocused();
});

test("sacola: um produto de prateleira entra e a gaveta soma os dois", async ({ page }) => {
  await page.goto(PAGINA);
  await cartao(page, "Short de Praia").getByRole("button", { name: /^(Adicionar|Escolher o tamanho de) / }).click();
  await gaveta(page).getByRole("button", { name: "Fechar a janela" }).click();
  await cartao(page, "Mochila Verde").getByRole("button", { name: /^(Adicionar|Escolher o tamanho de) / }).click();
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a0145 + frete");
  await expect(gaveta(page).getByRole("link", { name: "Fechar o pedido" })).toHaveAttribute("href", new RegExp(`TOKEN${SHORT}:1,TOKEN${MOCHILA}:1`));
});

test("sacola: mudar quantidade, cotar, escolher a entrega, ver o total e chegar ao pagamento", async ({ page }) => {
  const opcoes = [{ nome: "Econômica", preco: 20, prazo: "8 dias" }, { nome: "Expressa", preco: 35.5, prazo: "1 dia útil" }];
  await page.route("**/api/p/site/frete", (r) => r.fulfill({ json: { opcoes } }));
  await page.goto(PAGINA);
  await cartao(page, "Short de Praia").getByRole("button", { name: /^(Adicionar|Escolher o tamanho de) / }).click();
  const g = gaveta(page);
  await expect(linhaDe(page, "Produtos")).toHaveText("R$\u00a055");
  await expect(linhaDe(page, "Entrega")).toHaveText("informe o CEP");
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a055 + frete");
  // Deu certo: o recado fica para o leitor de tela, sem ocupar lugar.
  await expect(g.locator(".gs-aviso")).toHaveText("Produto adicionado.");
  expect((await g.locator(".gs-aviso").boundingBox())!.width).toBeLessThanOrEqual(1);
  await g.getByRole("button", { name: "Aumentar Short de Praia" }).click();
  await expect(g.getByRole("button", { name: "Aumentar Short de Praia" })).toBeFocused();
  await expect(linhaDe(page, "Produtos")).toHaveText("R$\u00a0110");
  await expect(g.locator(".gs-nome small")).toHaveText("R$\u00a055 cada");

  const cep = g.getByLabel("Para onde vai a entrega?");
  await cep.fill("01001000");
  await g.getByRole("button", { name: "Calcular" }).click();
  await expect(g.getByRole("radio", { name: /Econômica/ })).toBeChecked();
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a0130");
  await expect(g.locator(".gf-opcao small")).toHaveText(["Entrega em 8 dias", "Entrega em 1 dia útil"]);
  await g.getByRole("radio", { name: /Expressa/ }).check();
  await expect(linhaDe(page, "Entrega")).toHaveText("R$\u00a035,50");
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a0145,50");
  await expect(g.locator("p.gs-sr[aria-live]")).toHaveText("Total: R$\u00a0145,50 (Expressa)");

  // CEP trocado e não enviado: a entrega de antes não vale mais.
  await cep.fill("0200");
  await expect(g.getByRole("radio")).toHaveCount(0);
  await expect(linhaDe(page, "Entrega")).toHaveText("informe o CEP");
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a0110 + frete");

  await g.getByRole("link", { name: "Fechar o pedido" }).click();
  await page.waitForURL(`https://${PAGAR}/r/TOKEN${SHORT}:2?**`);
});

test("sacola vazia: o texto da loja, sem contas nem frete", async ({ page }) => {
  await page.goto(PAGINA);
  await page.getByRole("button", { name: "Abrir o pedido" }).click();
  const g = gaveta(page);
  await expect(g).toContainText("Nada por aqui ainda.");
  await expect(g.locator(".gs-pe")).toBeHidden();
  await expect(g.locator("[data-sacola-frete]")).toBeHidden();
  await expect(g.getByRole("button", { name: "Fechar a janela" })).toBeVisible();
});

const OPCOES = [{ nome: "Econômica", preco: 20, prazo: "8 dias" }, { nome: "Expressa", preco: 35.5, prazo: null }];
const naTela = (alvo: Locator) =>
  alvo.evaluate((e) => {
    const r = e.getBoundingClientRect();
    const em = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return em !== null && e.contains(em);
  });

test("sacola: o frete que responde antes da conferência ganha as opções quando ela chega", async ({ page }) => {
  await page.route("**/api/p/site/frete", (r) => r.fulfill({ json: { opcoes: OPCOES } }));
  await page.goto(PAGINA);
  await cartao(page, "Short de Praia").getByRole("button", { name: /^(Adicionar|Escolher o tamanho de) / }).click();
  const g = gaveta(page);
  await expect(linhaDe(page, "Produtos")).toHaveText("R$\u00a055");
  await g.getByRole("button", { name: "Fechar a janela" }).click();
  let soltar = () => {};
  const preso = new Promise<void>((ok) => (soltar = ok));
  await page.route("**/api/p/site/sacola", async (r) => {
    await preso;
    await r.continue();
  });
  await page.getByRole("button", { name: "Abrir o pedido" }).click();
  // O frete aparece na gaveta só depois de uma conferência; o CEP que já está nela pode ser enviado de novo.
  await g.locator("[data-sacola-frete]").evaluate((e: HTMLElement) => (e.hidden = false));
  await g.getByLabel("Para onde vai a entrega?").fill("01001000");
  await g.getByRole("button", { name: "Calcular" }).click();
  await expect(g.locator(".gf-resultado li")).toHaveCount(2);
  soltar();
  await expect(g.getByRole("radio")).toHaveCount(2);
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a075");
});

test("sacola em tela baixa: preço que mudou fica à vista e refaz o frete; o teclado não para atrás das contas", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  let consultas = 0;
  await page.route("**/api/p/site/frete", (r) => {
    consultas++;
    return r.fulfill({ json: { opcoes: OPCOES } });
  });
  await page.goto(PAGINA);
  const g = gaveta(page);
  for (const nome of ["Short de Praia", "Mochila Verde"]) {
    await cartao(page, nome).getByRole("button", { name: /^(Adicionar|Escolher o tamanho de) / }).click();
    await expect(g.locator(".gs-itens")).toContainText(nome);
    if (nome === "Short de Praia") await g.getByRole("button", { name: "Fechar a janela" }).click();
  }
  await g.getByLabel("Para onde vai a entrega?").fill("01001000");
  await g.getByRole("button", { name: "Calcular" }).click();
  await expect(g.getByRole("radio")).toHaveCount(2);

  await g.locator("h2").focus();
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press("Tab");
    const foco = page.locator("dialog.gs :focus");
    expect(await naTela(foco), await foco.evaluate((e) => e.outerHTML.slice(0, 80))).toBe(true);
  }

  await g.evaluate((d) => (d.scrollTop = d.scrollHeight));
  await page.route("**/api/p/site/sacola", async (r) => {
    const res = await r.fetch();
    const json = (await res.json()) as { itens: { preco: number }[]; total: number; pagamentos: { total: number }[] };
    json.itens[0]!.preco += 5;
    json.total += 5;
    json.pagamentos[0]!.total += 5;
    await r.fulfill({ response: res, json });
  });
  const antes = consultas;
  await g.getByRole("link", { name: "Fechar o pedido" }).click();
  await expect(g.locator(".gs-aviso")).toContainText("o preço mudou");
  expect(await naTela(g.locator(".gs-aviso"))).toBe(true);
  expect(await naTela(g.getByRole("button", { name: "Fechar a janela" }))).toBe(true);
  await expect.poll(() => consultas).toBe(antes + 1);
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a0170");
});

const RETIRADA = { nome: "Retirar na loja", preco: 0, prazo: "3 dias", retirada: true };

test("sacola: a retirada é a primeira da lista, a marcada é a primeira entrega, e escolher cada uma muda o total", async ({ page }) => {
  await page.route("**/api/p/site/frete", (r) => r.fulfill({ json: { opcoes: [...OPCOES, RETIRADA] } }));
  await page.goto(PAGINA);
  await cartao(page, "Short de Praia").getByRole("button", { name: /^(Adicionar|Escolher o tamanho de) / }).click();
  const g = gaveta(page);
  await g.getByLabel("Para onde vai a entrega?").fill("01001000");
  await g.getByRole("button", { name: "Calcular" }).click();
  const radios = g.getByRole("radio");
  await expect(radios).toHaveCount(3);
  await expect(g.locator(".gf-opcao").first()).toContainText("Retirar na loja");
  // O prazo dela sai como a loja escreveu.
  await expect(g.locator(".gf-opcao").first().locator("small")).toHaveText("3 dias");
  await expect(radios.nth(1)).toBeChecked();
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a075");
  await radios.first().check();
  await expect(linhaDe(page, "Entrega")).toHaveText("Grátis");
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a055");
  await radios.last().check();
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a090,50");
});

test("sacola: só a retirada, nada vem marcado e a frase diz onde o frete aparece", async ({ page }) => {
  let consultas = 0;
  await page.route("**/api/p/site/frete", (r) => {
    consultas++;
    return r.fulfill({ json: { opcoes: [RETIRADA] } });
  });
  await page.goto(PAGINA);
  await cartao(page, "Short de Praia").getByRole("button", { name: /^(Adicionar|Escolher o tamanho de) / }).click();
  const g = gaveta(page);
  await g.getByLabel("Para onde vai a entrega?").fill("01001000");
  await g.getByRole("button", { name: "Calcular" }).click();
  await expect(g.getByRole("radio")).toHaveCount(1);
  await expect(g.getByRole("radio")).not.toBeChecked();
  const frase = g.locator(".gf-so");
  await expect(frase).toHaveText("O frete para o seu endereço aparece no pagamento. Retirar na loja é grátis.");
  await expect(frase).toBeVisible();
  await expect(g.locator(".gs-sr[aria-live]").filter({ hasText: "Retirar na loja é grátis." })).toHaveCount(1);
  await expect(g.locator(".gf-resultado p")).toBeHidden();
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a055 + frete");
  await g.getByRole("radio").check();
  await expect(linhaDe(page, "Entrega")).toHaveText("Grátis");
  await expect(linhaDe(page, "Total")).toHaveText("R$\u00a055");
  // Sem entrega pode ter sido uma cotação que falhou: a próxima conferência pergunta de novo.
  const antes = consultas;
  await g.getByRole("button", { name: "Fechar a janela" }).click();
  await page.getByRole("button", { name: "Abrir o pedido" }).click();
  await expect.poll(() => consultas).toBeGreaterThan(antes);
});
