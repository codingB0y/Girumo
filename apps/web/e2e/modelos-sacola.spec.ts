import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { lerPacote, type Pacote } from "../src/lib/jornada/pacote";
import { montarContexto } from "../src/lib/modelos/contexto";
import { lerMarca } from "../src/lib/modelos/marca";
import { renderPagina } from "../src/lib/modelos/render";
import { conferirSacola, esquemaDoPedido } from "../src/lib/modelos/sacola/conferir";
import { modeloDaSacola } from "../src/lib/modelos/teste/modelo-da-sacola";
import { buildCsp } from "../src/lib/security/csp";
import type { ItemDoCarrinho } from "../src/lib/stores/store-products";

/**
 * A sacola das páginas-modelo no navegador de verdade (Jornada, M9a), sem banco e sem servidor: o Playwright serve a
 * página (com a CSP dela), a etiqueta, a conferência e a Yampi. Nada sai para a internet. A rota de verdade, com banco,
 * está em `modelos-sacola-banco.spec.ts`. Dado todo inventado.
 */

const GIRUMO = "https://www.girumo.com.br";
const PAGAR = "pagar.loja-exemplo.com.br";
const PAGINA = `${GIRUMO}/s/loja-a/loja`;
const CHAVE_A = "girumo_sacola_aaaaaaaa";
const CHAVE_B = "girumo_sacola_bbbbbbbb";
const NONCE = "bm9uY2UtZG8tdGVzdGUtMTIz";
const PUBLICO = resolve(__dirname, "../public");

const item = (sku: string, nome: string, o: Partial<ItemDoCarrinho> = {}): ItemDoCarrinho => ({
  sku, nome, foto: null, preco: 50, precoPromocional: null, estoque: 10, checkoutHost: PAGAR, checkoutToken: `TOKEN00${sku}`,
  peso: null, altura: null, largura: null, comprimento: null, ...o,
});

class Loja {
  tabela = [item("101", "Conjunto Azul"), item("102", "Vestido Verde", { preco: 80, precoPromocional: 60 }), item("103", "Boné", { checkoutHost: "outro.loja-exemplo.com.br" })];
  jornada = true;
  /** Resposta no lugar da conferência. */
  falha: number | null = null;
  espera = 0;
  esperaDaYampi = 0;
  pedidos: unknown[] = [];
  pacotes: Pacote[] = [];
  pagamentos: string[] = [];
  erros: string[] = [];

  eventos = () => this.pacotes.flatMap((p) => p.e).filter((e) => ["sacola", "checkout"].includes(e.t)).map((e) => [e.t, e.r]);
  de = (sku: string) => this.tabela.find((i) => i.sku === sku)!;

  html(url: string, sacola: string): string {
    const links = Object.fromEntries(
      this.tabela.flatMap((i) => conferirSacola([{ sku: i.sku, quantidade: 1 }], this.tabela, url).pagamentos.map((p) => [i.sku, p.url])),
    );
    const contexto = montarContexto({
      modelo: modeloDaSacola, modo: "publica", conteudo: { produtos: this.tabela.map((i) => i.sku), direto: ["101"] }, marca: lerMarca({ nome: "Loja Exemplo" }),
      lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [], venda: { sacola, links },
      produtos: this.tabela.map((i) => ({
        sku: i.sku, produto: i.sku, nome: i.nome, slug: `p-${i.sku}`, preco: i.preco, precoPromocional: i.precoPromocional, temEstoque: i.estoque !== 0, fotos: [], categoria: null,
        vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null },
      })),
    });
    return renderPagina(
      {
        modelo: modeloDaSacola, contexto, busca: { titulo: "Loja Exemplo", descricao: "", imagem: null, indexar: false, canonica: null },
        medidor: this.jornada ? { chave: "gs_0123456789abcdef" } : null, rastreio: { pixel: null, ga4: null },
      },
      { modo: "publica", nonce: NONCE },
    );
  }

  async ligar(context: BrowserContext): Promise<void> {
    await context.exposeBinding("__beacon", (_f, corpo: string) => {
      const lido = lerPacote(corpo);
      if (lido.ok) this.pacotes.push(lido.pacote);
      else this.erros.push(`pacote recusado: ${corpo}`);
    });
    await context.addInitScript(() => {
      const w = window as unknown as { __beacon(c: string): Promise<void> };
      Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: (_u: string, c: string) => (void w.__beacon(c), true) });
    });
    context.on("page", (p) => {
      p.on("pageerror", (e) => this.erros.push(e.message));
      p.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && this.erros.push(m.text()));
    });
    await context.route("**/*", async (rota) => {
      const pedido = rota.request();
      const u = new URL(pedido.url());
      if (u.hostname.endsWith("loja-exemplo.com.br")) {
        this.pagamentos.push(pedido.url());
        if (this.esperaDaYampi) await new Promise((r) => setTimeout(r, this.esperaDaYampi));
        return rota.fulfill({ contentType: "text/html", body: "<!doctype html><title>Pagamento</title><h1>Pagamento</h1>" }).catch(() => undefined);
      }
      if (u.pathname === "/j/t.js") return rota.fulfill({ contentType: "application/javascript", body: readFileSync(`${PUBLICO}/j/t.js`, "utf8") });
      if (u.pathname.startsWith("/api/p/j/c/")) {
        return rota.fulfill({ json: { ligado: true, loja: "aaaaaaaa", dominios: ["www.girumo.com.br"], aviso: null, forms: [], checkout: [PAGAR] } });
      }
      if (u.pathname === "/api/p/site/sacola") {
        const lido = esquemaDoPedido.safeParse(pedido.postDataJSON());
        if (!lido.success) {
          this.erros.push("pedido fora do contrato");
          return rota.fulfill({ status: 400, json: { error: "corpo" } });
        }
        this.pedidos.push(lido.data);
        if (this.espera) await new Promise((r) => setTimeout(r, this.espera));
        const r = this.falha ? { status: this.falha, json: { error: "indisponivel" } } : { json: conferirSacola(lido.data.itens, this.tabela, lido.data.pagina) };
        return rota.fulfill(r).catch(() => undefined);
      }
      if (u.pathname.startsWith("/s/")) {
        return rota.fulfill({
          contentType: "text/html; charset=utf-8",
          headers: { "content-security-policy": buildCsp("site", NONCE, false) },
          body: this.html(u.origin + u.pathname, u.pathname.startsWith("/s/loja-b") ? CHAVE_B : CHAVE_A),
        });
      }
      return rota.fulfill({ status: 204 });
    });
  }
}

const gaveta = (page: Page) => page.getByRole("dialog", { name: "Sua sacola" });
const comprar = (page: Page, nome: string) => page.locator("article", { has: page.getByRole("heading", { name: nome, exact: true }) }).locator("a");
const pagar = (page: Page) => gaveta(page).getByRole("link", { name: /pagamento|Pagar/ });
const guardada = (page: Page, chave = CHAVE_A) => page.evaluate((c) => localStorage.getItem(c), chave);
const ligada = (page: Page) =>
  expect.poll(() => page.evaluate(() => (window as unknown as { Girumo?: { visita(): string } }).Girumo?.visita() ?? "")).not.toBe("");

let loja: Loja;
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ context }) => {
  loja = new Loja();
  await loja.ligar(context);
});
test.afterEach(() => expect(loja.erros).toEqual([]));

test("comprar põe na sacola, soma, tira e guarda só SKU e quantidade", async ({ page }) => {
  await page.goto(PAGINA);
  await comprar(page, "Conjunto Azul").click();
  await expect(gaveta(page)).toContainText("Produto na sacola.");
  await expect(gaveta(page)).toContainText("Conjunto Azul");
  await gaveta(page).getByRole("button", { name: "Aumentar Conjunto Azul" }).click();
  await gaveta(page).getByRole("button", { name: "Aumentar Conjunto Azul" }).click();
  await expect(gaveta(page).locator(".gs-total")).toContainText("150,00");
  await expect(gaveta(page).getByRole("button", { name: "Aumentar Conjunto Azul" })).toBeFocused();
  expect(await guardada(page)).toBe("1|101:3");
  await page.reload();
  await expect(page.locator("[data-sacola-conta]")).toHaveText("3");
  await page.getByRole("button", { name: /^Sacola/ }).click();
  await expect(gaveta(page).locator(".gs-total")).toContainText("150,00");
  await gaveta(page).getByRole("button", { name: "Tirar Conjunto Azul" }).click();
  await expect(gaveta(page)).toContainText("Sua sacola está vazia.");
  await expect(gaveta(page).getByRole("status")).toHaveText("Conjunto Azul saiu da sacola.");
  expect(await guardada(page)).toBe("1|");
});

test("pagar: a Yampi recebe os itens, a página e o visitante; sacola e checkout contam uma vez cada", async ({ page }) => {
  await page.goto(PAGINA);
  await ligada(page);
  await comprar(page, "Conjunto Azul").click();
  await expect(pagar(page)).toBeVisible();
  await gaveta(page).getByRole("button", { name: "Fechar a sacola" }).click();
  await comprar(page, "Vestido Verde").click();
  await expect(pagar(page)).toHaveAttribute("href", /TOKEN00101:1,TOKEN00102:1/);
  const visitante = (await page.evaluate(() => (window as unknown as { Girumo: { visita(): string } }).Girumo.visita())).split(".")[0];
  // O Playwright perde o último envio de quem sai: solta a fila no clique, e a Yampi demora o bastante para ele chegar.
  loja.esperaDaYampi = 500;
  await page.evaluate(() => window.addEventListener("click", () => setTimeout(() => window.dispatchEvent(new Event("pagehide")), 0)));
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`);
  expect(loja.pagamentos).toHaveLength(1);
  const u = new URL(loja.pagamentos[0]);
  expect(u.pathname).toBe("/r/TOKEN00101:1,TOKEN00102:1");
  expect(u.searchParams.get("metadata[pagina]")).toBe(PAGINA);
  expect(u.searchParams.get("metadata[gj]")).toBe(visitante);
  expect(loja.eventos()).toEqual([["sacola", "101"], ["sacola", "102"], ["checkout", "101"]]);
  await page.goBack();
  await expect(page.locator("[data-sacola-conta]")).toHaveText("2");
});

test("compra direta: o link leva a quantidade da ficha e o visitante, sem passar pela sacola", async ({ page }) => {
  await page.goto(PAGINA);
  await ligada(page);
  await page.getByLabel("Quantidade").fill("4");
  loja.esperaDaYampi = 500;
  await page.evaluate(() => window.addEventListener("click", () => setTimeout(() => window.dispatchEvent(new Event("pagehide")), 0)));
  await comprar(page, "Direto: Conjunto Azul").click();
  await page.waitForURL(`https://${PAGAR}/**`);
  expect(loja.pagamentos[0]).toMatch(/\/r\/TOKEN00101:4\?metadata\[pagina\]=.+&metadata\[gj\]=\w{26}$/);
  expect(loja.eventos()).toEqual([["checkout", "101"]]);
  expect(loja.pedidos).toEqual([]);
});

test("loja com a Jornada desligada vende igual, sem o visitante no link", async ({ page }) => {
  loja.jornada = false;
  await page.goto(PAGINA);
  await comprar(page, "Conjunto Azul").click();
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`);
  expect(loja.pagamentos[0]).toMatch(/\/r\/TOKEN00101:1\?metadata\[pagina\]=/);
  expect(loja.pagamentos[0]).not.toContain("gj");
  expect(loja.pacotes).toEqual([]);
});

test("preço que mudou: dito ao abrir e antes de pagar, e só segue no segundo toque", async ({ page }) => {
  await page.goto(PAGINA);
  loja.de("101").preco = 55;
  await comprar(page, "Conjunto Azul").click();
  await expect(gaveta(page).getByRole("status")).toContainText(/o preço mudou de R\$\s50,00 para R\$\s55,00/);
  loja.de("101").preco = 70;
  await pagar(page).click();
  await expect(gaveta(page).getByRole("status")).toContainText(/R\$\s55,00 para R\$\s70,00/);
  await expect(gaveta(page).locator(".gs-total")).toContainText("70,00");
  expect(loja.pagamentos).toEqual([]);
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`);
});

test("estoque: acabou entre abrir e pagar, e quantidade maior que a que existe", async ({ page }) => {
  await page.goto(PAGINA);
  loja.de("102").estoque = 2;
  await comprar(page, "Conjunto Azul").click();
  await expect(pagar(page)).toBeVisible();
  await gaveta(page).getByRole("button", { name: "Fechar a sacola" }).click();
  await comprar(page, "Vestido Verde").click();
  const mais = gaveta(page).getByRole("button", { name: "Aumentar Vestido Verde" });
  await mais.click();
  await mais.click();
  await expect(gaveta(page).getByRole("status")).toContainText("Vestido Verde: só temos 2 peças.");
  expect(await guardada(page)).toBe("1|101:1,102:2");
  loja.de("101").estoque = 0;
  await pagar(page).click();
  await expect(gaveta(page).getByRole("status")).toContainText("Conjunto Azul: acabou e saiu da sacola.");
  expect(loja.pagamentos).toEqual([]);
  expect(await guardada(page)).toBe("1|102:2");
  await expect(pagar(page)).toHaveAttribute("href", /\/r\/TOKEN00102:2\?/);
});

test("produto que saiu do catálogo some com aviso, sem dizer qual", async ({ page }) => {
  await page.goto(PAGINA);
  await page.evaluate((c) => localStorage.setItem(c, "1|101:1,999:1"), CHAVE_A);
  await page.getByRole("button", { name: /^Sacola/ }).click();
  await expect(gaveta(page).getByRole("status")).toHaveText("Um produto saiu do catálogo e foi tirado da sacola.");
  expect(await guardada(page)).toBe("1|101:1");
});

test("armazenamento adulterado ou de outra versão: sacola vazia, e o preço de lá não existe", async ({ page }) => {
  await page.goto(PAGINA);
  for (const v of ["1|101:2:0.01", '[{"sku":"101","preco":0.01}]', "0|101:1", "1|101:5000", "<img src=x>"]) {
    await page.evaluate(([c, x]) => localStorage.setItem(c, x), [CHAVE_A, v]);
    await page.reload();
    await expect(page.locator("[data-sacola-conta]")).toBeHidden();
  }
  await comprar(page, "Conjunto Azul").click();
  await expect(gaveta(page).locator(".gs-total")).toContainText("50,00");
});

test("duas lojas no host da Girumo: cada uma com a sua sacola", async ({ page }) => {
  await page.goto(PAGINA);
  await comprar(page, "Conjunto Azul").click();
  await expect(pagar(page)).toBeVisible();
  await page.goto(`${GIRUMO}/s/loja-b/loja`);
  await expect(page.locator("[data-sacola-conta]")).toBeHidden();
  await comprar(page, "Vestido Verde").click();
  await expect(pagar(page)).toBeVisible();
  expect([await guardada(page), await guardada(page, CHAVE_B)]).toEqual(["1|101:1", "1|102:1"]);
});

test("duas abas mostram a mesma sacola", async ({ page, context }) => {
  await page.goto(PAGINA);
  const outra = await context.newPage();
  await outra.goto(PAGINA);
  await outra.getByRole("button", { name: /^Sacola/ }).click();
  await comprar(page, "Conjunto Azul").click();
  await expect(outra.locator("[data-sacola-conta]")).toHaveText("1");
  await expect(gaveta(outra)).toContainText("Conjunto Azul");
  await gaveta(outra).getByRole("button", { name: "Tirar Conjunto Azul" }).click();
  await expect(gaveta(page)).toContainText("Sua sacola está vazia.");
});

test("localStorage bloqueado: vale até fechar a página, sem erro na tela", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("negado", "SecurityError"); } }));
  await page.goto(PAGINA);
  await comprar(page, "Conjunto Azul").click();
  await expect(pagar(page)).toBeVisible();
  await gaveta(page).getByRole("button", { name: "Fechar a sacola" }).click();
  await comprar(page, "Vestido Verde").click();
  await expect(gaveta(page).locator(".gs-total")).toContainText("110,00");
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`);
});

test("hosts de pagamento diferentes: dois pagamentos ditos na gaveta", async ({ page }) => {
  await page.goto(PAGINA);
  await page.evaluate((c) => localStorage.setItem(c, "1|101:1,103:2"), CHAVE_A);
  await page.getByRole("button", { name: /^Sacola/ }).click();
  await expect(gaveta(page)).toContainText("Esta compra tem 2 pagamentos separados.");
  await expect(pagar(page)).toHaveCount(2);
  await gaveta(page).getByRole("link", { name: /Pagar 2 de 2/ }).click();
  await page.waitForURL("https://outro.loja-exemplo.com.br/**");
  expect(new URL(loja.pagamentos[0]).pathname).toBe("/r/TOKEN00103:2");
});

test("servidor fora: ao abrir oferece tentar de novo; antes de pagar, o último link conferido segue", async ({ page }) => {
  await page.goto(PAGINA);
  loja.falha = 503;
  await comprar(page, "Conjunto Azul").click();
  await expect(gaveta(page)).toContainText("Não conseguimos abrir sua sacola agora.");
  loja.falha = null;
  await gaveta(page).getByRole("button", { name: "Tentar de novo" }).click();
  await expect(pagar(page)).toBeVisible();
  loja.falha = 429;
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`);
});

test("sem JavaScript, Comprar leva direto ao pagamento com um item", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
  await loja.ligar(context);
  const page = await context.newPage();
  await page.goto(PAGINA);
  await expect(page.locator("[data-sacola-abrir]")).toBeHidden();
  await comprar(page, "Conjunto Azul").click();
  await page.waitForURL(`https://${PAGAR}/r/TOKEN00101:1?**`);
  await context.close();
});

test("teclado: foco preso, Esc fecha e devolve o foco, espaço aciona o Comprar", async ({ page }) => {
  await page.goto(PAGINA);
  await comprar(page, "Conjunto Azul").focus();
  await page.keyboard.press("Space");
  await expect(pagar(page)).toBeVisible();
  const dentro = () => page.evaluate(() => Boolean(document.activeElement?.closest("dialog")));
  for (const tecla of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press(tecla);
      expect(await dentro()).toBe(true);
    }
  }
  await page.keyboard.press("Escape");
  await expect(gaveta(page)).toBeHidden();
  await expect(comprar(page, "Conjunto Azul")).toBeFocused();
  // O `close` da gaveta chega logo depois de ela sumir.
  await expect(page.locator("[data-acao]")).toHaveCount(0);
});

test("toque duplo no Comprar põe um só e não fecha a gaveta", async ({ page }) => {
  await page.goto(PAGINA);
  await comprar(page, "Conjunto Azul").dblclick();
  await expect(pagar(page)).toBeVisible();
  expect(await guardada(page)).toBe("1|101:1");
});

/** Abre com 1 Conjunto Azul e 1 Vestido Verde, já conferidos. */
async function abrirComDois(page: Page): Promise<void> {
  await page.goto(PAGINA);
  await page.evaluate((c) => localStorage.setItem(c, "1|101:1,102:1"), CHAVE_A);
  await page.getByRole("button", { name: /^Sacola/ }).click();
  await expect(pagar(page)).toBeVisible();
}

test("tirar e pagar logo, com rede lenta: a linha some na hora e o pagamento leva só o que ficou", async ({ page }) => {
  await abrirComDois(page);
  loja.espera = 700;
  await gaveta(page).getByRole("button", { name: "Tirar Vestido Verde" }).click();
  await expect(gaveta(page).locator(".gs-total")).toContainText("50,00", { timeout: 300 });
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`);
  expect(new URL(loja.pagamentos[0]).pathname).toBe("/r/TOKEN00101:1");
});

test("servidor fora ao mudar a quantidade: a gaveta e o link acompanham, e dá para pagar", async ({ page }) => {
  await abrirComDois(page);
  loja.falha = 503;
  await gaveta(page).getByRole("button", { name: "Tirar Vestido Verde" }).click();
  const mais = gaveta(page).getByRole("button", { name: "Aumentar Conjunto Azul" });
  await mais.click();
  await mais.click();
  await gaveta(page).getByRole("button", { name: "Diminuir Conjunto Azul" }).click();
  await expect(gaveta(page).locator(".gs-total")).toContainText("100,00");
  await expect(gaveta(page)).not.toContainText("Vestido Verde:");
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`);
  expect(new URL(loja.pagamentos[0]).pathname).toBe("/r/TOKEN00101:2");
});

test("outra aba mudou a sacola e esta ainda não viu: pagar mostra antes de seguir", async ({ page }) => {
  await abrirComDois(page);
  // Na mesma aba o navegador não avisa: é a janela entre a gravação da outra e o aviso.
  await page.evaluate((c) => localStorage.setItem(c, "1|101:4"), CHAVE_A);
  await pagar(page).click();
  await expect(gaveta(page).getByRole("status")).toHaveText("Sua sacola mudou. Confira e toque de novo.");
  await expect(gaveta(page).locator(".gs-total")).toContainText("200,00");
  expect(loja.pagamentos).toEqual([]);
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`);
});

test("Yampi demorando e a pessoa tocando de novo: um pagamento, um checkout", async ({ page }) => {
  await page.goto(PAGINA);
  await ligada(page);
  await comprar(page, "Conjunto Azul").click();
  await expect(pagar(page)).toBeVisible();
  loja.esperaDaYampi = 2500;
  await page.evaluate(() => {
    const a = () => document.querySelector<HTMLElement>("[data-acao=pagar]")?.click();
    a();
    for (const ms of [250, 700, 1400]) setTimeout(a, ms);
    setTimeout(() => window.dispatchEvent(new Event("pagehide")), 1800);
  });
  await page.waitForURL(`https://${PAGAR}/**`);
  expect(loja.pagamentos).toHaveLength(1);
  expect(loja.eventos().filter(([t]) => t === "checkout")).toEqual([["checkout", "101"]]);
});

test("fechar durante a conferência, reabrir e pagar: o segundo toque vale", async ({ page }) => {
  await abrirComDois(page);
  loja.espera = 1200;
  await pagar(page).click();
  await page.keyboard.press("Escape");
  loja.espera = 0;
  await page.getByRole("button", { name: /^Sacola/ }).click();
  await expect(pagar(page)).toBeVisible();
  loja.espera = 1500;
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`);
  expect(loja.pagamentos).toHaveLength(1);
});

test("servidor fora ao pôr o primeiro produto: dá para pagar só ele", async ({ page }) => {
  await page.goto(PAGINA);
  loja.falha = 429;
  await comprar(page, "Conjunto Azul").click();
  await gaveta(page).getByRole("link", { name: "Pagar só este produto agora" }).click();
  await page.waitForURL(`https://${PAGAR}/r/TOKEN00101:1?**`);
});

test("navegador sem <dialog>: fechada não cobre a página, abre, prende o Tab e fecha com Esc", async ({ page }) => {
  await page.addInitScript(() => {
    for (const nome of ["showModal", "close", "open"]) delete (HTMLDialogElement.prototype as unknown as Record<string, unknown>)[nome];
  });
  await page.goto(PAGINA);
  // Sem a folha do navegador, quem esconde a gaveta fechada é a nossa.
  expect(await page.evaluate(() => [...document.styleSheets].some((f) => [...f.cssRules].some((r) => /\.gs:not\(\[open\]\) \{ display: none/.test(r.cssText))))).toBe(true);
  await comprar(page, "Conjunto Azul").click();
  await expect(pagar(page)).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog")))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(gaveta(page)).toBeHidden();
  await expect(comprar(page, "Conjunto Azul")).toBeFocused();
});

for (const largura of [360, 390, 768, 1280]) {
  test(`gaveta em ${largura}px: sem corte, alvos de 44 px`, async ({ page }, info) => {
    await page.setViewportSize({ width: largura, height: 740 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    loja.de("101").nome = "Conjunto Infantil de Inverno Moletom Peluciado Azul Marinho - Tamanho 10";
    loja.de("101").preco = 12345.67;
    await page.goto(PAGINA);
    await page.evaluate((c) => localStorage.setItem(c, "1|101:99,102:1"), CHAVE_A);
    loja.de("101").estoque = null;
    await page.getByRole("button", { name: /^Sacola/ }).click();
    await expect(pagar(page)).toBeVisible();
    const medidas = await gaveta(page).evaluate((d) => ({
      sobra: d.scrollWidth - d.clientWidth,
      fora: [...d.querySelectorAll("*")].filter((e) => e.getClientRects().length).filter((e) => e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < d.getBoundingClientRect().left - 1).map((e) => e.outerHTML),
      pequenos: [...d.querySelectorAll("button,a")].filter((e) => e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44).length,
      animacao: getComputedStyle(d).animationName,
    }));
    expect(medidas).toEqual({ sobra: 0, fora: [], pequenos: 0, animacao: "none" });
    await page.screenshot({ path: info.outputPath(`gaveta-${largura}.png`) });
  });
}
