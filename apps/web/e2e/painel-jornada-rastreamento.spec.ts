import { expect, test, type Page, type Request } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";
import type { AjustesDaJornada, PaginasAchadas } from "../src/lib/jornada/ajustes";
import { TEXTO_PADRAO } from "../src/lib/jornada/aviso";
import type { LinhaDaFonte } from "../src/lib/jornada/fontes";

/**
 * Resultados › Rastreamento (Jornada T4). As rotas da Jornada são simuladas (page.route), com dados inventados: nenhuma
 * loja de verdade precisa estar ligada. O que se mede: desligada volta para Resultados; o primeiro passo e a correção
 * de funil e ligar o aviso de cookies mandam o pedido certo; sem permissão não há controle; uma fonte fora não derruba o resto; cabe em 390 px.
 */
test.beforeEach(() => exigeCredenciais());

const fontes: LinhaDaFonte[] = [
  { id: "site", nome: "Site da loja", situacao: "ok", sinalEm: null, sinal: "há 3 minutos", detalhe: null, acao: null },
  {
    id: "grupos", nome: "WhatsApp dos grupos", situacao: "parada", sinalEm: null, sinal: "desde há 2 dias",
    detalhe: null, acao: { texto: "Reconecte o número.", href: "/painel/conectar" },
  },
];

const ajustes = (podeMudar: boolean, salvos: string[] = [], ligado = false): AjustesDaJornada => ({
  dominios: ["loja-exemplo.com.br"],
  checkout: [],
  telefones: {
    salvos: salvos.map((chave) => ({ chave, texto: "(11) 0000-0000" })),
    propostos: salvos.length ? [] : [{ chave: "1100000000", texto: "(11) 0000-0000", de: "numero_da_loja" }],
  },
  funis: [],
  conversoes: null,
  instalacao: {
    temChat: false, chave: "gs_exemplo000000000",
    linha: '<script async src="https://www.girumo.com.br/j/t.js" data-girumo="gs_exemplo000000000"></script>',
  },
  aviso: {
    ligado, texto: TEXTO_PADRAO, link: ligado ? "https://loja-exemplo.com.br/privacidade" : null, vendaSemVisita: true,
    listaDeclaradaEm: null, termosDoGoogleEm: null, respostas: ligado ? { pode: 6, soMedir: 3, semResposta: 1 } : null,
  },
  podeMudar,
});

const paginas = (podeMudar: boolean, formulario: "achado" | "ligado" = "achado"): PaginasAchadas => ({
  paginas: [{
    host: "loja-exemplo.com.br", caminho: "/colecao-de-exemplo-com-um-endereco-bem-comprido-para-caber", funil: "todos",
    fonte: "auto", ignorada: false, formulario, daGirumo: false, vistaEm: "2026-12-20T12:00:00Z",
  }, {
    host: "www.girumo.com.br", caminho: "/p/pagina-de-exemplo", funil: "todos",
    fonte: "auto", ignorada: false, formulario: "achado", daGirumo: true, vistaEm: "2026-12-20T11:00:00Z",
  }],
  total: 2,
  podeMudar,
  leFormulario: true,
});

async function simular(page: Page, { ligada = true, podeMudar = true, fontesFora = false } = {}) {
  await page.route("**/api/jornada/status", (r) =>
    r.fulfill({ json: ligada ? { enabled: true, temVisita: true } : { enabled: false } }),
  );
  await page.route("**/api/jornada/relatorio?*", (r) =>
    r.fulfill({
      json: {
        periodo: { de: "2026-11-24", ate: "2026-12-23" },
        relatorio: {
          vendido: 1000, pagos: 10, abertos: 0, gasto: null, anterior: { vendido: 0, pagos: 0 },
          certeza: { confirmada: 580, telefone: 200, declarada: 30, nenhuma: 190 },
          tipos: [{ tipo: "sem", valor: 190, pedidos: 2 }], dias: [], funis: [], doFunil: { vendido: 0, pedidos: 0, gasto: null }, faixas: [], fora: null,
        },
      },
    }),
  );
  await page.route("**/api/jornada/fontes", (r) =>
    fontesFora ? r.fulfill({ status: 500, json: { error: "fora" } }) : r.fulfill({ json: { fontes } }),
  );
  await page.route("**/api/jornada/ajustes", (r) =>
    r.fulfill({ json: ajustes(podeMudar, r.request().method() === "PATCH" ? ["1100000000"] : []) }),
  );
  let formulario: "achado" | "ligado" = "achado";
  await page.route(/\/api\/jornada\/paginas(\?.*)?$/, (r) => {
    if (r.request().method() !== "PATCH") return r.fulfill({ json: paginas(podeMudar, formulario) });
    if (r.request().postDataJSON().formulario === "ligado") formulario = "ligado";
    return r.fulfill({ json: { ok: true } });
  });
}

const abrir = (page: Page) => page.goto("/painel/resultados/rastreamento", { waitUntil: "load" });
const ehPatch = (rota: string) => (r: Request) => r.method() === "PATCH" && r.url().endsWith(rota);

test("Jornada desligada: volta para Resultados sem chamar as rotas da tela", async ({ page }) => {
  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (/\/api\/jornada\/(fontes|ajustes|paginas)/.test(r.url())) pedidos.push(r.url());
  });
  await simular(page, { ligada: false });
  await abrir(page);
  await expect(page).toHaveURL(/\/painel\/resultados$/);
  expect(pedidos).toEqual([]);
});

test("ligada: as partes da tela, e o primeiro passo salva os números marcados e os digitados", async ({ page }) => {
  await simular(page);
  await abrir(page);
  await expect(page.getByRole("link", { name: "Rastreamento" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("81%", { exact: true })).toBeVisible();
  for (const titulo of [
    "O que mais aumenta esse número agora", "De onde vêm os dados", "Páginas achadas no site", "Etiqueta do site",
    "Link do anúncio", "Endereços da loja",
  ]) {
    await expect(page.getByRole("heading", { name: titulo })).toBeVisible();
  }
  await expect(page.getByText("&ad_id={{ad.id}}")).toBeVisible();
  await expect(page.getByText("formulário achado")).toHaveCount(2);

  const passo = page.getByRole("region", { name: /Primeiro passo/ });
  await expect(passo.getByRole("checkbox")).toBeChecked();
  await passo.getByRole("textbox").fill("(11) 90000-0001");
  const pedido = page.waitForRequest(ehPatch("/api/jornada/ajustes"));
  await passo.getByRole("button", { name: "Salvar números" }).click();
  expect((await pedido).postDataJSON()).toEqual({ telefones: ["1100000000", "(11) 90000-0001"] });
  await expect(passo.getByText("Salvo.")).toBeVisible();
});

test("corrigir o funil de uma página manda o PATCH dela", async ({ page }) => {
  await simular(page);
  await abrir(page);
  const seletor = page.getByRole("combobox", { name: /Funil de loja-exemplo/ });
  await expect(seletor).toHaveValue("todos");
  const pedido = page.waitForRequest(ehPatch("/api/jornada/paginas"));
  await seletor.selectOption("vip");
  expect((await pedido).postDataJSON()).toEqual({
    host: "loja-exemplo.com.br", caminho: "/colecao-de-exemplo-com-um-endereco-bem-comprido-para-caber", funil: "vip",
  });
});

test("aviso de cookies: só liga com a política declarada, e o PATCH leva o que está na prévia", async ({ page }) => {
  await simular(page);
  await abrir(page);
  const cartao = page.getByRole("region", { name: "Aviso de cookies" });
  await expect(cartao.getByText("Desligado")).toBeVisible();
  const ligar = cartao.getByRole("button", { name: "Ligar aviso" });
  await expect(ligar).toBeDisabled();
  await cartao.getByRole("textbox", { name: /Texto do aviso/ }).fill("Podemos anotar a sua visita?");
  await cartao.getByRole("textbox", { name: /Link da política/ }).fill("https://loja-exemplo.com.br/privacidade");
  const previa = cartao.getByRole("figure", { name: "Prévia do aviso" });
  await expect(previa.getByText("Podemos anotar a sua visita?")).toBeVisible();
  await expect(previa.getByRole("button")).toHaveCount(0);
  await cartao.getByRole("checkbox", { name: /política de privacidade publicada/ }).check();
  const pedido = page.waitForRequest(ehPatch("/api/jornada/ajustes"));
  await ligar.click();
  expect((await pedido).postDataJSON()).toEqual({
    aviso: { ligado: true, politica: true, texto: "Podemos anotar a sua visita?", link: "https://loja-exemplo.com.br/privacidade" },
  });
});

test("ligar a leitura do formulário diz o que é lido e manda o PATCH da página", async ({ page }) => {
  await simular(page);
  await abrir(page);
  // Uma só: a página da Girumo já grava o próprio cadastro, e a etiqueta não lê o formulário dela.
  const liga = page.getByRole("checkbox", { name: "Ler o formulário desta página: telefone, e-mail e nome. Senha, documento, cartão e os outros campos, nunca." });
  await expect(liga).toHaveCount(1);
  await expect(liga).not.toBeChecked();
  const pedido = page.waitForRequest(ehPatch("/api/jornada/paginas"));
  await liga.click();
  expect((await pedido).postDataJSON()).toEqual({
    host: "loja-exemplo.com.br", caminho: "/colecao-de-exemplo-com-um-endereco-bem-comprido-para-caber", formulario: "ligado",
  });
  await expect(liga).toBeChecked();
  await expect(page.getByText("Os sites passam a ver a mudança em até 10 minutos.")).toBeVisible();
});

test("sem permissão: vê e não tem controle de mudança", async ({ page }) => {
  await simular(page, { podeMudar: false });
  await abrir(page);
  await expect(page.getByText("Só o dono ou a administração")).toBeVisible();
  await expect(page.getByText("loja-exemplo.com.br", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Salvar|Criar funil|Não é da loja|Ligar aviso|Desligar aviso/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Aviso de cookies" }).getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: /Funil de/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

test("fontes fora do ar não derrubam o resto da tela", async ({ page }) => {
  await simular(page, { fontesFora: true });
  await abrir(page);
  await expect(page.getByText("Não deu para carregar as fontes.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Páginas achadas no site" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Endereços da loja" })).toBeVisible();
});

test("cabe em 390 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await simular(page);
  await abrir(page);
  await expect(page.getByRole("heading", { name: "Endereços da loja" })).toBeVisible();
  await expect(page.getByText("desde há 2 dias")).toBeVisible();
  await expect(page.getByRole("figure", { name: "Prévia do aviso" })).toBeVisible();
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra).toBeLessThanOrEqual(0);
});
