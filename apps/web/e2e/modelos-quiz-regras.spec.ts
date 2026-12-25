import { expect, test, type Page } from "@playwright/test";

import { montarContexto } from "../src/lib/modelos/contexto";
import { lerMarca } from "../src/lib/modelos/marca";
import { modeloQuiz } from "../src/lib/modelos/quiz";
import { renderPagina } from "../src/lib/modelos/render";
import { conferirSacola } from "../src/lib/modelos/sacola/conferir";
import type { Conteudo, ItemDeLista, ProdutoNaPagina, VendaDaPagina } from "../src/lib/modelos/tipos";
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
/** Entra no lugar do 1º para quem está começando. */
const BEBE = produto("104", "Kit Exemplo Bebê", 216);

/** A venda como a rota pública monta, um link por produto. */
function venda(): VendaDaPagina {
  const lidos = [...PRODUTOS, BEBE].map((p) => ({
    sku: p.sku, nome: p.nome, preco: p.preco, precoPromocional: null, estoque: null, foto: null,
    checkoutHost: "pagar.loja-exemplo.com.br", checkoutToken: `TOKEN${p.sku}`,
  })) as unknown as Parameters<typeof conferirSacola>[1];
  const conjunto = (itens: Parameters<typeof conferirSacola>[0]) => conferirSacola(itens, lidos, URL_DO_QUIZ);
  const links = lidos.map(({ sku }) => [sku, conjunto([{ sku, quantidade: 1 }]).pagamentos[0].url] as const);
  return { sacola: "girumo_sacola", links: Object.fromEntries(links), conjunto };
}

type Mudanca = (perguntas: ItemDeLista[], conteudo: Conteudo) => void;

function html(vende: VendaDaPagina | null, produtos = PRODUTOS, muda?: Mudanca): string {
  const perguntas = structuredClone(modeloQuiz.exemplo.perguntas) as ItemDeLista[];
  const conteudo: Conteudo = {
    ...modeloQuiz.exemplo,
    perguntas,
    indicados: (modeloQuiz.exemplo.indicados as ItemDeLista[]).map((i, n) => ({ ...i, produto: [produtos[n].sku] })),
  };
  muda?.(perguntas, conteudo);
  const contexto = montarContexto({
    modelo: modeloQuiz, modo: "publica", conteudo, marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000000" }),
    lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [], produtos: [...produtos, BEBE], venda: vende,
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

/** O 4º item entra no lugar do 1º para quem está começando, com os textos dele e os ligados à situação. */
const comTroca: Mudanca = (perguntas, conteudo) => {
  (perguntas[5].opcoes as ItemDeLista[])[1].minimo = "30";
  conteudo.indicados = [
    ...(conteudo.indicados as ItemDeLista[]),
    { produto: [BEBE.sku], pecas: "24", unidade: "peças", no_lugar: "1", so_para: "comecando", grade_rotulo: "Tamanhos", grade_valor: "do bebê", porque: "Montado pra quem tem {pecas} peças pra girar." },
  ];
  conteudo.res_porque = [
    { texto: "Motivo de sempre." },
    { texto: "Só pra quem começa.", so_para: "comecando" },
    { texto: "Dá conta do seu mês.", quando: "da_conta" },
    { texto: "Fica curto pro seu mês.", quando: "nao_da" },
    { texto: "Sai {base_diferenca} a menos que o {base}.", quando: "economiza" },
  ];
  conteudo.fecho_frases = [{ so_para: "comecando", texto: "Seu começo com o {base}." }];
};

async function fecharOResultado(page: Page, orcamento: number): Promise<void> {
  await seguir(page, 7);
  await responder(page, 8, orcamento);
  await responder(page, 9, 0);
}

async function deixarONumero(page: Page): Promise<void> {
  await page.locator("#wpp").fill("11900000001");
  await page.locator("#btn-zap").click();
  await expect(tela(page, "fim")).toBeVisible();
}

for (const vende of [true, false]) {
  test(`troca por resposta, ${vende ? "comprando na página" : "pelo WhatsApp"}: o produto da resposta e, mudando a resposta, o normal`, async ({ page }) => {
    const erros = await abrir(page, vende ? venda() : null, PRODUTOS, comTroca);
    await ateOMedo(page, 0, 1, 3);
    await expect(tela(page, "m7").locator(".lead:visible")).toHaveCount(1);
    await expect(tela(page, "m7").locator(".escada")).toBeHidden();
    await fecharOResultado(page, 0);
    await deixarONumero(page);

    const fim = tela(page, "fim");
    const cartao = fim.locator(".kit-card:visible");
    const porque = fim.locator(".porque li:visible");
    await expect(cartao).toHaveCount(1);
    await expect(cartao).toHaveAttribute("data-v-produto", "Kit Exemplo Bebê");
    await expect(cartao).toContainText(/R\$\s216/);
    await expect(cartao).toContainText("Tamanhos do bebê");
    await expect(fim.getByRole("heading", { level: 2 })).toContainText("Kit Exemplo Bebê");
    await expect(porque).toHaveText(["Montado pra quem tem 24 peças pra girar.", "Só pra quem começa.", "Fica curto pro seu mês."]);
    await expect(fim.locator(".sucesso:visible")).toHaveText("Seu começo com o Kit Exemplo Bebê.");
    const comprar = fim.locator("a.btn.comprar:visible").first();
    if (vende) await expect(comprar).toHaveAttribute("href", /\/r\/TOKEN104:1\?/);
    else expect(decodeURIComponent((await comprar.getAttribute("href"))!)).toContain("o Kit Exemplo Bebê (");

    // Volta ao começo pelo histórico e muda o perfil (sem servidor o número não é gravado, então ele é pedido de novo).
    await page.evaluate(() => history.go(-11));
    await expect(tela(page, "p1")).toBeVisible();
    await ateOMedo(page, 2, 1, 3);
    await expect(tela(page, "m7").locator(".escada li:visible").first()).toContainText("Kit Exemplo 1");
    await fecharOResultado(page, 0);
    await deixarONumero(page);
    await expect(cartao).toHaveAttribute("data-v-produto", "Kit Exemplo 1");
    await expect(porque.first()).toHaveText("Motivo de sempre.");
    await expect(fim.locator(".sucesso:visible")).not.toContainText("Seu começo");
    if (vende) await expect(comprar).toHaveAttribute("href", /\/r\/TOKEN101:1\?/);
    else expect(decodeURIComponent((await comprar.getAttribute("href"))!)).toContain("o Kit Exemplo 1 (");
    expect(erros).toEqual([]);
  });
}

test("orçamento: vendo o de cima, a linha que diz que cabe some, e volta junto com o indicado", async ({ page }) => {
  const erros = await abrir(page, venda());
  await ateOMedo(page, 1, 1, 2);
  await fecharOResultado(page, 1);
  await deixarONumero(page);
  const fim = tela(page, "fim");
  const cabe = fim.locator('.porque li[data-cita~="8"]');
  await expect(cabe).toBeVisible();
  await fim.locator(".outro button").click();
  await expect(fim.locator(".kit-card:visible")).toHaveAttribute("data-cartao", "1");
  await expect(cabe).toBeHidden();
  await fim.locator(".outro button").click();
  await expect(cabe).toBeVisible();
  expect(erros).toEqual([]);
});

// Sem as animações: cada teste faz o quiz inteiro duas vezes, e o que se prova é o texto e a ordem.
test.describe("o que muda com a resposta", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("tela do meio de quem pula a pergunta seguinte: outro texto, com o produto do resultado, e sem a escada", async ({ page }) => {
    const erros = await abrir(page, venda(), PRODUTOS, (perguntas) => {
      (perguntas[6].opcoes as ItemDeLista[])[3].meio_pulo = "É um só: {produto}, {pecas} {unidade} por {total}.";
    });
    const meio = tela(page, "m7");
    // A 1ª idade do exemplo pula o orçamento.
    await ateOMedo(page, 2, 0, 3);
    await expect(meio.locator(".lead:visible")).toHaveText(/^É um só: Kit Exemplo 2, 40 conjuntos por R\$\s360\.$/);
    await expect(meio.locator(".escada")).toBeHidden();
    await seguir(page, 7);
    await responder(page, 9, 0);
    await deixarONumero(page);
    await expect(tela(page, "fim").locator(".kit-card:visible")).toHaveAttribute("data-v-produto", "Kit Exemplo 2");

    await page.evaluate(() => history.go(-10));
    await expect(tela(page, "p1")).toBeVisible();
    await ateOMedo(page, 2, 1, 3);
    await expect(meio.locator(".lead:visible")).toContainText("na próxima pergunta");
    await expect(meio.locator(".escada")).toBeVisible();
    expect(erros).toEqual([]);
  });

  test("motivos em fila: só o primeiro que vale, e ele muda com o orçamento e com o produto à mostra", async ({ page }) => {
    const erros = await abrir(page, null, PRODUTOS, (perguntas, conteudo) => {
      // Quem marca este ritmo é indicado ao 1º, de 20 peças, e gira 30.
      Object.assign((perguntas[5].opcoes as ItemDeLista[])[1], { pontos_1: "3", pontos_2: "", minimo: "30" });
      conteudo.res_porque = [
        { texto: "Acompanha a sua venda.", quando: "da_conta" },
        { texto: "É o que cabe agora.", quando: "nao_da_teto", senao: true },
        { texto: "Dá pra levar um maior.", senao: true },
      ];
    });
    const fim = tela(page, "fim");
    const porque = fim.locator(".porque li:visible");
    await ateOMedo(page, 0, 1, 2);
    await fecharOResultado(page, 0);
    await deixarONumero(page);
    await expect(fim.locator(".kit-card:visible")).toHaveAttribute("data-cartao", "0");
    await expect(porque).toHaveText(["É o que cabe agora."]);

    await page.evaluate(() => history.go(-2));
    await expect(tela(page, "p8")).toBeVisible();
    await responder(page, 8, 2);
    await responder(page, 9, 0);
    await deixarONumero(page);
    await expect(fim.locator(".kit-card:visible")).toHaveAttribute("data-cartao", "0");
    await expect(porque).toHaveText(["Dá pra levar um maior."]);
    await fim.locator(".outro button").click();
    await expect(fim.locator(".kit-card:visible")).toHaveAttribute("data-cartao", "1");
    await expect(porque).toHaveText(["Acompanha a sua venda."]);
    expect(erros).toEqual([]);
  });

  test("a loja vai para antes da prova só para quem deu a resposta; a mensagem e o convite saem prontos", async ({ page }) => {
    const erros = await abrir(page, venda(), PRODUTOS, (perguntas, conteudo) => {
      (perguntas[6].opcoes as ItemDeLista[])[0].chave = "longe";
      (perguntas[0].opcoes as ItemDeLista[])[2].outra = "Vendo mais";
      conteudo.loja_antes = "longe";
      conteudo.fecho_zap_mensagem = "Deu o {produto}. {o1} {f3}.";
      conteudo.indica_mensagem = "Meu perfil deu {r1}. Faz o seu:";
    });
    const fim = tela(page, "fim");
    const ordem = () => fim.locator('[data-parte="loja"], [data-parte="prova"]').evaluateAll((l) => l.map((e) => e.getAttribute("data-parte")));
    const texto = async (seletor: string) => new URL((await fim.locator(seletor).getAttribute("href"))!).searchParams.get("text");
    await ateOMedo(page, 2, 1, 0);
    await fecharOResultado(page, 3);
    await deixarONumero(page);
    expect(await ordem()).toEqual(["loja", "prova"]);
    expect(await texto(".fecho a.btn.linha:visible")).toMatch(/^Deu o Kit Exemplo \d\. Vendo mais pra crianças de 1, 2 e 3 anos\.$/);
    expect(await texto(".indica a")).toBe(`Meu perfil deu Arara Cheia. Faz o seu: ${URL_DO_QUIZ}?utm_source=indicacao`);

    await page.evaluate(() => history.go(-4));
    await expect(tela(page, "p7")).toBeVisible();
    await responder(page, 7, 2);
    await fecharOResultado(page, 3);
    await deixarONumero(page);
    expect(await ordem()).toEqual(["prova", "loja"]);
    expect(erros).toEqual([]);
  });
});
