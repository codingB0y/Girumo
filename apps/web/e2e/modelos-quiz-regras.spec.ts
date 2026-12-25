import { expect, test, type Page } from "@playwright/test";

import { montarContexto } from "../src/lib/modelos/contexto";
import { lerMarca } from "../src/lib/modelos/marca";
import { modeloQuiz } from "../src/lib/modelos/quiz";
import { renderPagina } from "../src/lib/modelos/render";
import { conferirSacola } from "../src/lib/modelos/sacola/conferir";
import type { ItemDeLista, ProdutoNaPagina, VendaDaPagina } from "../src/lib/modelos/tipos";
import { buildCsp } from "../src/lib/security/csp";

/**
 * O quiz no navegador sem banco e sem servidor (Jornada, M16b): o Playwright serve a página com a CSP dela. Título por
 * perfil, pergunta pulada na ida e na volta e a escada do meio. Nada sai para a internet. Dado todo inventado.
 */

const URL_DO_QUIZ = "https://www.girumo.com.br/s/loja-a/quiz";
const NONCE = "bm9uY2UtZG8tdGVzdGUtMTIz";

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 360, height: 780 } });

const PERGUNTAS = modeloQuiz.exemplo.perguntas as ItemDeLista[];
const [PADRAO, DO_PERFIL] = [PERGUNTAS[1].pergunta as string, PERGUNTAS[1].pergunta_outra as string];

const produto = (sku: string, nome: string, preco: number): ProdutoNaPagina => ({
  sku, produto: sku, nome, slug: `p-${sku}`, preco, precoPromocional: null, temEstoque: true, fotos: [], categoria: null,
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
});
const PRODUTOS = [produto("101", "Kit Exemplo 1", 200), produto("102", "Kit Exemplo 2", 360), produto("103", "Kit Exemplo 3", 640)];

/** A venda como a rota pública monta, um link por produto. */
function venda(): VendaDaPagina {
  const lidos = PRODUTOS.map((p) => ({
    sku: p.sku, nome: p.nome, preco: p.preco, precoPromocional: null, estoque: null, foto: null,
    checkoutHost: "pagar.loja-exemplo.com.br", checkoutToken: `TOKEN${p.sku}`,
  })) as unknown as Parameters<typeof conferirSacola>[1];
  const conjunto = (itens: Parameters<typeof conferirSacola>[0]) => conferirSacola(itens, lidos, URL_DO_QUIZ);
  const links = lidos.map(({ sku }) => [sku, conjunto([{ sku, quantidade: 1 }]).pagamentos[0].url] as const);
  return { sacola: "girumo_sacola", links: Object.fromEntries(links), conjunto };
}

type Mudanca = (perguntas: ItemDeLista[]) => void;

function html(vende: VendaDaPagina | null, produtos = PRODUTOS, muda?: Mudanca): string {
  const perguntas = structuredClone(modeloQuiz.exemplo.perguntas) as ItemDeLista[];
  muda?.(perguntas);
  const conteudo = {
    ...modeloQuiz.exemplo,
    perguntas,
    indicados: (modeloQuiz.exemplo.indicados as ItemDeLista[]).map((i, n) => ({ ...i, produto: [produtos[n].sku] })),
  };
  const contexto = montarContexto({
    modelo: modeloQuiz, modo: "publica", conteudo, marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000000" }),
    lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [], produtos, venda: vende,
  });
  return renderPagina(
    { modelo: modeloQuiz, contexto, busca: { titulo: "Quiz", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: NONCE },
  );
}

async function abrir(page: Page, vende: VendaDaPagina | null = null, produtos = PRODUTOS, muda?: Mudanca): Promise<string[]> {
  const erros: string[] = [];
  page.on("pageerror", (e) => erros.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && erros.push(m.text()));
  await page.addInitScript(() => {
    const w = window as unknown as { Girumo: unknown };
    w.Girumo = {
      evento: (nome: string, dados?: { rotulo?: string }) => {
        const antes = JSON.parse(sessionStorage.getItem("e2e_eventos") ?? "[]") as string[];
        sessionStorage.setItem("e2e_eventos", JSON.stringify([...antes, `${nome}:${dados?.rotulo ?? ""}`]));
      },
    };
  });
  const corpo = html(vende, produtos, muda);
  await page.route("**/*", (rota) =>
    rota.request().url().startsWith(URL_DO_QUIZ)
      ? rota.fulfill({ body: corpo, contentType: "text/html; charset=utf-8", headers: { "content-security-policy": buildCsp("site", NONCE, false) } })
      : rota.fulfill({ status: 404, body: "" }));
  await page.goto(URL_DO_QUIZ);
  return erros;
}

const tela = (page: Page, id: string) => page.locator(`[data-passo="${id}"]`);
const responder = (page: Page, q: number, i: number) => tela(page, `p${q}`).locator(`.op[data-i="${i}"]`).click();
const seguir = (page: Page, q: number) => tela(page, `m${q}`).getByRole("button", { name: "Continuar" }).click();
const eventos = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("e2e_eventos") ?? "[]") as string[]);
const barra = async (page: Page) => Number(await page.getByRole("progressbar").getAttribute("aria-valuenow"));

/** Até a pergunta 7, com o perfil `perfil` e a idade `idade`. */
async function ateOMedo(page: Page, perfil: number, idade: number, medo: number): Promise<void> {
  await responder(page, 1, perfil);
  await responder(page, 2, 0);
  await responder(page, 3, idade);
  await responder(page, 4, 0);
  await seguir(page, 4);
  await responder(page, 5, 0);
  await responder(page, 6, 1);
  await responder(page, 7, medo);
}

test("quem está começando lê as perguntas do perfil; os outros, o padrão", async ({ page }) => {
  const erros = await abrir(page);
  await responder(page, 1, 0);
  await expect(page.getByRole("heading", { name: DO_PERFIL })).toBeVisible();
  await expect(page.getByRole("heading", { name: PADRAO })).toBeHidden();
  await page.locator(".voltar").click();
  await responder(page, 1, 1);
  await expect(page.getByRole("heading", { name: PADRAO })).toBeVisible();
  await expect(page.getByRole("heading", { name: DO_PERFIL })).toBeHidden();
  expect(erros).toEqual([]);
});

test("pergunta pulada: some na ida, na volta, na conta e no resultado; a barra não anda para trás", async ({ page }) => {
  const erros = await abrir(page);
  const barras: number[] = [];
  // Idade da 1ª resposta: a regra do exemplo pula o orçamento (pergunta 8).
  await ateOMedo(page, 1, 0, 2);
  barras.push(await barra(page));
  await seguir(page, 7);
  await expect(tela(page, "p9")).toBeVisible();
  await expect(page.locator(".passo-n")).toHaveText("8 de 8");
  barras.push(await barra(page));
  await page.locator(".voltar").click();
  await expect(tela(page, "m7")).toBeVisible();
  await seguir(page, 7);
  await page.goBack();
  await expect(tela(page, "m7")).toBeVisible();
  await page.goForward();
  await expect(tela(page, "p9")).toBeVisible();
  await responder(page, 9, 0);
  barras.push(await barra(page));
  expect(barras).toEqual([...barras].sort((a, b) => a - b));

  const lidos = await eventos(page);
  expect(lidos.filter((e) => e.includes("pergunta:8"))).toEqual([]);
  expect(lidos.filter((e) => e.includes("pulou:"))).toEqual(["clique:pulou:8"]);

  await page.locator("#wpp").fill("11900000000");
  await page.locator("#btn-zap").click();
  await expect(tela(page, "analise").locator('[data-check][data-cita="8"]')).toBeHidden();
  await expect(tela(page, "fim")).toBeVisible();
  await expect(tela(page, "fim").locator('li[data-cita="8"]')).toBeHidden();
  expect(await eventos(page)).toContain("form:");
  expect(erros).toEqual([]);
});

test("trocar a idade traz a pergunta de volta, e quem a respondeu antes perde o efeito ao pular", async ({ page }) => {
  await abrir(page);
  await ateOMedo(page, 1, 1, 2);
  await seguir(page, 7);
  await expect(tela(page, "p8")).toBeVisible();
  await expect(page.locator(".passo-n")).toHaveText("8 de 9");
  await responder(page, 8, 3);
  await page.evaluate(() => history.go(-8));
  await expect(tela(page, "p3")).toBeVisible();
  await responder(page, 3, 3);
  await responder(page, 4, 0);
  await seguir(page, 4);
  await responder(page, 5, 0);
  await responder(page, 6, 1);
  await responder(page, 7, 2);
  await seguir(page, 7);
  await expect(tela(page, "p9")).toBeVisible();
  await responder(page, 9, 0);
  await expect(tela(page, "zap")).toBeVisible();
  await expect(page.locator(".passo-n")).toHaveText("");
  expect((await eventos(page)).filter((e) => e.includes("pulou:"))).toEqual([]);
});

test("a escada aparece no medo do dinheiro, com os três produtos e o preço da tabela, em 360 px", async ({ page }) => {
  await abrir(page);
  await ateOMedo(page, 0, 1, 3);
  const degraus = tela(page, "m7").locator(".escada li");
  await expect(degraus).toHaveCount(3);
  await expect(degraus.nth(0)).toContainText("Kit Exemplo 1");
  await expect(degraus.nth(0)).toContainText("R$ 10,00");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

const PAGAR = "pagar.loja-exemplo.com.br";

test("compra no resultado: o cartão escolhido leva o botão, a barra e o texto dele", async ({ page }) => {
  const erros = await abrir(page, venda());
  await ateOMedo(page, 1, 1, 2);
  await seguir(page, 7);
  await responder(page, 8, 3);
  await responder(page, 9, 0);
  await page.locator("#wpp").fill("11900000000");
  await page.locator("#btn-zap").click();
  const fim = tela(page, "fim");
  await expect(fim).toBeVisible();

  const comprar = fim.locator("a.btn.comprar:visible");
  await expect(comprar).toHaveCount(2); // o de cima e o do fecho
  const sku = await comprar.first().getAttribute("data-girumo-produto");
  await expect(comprar.first()).toHaveAttribute("href", new RegExp(`^https://${PAGAR}/r/TOKEN${sku}:1\\?`));
  await expect(fim.locator(".fecho a.btn.linha")).toBeVisible();
  await expect(fim.locator("b:visible", { hasText: PAGAR })).toHaveCount(1);

  await fim.locator(".outro button").click();
  const outro = await comprar.first().getAttribute("data-girumo-produto");
  expect(outro).not.toBe(sku);
  await expect(comprar).toHaveCount(2);
  await expect(comprar.first()).toHaveAttribute("href", new RegExp(`/r/TOKEN${outro}:1\\?`));

  // A barra entra quando o botão de cima sai pelo topo, e leva ao mesmo pagamento.
  await page.locator("footer").scrollIntoViewIfNeeded();
  await expect(page.locator(".barra")).toHaveClass(/on/);
  await expect(page.locator(".barra a.btn:visible")).toHaveAttribute("data-girumo-produto", outro!);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect(erros).toEqual([]);
});

test("vídeo do produto: a foto do cartão abre o player, com o comprar dele; fechar para o vídeo", async ({ page }) => {
  const video = "https://videos.loja-exemplo.com.br/kit.mp4";
  const comVideo = PRODUTOS.map((p) => ({ ...p, vitrine: { ...p.vitrine, video } }));
  const erros = await abrir(page, venda(), comVideo);
  await ateOMedo(page, 1, 1, 2);
  await seguir(page, 7);
  await responder(page, 8, 3);
  await responder(page, 9, 0);
  await page.locator("#wpp").fill("11900000000");
  await page.locator("#btn-zap").click();

  const capa = tela(page, "fim").locator("button.thumb:visible");
  await expect(capa).toHaveCount(1);
  await expect(capa).toHaveAccessibleName(/^Ver em vídeo: /);
  const player = page.locator("dialog.player[open]");
  await expect(player).toHaveCount(0);
  await capa.focus();
  await page.keyboard.press("Enter");
  await expect(player).toHaveCount(1);
  await expect(player.locator("video")).toHaveAttribute("src", video);
  await expect(player.locator("a.btn.comprar")).toHaveAttribute("href", /\/r\/TOKEN10\d:1\?/);
  await player.getByRole("button", { name: "Fechar o vídeo" }).click();
  await expect(player).toHaveCount(0);
  expect(await page.evaluate(() => [...document.querySelectorAll("video")].every((v) => v.paused))).toBe(true);
  // O vídeo de exemplo não existe: a falha de carga dele não é erro da página.
  expect(erros.filter((e) => !/video|media/i.test(e))).toEqual([]);
});

test("a resposta de quem está começando: aparece só no perfil, e trocar o perfil na volta refaz a lista", async ({ page }) => {
  const erros = await abrir(page);
  const extra = tela(page, "p2").locator('.op[data-i="3"]');
  await responder(page, 1, 0);
  await expect(extra).toBeVisible();
  await responder(page, 2, 3);
  await expect(tela(page, "p3")).toBeVisible();
  await page.evaluate(() => history.go(-2));
  await responder(page, 1, 2);
  await expect(tela(page, "p2")).toBeVisible();
  await expect(extra).toBeHidden();
  // A resposta que sumiu não vale mais: nenhuma fica marcada, e a pergunta seguinte não abre sem outra.
  await expect(tela(page, "p2").locator('.op[aria-pressed="true"]')).toHaveCount(0);
  await page.evaluate(() => history.back());
  await responder(page, 1, 0);
  await expect(extra).toBeVisible();
  await expect(extra).toHaveAttribute("aria-pressed", "false");
  expect(erros).toEqual([]);
});

test("orçamento: indica dentro da faixa e oferece chegar ao de cima", async ({ page }) => {
  const erros = await abrir(page, venda());
  await ateOMedo(page, 1, 1, 2);
  await seguir(page, 7);
  // De R$ 500 a R$ 700: indica só o 1º, e o 2º cabe no topo da faixa (R$ 400, o total dele arredondado).
  await responder(page, 8, 1);
  await responder(page, 9, 0);
  await page.locator("#wpp").fill("11900000000");
  await page.locator("#btn-zap").click();
  const fim = tela(page, "fim");
  await expect(fim.locator(".kit-card:visible")).toHaveAttribute("data-cartao", "0");
  await expect(fim.locator(".outro")).toContainText("Se der pra chegar");
  await fim.locator(".outro button").click();
  await expect(fim.locator(".kit-card:visible")).toHaveAttribute("data-cartao", "1");
  await expect(fim.locator(".outro")).toContainText("Este não é o indicado");
  await fim.locator(".outro button").click();
  await expect(fim.locator(".kit-card:visible")).toHaveAttribute("data-cartao", "0");
  expect(erros).toEqual([]);
});

test("pergunta sem nenhuma resposta para o perfil é pulada, sem travar o quiz", async ({ page }) => {
  const erros = await abrir(page, null, PRODUTOS, (p) => (p[1].opcoes as ItemDeLista[]).forEach((o) => (o.so_para = "comecando")));
  await responder(page, 1, 2);
  await expect(tela(page, "p3")).toBeVisible();
  await expect(page.locator(".passo-n")).toHaveText("2 de 8");
  await page.locator(".voltar").click();
  await responder(page, 1, 0);
  await expect(tela(page, "p2")).toBeVisible();
  expect(erros).toEqual([]);
});

test("orçamento: nada cabendo, indica o de menor posição, sem sugerir subir nem dizer que cabe", async ({ page }) => {
  const sem = [{ ...PRODUTOS[0], temEstoque: false }, PRODUTOS[1], PRODUTOS[2]];
  const erros = await abrir(page, null, sem);
  await ateOMedo(page, 2, 1, 2);
  await seguir(page, 7);
  await responder(page, 8, 0);
  await responder(page, 9, 0);
  await page.locator("#wpp").fill("11900000000");
  await page.locator("#btn-zap").click();
  const fim = tela(page, "fim");
  await expect(fim.locator(".kit-card:visible")).toHaveAttribute("data-cartao", "1");
  await expect(fim.locator(".outro")).toBeHidden();
  await expect(fim.locator('.porque li[data-cita~="8"]')).toBeHidden();
  expect(erros).toEqual([]);
});
