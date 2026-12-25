import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";

import { lerPacote, type Pacote } from "../src/lib/jornada/pacote";
import { modeloCatalogo } from "../src/lib/modelos/catalogo";
import { modeloLoja } from "../src/lib/modelos/loja";
import { montarContexto } from "../src/lib/modelos/contexto";
import { modeloProduto } from "../src/lib/modelos/produto";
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
  direto = ["101"];
  /** Resposta no lugar da conferência. */
  falha: number | null = null;
  espera = 0;
  esperaDaYampi = 0;
  pedidos: unknown[] = [];
  opcoes: { nome: string; preco: number; prazo: string | null }[] = [{ nome: "Entrega econômica", preco: 19.9, prazo: "7 dias" }, { nome: "Entrega rápida", preco: 32.5, prazo: null }];
  falhaDoFrete: number | null = null;
  /** Uma espera por consulta de frete, na ordem. */
  esperasDoFrete: number[] = [];
  fretes: { pagina: string; cep: string; itens: { sku: string; quantidade: number }[] }[] = [];
  /** Tudo o que saiu do navegador, fora o corpo da consulta de frete. */
  saidas: string[] = [];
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
      modelo: modeloDaSacola, modo: "publica", conteudo: { produtos: this.tabela.map((i) => i.sku), direto: this.direto }, marca: lerMarca({ nome: "Loja Exemplo" }),
      lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [], venda: { sacola, links },
      produtos: this.tabela.map((i) => ({
        sku: i.sku, produto: i.sku, nome: i.nome, slug: `p-${i.sku}`, preco: i.preco, precoPromocional: i.precoPromocional, temEstoque: i.estoque !== 0, fotos: [], categoria: null,
        vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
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
      const doFrete = u.pathname === "/api/p/site/frete";
      this.saidas.push(`${pedido.url()} ${JSON.stringify(pedido.headers())} ${doFrete ? "" : (pedido.postData() ?? "")}`);
      if (doFrete) {
        const corpo = pedido.postDataJSON();
        this.fretes.push(corpo);
        const opcoes = this.opcoes.map((o) => ({ ...o, preco: o.preco && o.preco * corpo.itens.reduce((n: number, i: { quantidade: number }) => n + i.quantidade, 0) }));
        const espera = this.esperasDoFrete.shift();
        if (espera) await new Promise((r) => setTimeout(r, espera));
        return rota.fulfill(this.falhaDoFrete ? { status: this.falhaDoFrete, json: { error: "limite" } } : { json: { opcoes } }).catch(() => undefined);
      }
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
  await expect(gaveta(page)).toContainText("Produto adicionado.");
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
  await expect(gaveta(page)).toContainText("Seu pedido está vazio.");
  await expect(gaveta(page).getByRole("status")).toHaveText("Conjunto Azul saiu do pedido.");
  expect(await guardada(page)).toBe("1|");
});

test("pagar: a Yampi recebe os itens, a página e o visitante; sacola e checkout contam uma vez cada", async ({ page }) => {
  await page.goto(PAGINA);
  await ligada(page);
  await comprar(page, "Conjunto Azul").click();
  await expect(pagar(page)).toBeVisible();
  await gaveta(page).getByRole("button", { name: "Fechar a janela" }).click();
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
  await gaveta(page).getByRole("button", { name: "Fechar a janela" }).click();
  await comprar(page, "Vestido Verde").click();
  const mais = gaveta(page).getByRole("button", { name: "Aumentar Vestido Verde" });
  await mais.click();
  await mais.click();
  await expect(gaveta(page).getByRole("status")).toContainText("Vestido Verde: só temos 2.");
  expect(await guardada(page)).toBe("1|101:1,102:2");
  loja.de("101").estoque = 0;
  await pagar(page).click();
  await expect(gaveta(page).getByRole("status")).toContainText("Conjunto Azul: acabou e saiu do pedido.");
  expect(loja.pagamentos).toEqual([]);
  expect(await guardada(page)).toBe("1|102:2");
  await expect(pagar(page)).toHaveAttribute("href", /\/r\/TOKEN00102:2\?/);
});

test("produto que saiu do catálogo some com aviso, sem dizer qual", async ({ page }) => {
  await page.goto(PAGINA);
  await page.evaluate((c) => localStorage.setItem(c, "1|101:1,999:1"), CHAVE_A);
  await page.getByRole("button", { name: /^Sacola/ }).click();
  await expect(gaveta(page).getByRole("status")).toHaveText("Um produto saiu do catálogo e foi tirado do pedido.");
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
  await expect(gaveta(page)).toContainText("Seu pedido está vazio.");
});

test("localStorage bloqueado: vale até fechar a página, sem erro na tela", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("negado", "SecurityError"); } }));
  await page.goto(PAGINA);
  await comprar(page, "Conjunto Azul").click();
  await expect(pagar(page)).toBeVisible();
  await gaveta(page).getByRole("button", { name: "Fechar a janela" }).click();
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
  await expect(gaveta(page)).toContainText("Não conseguimos abrir seu pedido agora.");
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
  await expect(gaveta(page).getByRole("status")).toHaveText("Seu pedido mudou. Confira e toque de novo.");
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

const CEP = "04567891";
const freteNaGaveta = (page: Page) => gaveta(page).locator("[data-sacola-frete]");
async function calcular(onde: Locator, cep = CEP): Promise<void> {
  await onde.getByLabel("Calcular frete").fill(cep);
  await onde.getByRole("button", { name: "Calcular" }).click();
}
const NO_PAGAMENTO = "O frete aparece na tela de pagamento, antes de você pagar.";
const FALHOU = `Não deu para calcular agora. ${NO_PAGAMENTO}`;
const eventosDeFrete = () => loja.pacotes.flatMap((p) => p.e).filter((e) => e.t === "frete").map((e) => e.n);

test("frete na gaveta: CEP, opções, refaz quando a quantidade muda, e o botão de pagar não muda", async ({ page }) => {
  await abrirComDois(page);
  const frete = freteNaGaveta(page);
  const campo = frete.getByLabel("Calcular frete");
  await expect(campo).toHaveAttribute("inputmode", "numeric");
  await expect(campo).toHaveAttribute("autocomplete", "postal-code");
  await expect(frete.locator(".gf-resultado")).toHaveAttribute("aria-live", "polite");
  await calcular(frete, "0456");
  await expect(frete.getByRole("alert")).toHaveText("Digite os 8 números do CEP.");
  await expect(campo).toHaveAttribute("aria-invalid", "true");
  expect(loja.fretes).toEqual([]);
  await campo.fill("");
  await campo.pressSequentially(CEP);
  await expect(campo).toHaveValue("04567-891");
  await campo.press("Enter");
  await expect(frete.locator(".gf-resultado")).toContainText(/Entrega econômica\s*Chega em até 7 dias\s*R\$\s39,80/);
  await expect(frete.locator(".gf-resultado")).toContainText(/Entrega rápida\s*R\$\s65,00/);
  await expect(pagar(page)).toHaveText("Ir para o pagamento");
  loja.esperasDoFrete = [600];
  await gaveta(page).getByRole("button", { name: "Aumentar Conjunto Azul" }).click();
  // O preço da sacola de antes some na hora.
  await expect(frete).not.toContainText("39,80", { timeout: 250 });
  await expect(frete.locator(".gf-resultado")).toContainText(/R\$\s59,70/);
  expect(loja.fretes.map((f) => [f.cep, f.itens.map((i) => i.quantidade)])).toEqual([[CEP, [1, 1]], [CEP, [2, 1]]]);
  expect(loja.fretes[0].pagina).toBe(PAGINA);
  // Fechar e abrir não consulta de novo.
  await gaveta(page).getByRole("button", { name: "Fechar a janela" }).click();
  const conferida = page.waitForResponse("**/api/p/site/sacola");
  await page.getByRole("button", { name: /^Sacola/ }).click();
  await conferida;
  // O total redesenhado é o sinal de que a conferência passou, e com ela a chance de consultar de novo.
  await expect(gaveta(page).locator(".gs-total")).toContainText("160,00");
  await page.waitForTimeout(200);
  await expect(frete.locator(".gf-resultado")).toContainText(/R\$\s59,70/);
  expect(loja.fretes).toHaveLength(2);
});

test("frete grátis, sem opção e servidor recusando: texto, sem cara de erro", async ({ page }) => {
  await abrirComDois(page);
  const frete = freteNaGaveta(page);
  loja.opcoes = [{ nome: "Entrega", preco: 0, prazo: null }];
  await calcular(frete);
  await expect(frete.locator(".gf-resultado")).toContainText("Grátis");
  for (const [n, falha] of [null, 429, 503].entries()) {
    loja.opcoes = [];
    loja.falhaDoFrete = falha;
    await calcular(frete, `0456789${n}`);
    await expect(frete.locator(".gf-resultado")).toHaveText(falha ? FALHOU : NO_PAGAMENTO);
    await expect(frete.getByRole("alert")).toBeEmpty();
  }
});

test("frete demorado não segura o pagamento", async ({ page }) => {
  await abrirComDois(page);
  loja.esperasDoFrete = [6000];
  await calcular(freteNaGaveta(page));
  await expect(freteNaGaveta(page).locator(".gf-resultado")).toHaveText("Calculando o frete…");
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`, { timeout: 3000 });
});

test("duas consultas de frete trocadas de ordem: vale a última pedida", async ({ page }) => {
  await abrirComDois(page);
  const frete = freteNaGaveta(page);
  loja.esperasDoFrete = [1500, 100];
  await calcular(frete);
  await expect.poll(() => loja.fretes.length).toBe(1);
  await gaveta(page).getByRole("button", { name: "Aumentar Conjunto Azul" }).click();
  await expect(frete.locator(".gf-resultado")).toContainText(/R\$\s59,70/);
  await page.waitForTimeout(1800);
  await expect(frete.locator(".gf-resultado")).toContainText(/R\$\s59,70/);
  await expect(frete).not.toContainText("39,80");
});

test("frete na ficha de um produto, sem sacola: segue a quantidade", async ({ page }) => {
  await page.goto(PAGINA);
  const ficha = page.locator("article", { has: page.getByRole("heading", { name: "Direto: Conjunto Azul" }) });
  await calcular(ficha);
  await expect(ficha.locator(".gf-resultado")).toContainText(/R\$\s19,90/);
  await ficha.getByLabel("Quantidade").fill("3");
  await expect(ficha.locator(".gf-resultado")).toContainText(/R\$\s59,70/);
  expect(loja.fretes.at(-1)?.itens).toEqual([{ sku: "101", quantidade: 3 }]);
  expect(loja.pedidos).toEqual([]);
});

test("duas fichas na mesma página: cada uma com o seu CEP, e nenhuma consulta o que o campo não mostra", async ({ page }) => {
  loja.direto = ["101", "102"];
  await page.goto(PAGINA);
  const ficha = (nome: string) => page.locator("article", { has: page.getByRole("heading", { name: `Direto: ${nome}` }) });
  const [um, dois] = [ficha("Conjunto Azul"), ficha("Vestido Verde")];
  await calcular(um, "01001000");
  await expect(um.locator(".gf-resultado")).toContainText("19,90");
  // Clicar no campo da outra não preenche nem consulta, e o que se escreve não é emendado.
  await dois.getByLabel("Calcular frete").click();
  await expect(dois.getByLabel("Calcular frete")).toHaveValue("");
  await calcular(dois, "20040002");
  await expect(dois.getByLabel("Calcular frete")).toHaveValue("20040-002");
  await expect(dois.locator(".gf-resultado")).toContainText("19,90");
  await um.getByLabel("Quantidade").fill("2");
  await expect(um.locator(".gf-resultado")).toContainText("39,80");
  await expect(um.getByLabel("Calcular frete")).toHaveValue("01001-000");
  expect(loja.fretes.map((f) => f.cep)).toEqual(["01001000", "20040002", "01001000"]);
  // CEP inválido numa não mexe na outra.
  await calcular(dois, "123");
  await um.getByLabel("Calcular frete").focus();
  await expect(um.locator(".gf-resultado")).toContainText("39,80");
  // CEP escrito e não enviado: o resultado de antes some, e a quantidade não consulta nenhum dos dois.
  await um.getByLabel("Calcular frete").fill("30110-000");
  await expect(um.locator(".gf-resultado")).toBeEmpty();
  await um.getByLabel("Quantidade").fill("3");
  await page.waitForTimeout(600);
  expect(loja.fretes).toHaveLength(3);
});

test("conferência da sacola falhando depois de mudar a quantidade: o frete não fica em branco", async ({ page }) => {
  await abrirComDois(page);
  const frete = freteNaGaveta(page);
  await calcular(frete);
  await expect(frete.locator(".gf-resultado")).toContainText("39,80");
  loja.falha = 503;
  await gaveta(page).getByRole("button", { name: "Aumentar Conjunto Azul" }).click();
  await expect(frete.locator(".gf-resultado")).toHaveText(FALHOU);
});

test("o CEP não aparece em lugar nenhum fora do corpo da consulta; o evento frete leva só o valor, uma vez", async ({ page, context }) => {
  const console_: string[] = [];
  page.on("console", (m) => console_.push(m.text()));
  await page.goto(PAGINA);
  await ligada(page);
  await comprar(page, "Conjunto Azul").click();
  const frete = freteNaGaveta(page);
  await calcular(frete);
  await expect(frete.locator(".gf-resultado")).toContainText("19,90");
  await calcular(frete);
  await expect(frete.locator(".gf-resultado")).toContainText("19,90");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(eventosDeFrete).toEqual([19.9]);
  const guardado = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, history.state]));
  loja.esperaDaYampi = 300;
  await pagar(page).click();
  await page.waitForURL(`https://${PAGAR}/**`);
  const tudo = [guardado, ...loja.saidas, JSON.stringify(loja.pacotes), JSON.stringify(await context.cookies()), ...console_].join("\n");
  expect(tudo).not.toMatch(/04567-?891|04567%2D891/);
});

for (const largura of [360, 390, 768, 1280]) {
  test(`frete na gaveta em ${largura}px: sem corte, alvos de 44 px`, async ({ page }, info) => {
    await page.setViewportSize({ width: largura, height: 740 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    loja.opcoes = [{ nome: "Entrega econômica com um nome bem comprido de transportadora", preco: 12345.67, prazo: "12 dias" }, { nome: "Rápida", preco: 0, prazo: null }];
    await abrirComDois(page);
    await calcular(freteNaGaveta(page));
    await expect(freteNaGaveta(page).locator(".gf-resultado")).toContainText("Grátis");
    const medidas = await gaveta(page).evaluate((d) => ({
      sobra: d.scrollWidth - d.clientWidth,
      fora: [...d.querySelectorAll("*")].filter((e) => e.getClientRects().length).filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length,
      pequenos: [...d.querySelectorAll("button,a,input")].filter((e) => e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44).length,
    }));
    expect(medidas).toEqual({ sobra: 0, fora: 0, pequenos: 0 });
    await page.screenshot({ path: info.outputPath(`frete-${largura}.png`) });
  });
}

test("chegar com #carrinho abre a sacola; sem ele, fica fechada", async ({ page }) => {
  await page.goto(PAGINA);
  await ligada(page);
  await expect(gaveta(page)).toBeHidden();
  await page.goto(`${GIRUMO}/s/loja-a/loja?de=catalogo#carrinho`);
  await expect(gaveta(page)).toBeVisible();
  await expect(gaveta(page)).toContainText("Seu pedido está vazio.");
});

test("o atalho do carrinho no Catálogo mostra quantas peças há e leva à sacola aberta", async ({ page, context }) => {
  const catalogo = `${GIRUMO}/s/loja-a/catalogo`;
  const contexto = montarContexto({
    modelo: modeloCatalogo, modo: "publica", conteudo: modeloCatalogo.exemplo, marca: lerMarca({ nome: "Atacado Moda Infantil Exemplo", whatsapp: "11900000001" }),
    lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [], caminho: "/catalogo", venda: { sacola: CHAVE_A, links: {} },
    loja: { caminho: "/loja", conteudo: {}, escondidas: [] }, mapa: { paginas: { "/loja": "no_ar" }, redirecionamentos: {} },
    produtos: [{
      sku: "101", produto: "101", nome: "Conjunto Azul", slug: "p-101", preco: 50, precoPromocional: null, temEstoque: true, fotos: [], categoria: null,
      vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
    }],
  });
  const html = renderPagina(
    { modelo: modeloCatalogo, contexto, busca: { titulo: "Catálogo", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: NONCE },
  );
  await context.route(catalogo, (rota) =>
    rota.fulfill({ contentType: "text/html; charset=utf-8", headers: { "content-security-policy": buildCsp("site", NONCE, false) }, body: html }));

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(catalogo);
  const atalho = page.getByRole("link", { name: /^Ver o carrinho/ });
  await expect(atalho.locator(".gs-conta")).toBeHidden();
  await page.evaluate((chave) => localStorage.setItem(chave, "1|101:3"), CHAVE_A);
  await page.reload();
  await expect(atalho.locator(".gs-conta")).toHaveText("3");
  const caixa = (await atalho.boundingBox())!;
  expect(Math.min(caixa.width, caixa.height)).toBeGreaterThanOrEqual(44);
  // Nome comprido não espreme o botão do WhatsApp nem estoura o cabeçalho.
  expect((await page.locator(".cab-zap").boundingBox())!.width).toBeGreaterThanOrEqual(44);
  expect((await page.locator(".cab-logo").boundingBox())!.height).toBeLessThanOrEqual(56);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "test-results/carrinho-no-catalogo.png", clip: { x: 0, y: 0, width: 360, height: 80 } });
  await atalho.click();
  await expect(gaveta(page)).toContainText("Conjunto Azul");
});

test("#carrinho na Loja com a sacola vazia mostra o texto da loja", async ({ page, context }) => {
  const endereco = `${GIRUMO}/s/loja-a/comprar`;
  const contexto = montarContexto({
    modelo: modeloLoja, modo: "publica", conteudo: { ...modeloLoja.exemplo, destaque_produtos: ["101"], sacola_vazia: "Texto de sacola vazia da loja." },
    marca: lerMarca({ nome: "Loja Exemplo" }), lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [],
    venda: { sacola: CHAVE_A, links: { "101": `https://${PAGAR}/r/TOKEN00101:1` } },
    produtos: [{
      sku: "101", produto: "101", nome: "Conjunto Azul", slug: "p-101", preco: 50, precoPromocional: null, temEstoque: true, fotos: [], categoria: null,
      vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
    }],
  });
  const html = renderPagina(
    { modelo: modeloLoja, contexto, busca: { titulo: "Loja", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: NONCE },
  );
  await context.route(`${endereco}*`, (rota) =>
    rota.fulfill({ contentType: "text/html; charset=utf-8", headers: { "content-security-policy": buildCsp("site", NONCE, false) }, body: html }));
  await page.goto(`${endereco}#carrinho`);
  await expect(page.getByRole("dialog")).toContainText("Texto de sacola vazia da loja.");
});

test.describe("último produto visto", () => {
  const LOJA_URL = `${GIRUMO}/s/loja-a/vitrine`;
  const PRODUTO_URL = `${GIRUMO}/s/loja-a/produto/kit-1`;
  const CHAVE = "girumo_visto_aaaaaaaa";
  const MINUTO = 60_000;
  const doVisto = (slug: string, haQuanto: number, extra: object = {}) =>
    JSON.stringify({ slug, nome: "Kit Um", foto: "", em: Date.now() - haQuanto, ...extra });

  const produto = (n: number, temEstoque = true) => ({
    sku: `${n}`, produto: `${n}`, nome: `Kit ${n}`, slug: `kit-${n}`, preco: 50, precoPromocional: null, temEstoque, fotos: [], categoria: null,
    vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
  });

  async function servir(context: BrowserContext): Promise<void> {
    const desenhar = (modelo: typeof modeloLoja, filho: string | null) => {
      const contexto = montarContexto({
        modelo, modo: "publica", conteudo: { ...modelo.exemplo, destaque_produtos: ["1", "2"] }, marca: lerMarca({ nome: "Loja Exemplo" }),
        lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [], filho, produtos: [produto(1), produto(2, false)],
        venda: { sacola: CHAVE_A, links: { "1": `https://${PAGAR}/r/TOKEN001:1` } },
        mapa: { paginas: { "/produto": "no_ar" }, redirecionamentos: {}, produto: "/produto" },
      });
      return renderPagina(
        { modelo, contexto, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: { chave: "gs_0123456789abcdef" }, rastreio: { pixel: null, ga4: null } },
        { modo: "publica", nonce: NONCE },
      );
    };
    const responder = (body: string) => ({ contentType: "text/html; charset=utf-8", headers: { "content-security-policy": buildCsp("site", NONCE, false) }, body });
    await context.route(LOJA_URL, (rota) => rota.fulfill(responder(desenhar(modeloLoja, null))));
    await context.route(PRODUTO_URL, (rota) => rota.fulfill(responder(desenhar(modeloProduto, "kit-1"))));
  }

  const tira = (page: Page) => page.locator("a.visto");
  async function abrirCom(page: Page, guardado: string): Promise<void> {
    await page.goto(LOJA_URL);
    await page.evaluate(([c, v]) => localStorage.setItem(c!, v!), [CHAVE, guardado]);
    await page.reload();
  }

  test("aparece 31 minutos depois, com o nome como texto, e o toque leva à página do produto", async ({ page, context }) => {
    await servir(context);
    await page.setViewportSize({ width: 360, height: 800 });
    await abrirCom(page, doVisto("kit-1", 31 * MINUTO, { nome: "<img src=x onerror=1>" + "a".repeat(80), foto: "https://evil.example/x.png" }));
    await expect(tira(page)).toBeVisible();
    await expect(tira(page).locator("b")).toHaveText(("<img src=x onerror=1>" + "a".repeat(80)).slice(0, 60));
    await expect(tira(page).locator("img")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await abrirCom(page, doVisto("kit-1", 31 * MINUTO));
    await page.screenshot({ path: "test-results/ultimo-visto.png", clip: { x: 0, y: 0, width: 360, height: 220 } });
    // Textos no limite não espremem o nome nem aumentam a tira.
    await tira(page).locator("strong").evaluate((e) => (e.textContent = "Continuar de onde parei →"));
    await tira(page).locator("small").evaluate((e) => (e.textContent = "Você estava vendo este produto aqui ontem"));
    expect((await tira(page).locator("b").evaluate((e) => e.parentElement!.getBoundingClientRect().width))).toBeGreaterThanOrEqual(90);
    expect((await tira(page).boundingBox())!.height).toBeLessThanOrEqual(80);
    await ligada(page);
    await tira(page).click();
    await expect(page).toHaveURL(PRODUTO_URL);
  });

  for (const [caso, guardado] of [
    ["há 10 minutos", () => doVisto("kit-1", 10 * MINUTO)],
    ["há 31 dias", () => doVisto("kit-1", 31 * 24 * 60 * MINUTO)],
    ["produto esgotado", () => doVisto("kit-2", 31 * MINUTO)],
    ["produto fora da Loja", () => doVisto("kit-9", 31 * MINUTO)],
    ["slug do protótipo", () => doVisto("constructor", 31 * MINUTO)],
    ["lixo na chave", () => "{nada"],
    ["null na chave", () => "null"],
  ] as const) {
    test(`não aparece: ${caso}`, async ({ page, context }) => {
      await servir(context);
      await abrirCom(page, guardado());
      await expect(page.locator("li.cartao").first()).toBeVisible();
      await expect(tira(page)).toBeHidden();
    });
  }

  test("a página do produto guarda ao abrir, e o toque em comprar num cartão também", async ({ page, context }) => {
    await servir(context);
    await page.goto(PRODUTO_URL);
    const lido = async () => JSON.parse((await guardada(page, CHAVE))!) as { slug: string; nome: string; em: number };
    await expect.poll(async () => (await guardada(page, CHAVE)) !== null).toBe(true);
    expect(await lido()).toMatchObject({ slug: "kit-1", nome: "Kit 1" });
    await page.goto(LOJA_URL);
    await page.evaluate((c) => localStorage.removeItem(c), CHAVE);
    await page.locator("li.cartao .par-compra .add").first().click();
    expect(await lido()).toMatchObject({ slug: "kit-1", nome: "Kit 1" });
  });
});
