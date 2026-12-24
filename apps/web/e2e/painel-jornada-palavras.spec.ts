import { expect, test, type Page } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";

/**
 * Resultados › Palavras (Jornada G4). As rotas são simuladas (page.route), com dados inventados. O que se mede: as linhas,
 * o filtro por tipo e a planilha dele, as recomendações, a loja sem conexão, o filtro no endereço e a tela em 390 px.
 */
test.beforeEach(() => exigeCredenciais());

const linha = (id: string, nome: string, mais: object) => ({
  id, nome, tipo: "anuncio", resto: null, pagina: "/comprar", posicao: null, cliques: 120, contatos: 14, pedidos: 6,
  vendido: 3420, gasto: 380.5, retorno: 9, estimado: false, ...mais,
});
const RESPOSTA = {
  periodo: { de: "2026-11-24", ate: "2026-12-23" },
  veGasto: true,
  google: { ligada: true, lidoAte: "2026-12-23" },
  busca: { ligada: true, lidoAte: "2026-12-20" },
  resumo: {
    paga: { vendido: 3420, pedidos: 8, pagos: 6, semPalavra: 0 },
    graca: { vendido: 1610, pedidos: 4, pagos: 3 },
    posicao: { agora: 8.4, antes: 11.2 },
  },
  linhas: [
    linha("anuncio:a", "calça jeans atacado de revenda para lojista", {}),
    linha("graca:b", "loja exemplo", {
      tipo: "graca", posicao: 1, cliques: 240, contatos: 9, vendido: 1610, gasto: null, retorno: null, estimado: true, pagina: "/",
    }),
    linha("resto:sem_palavra", "sem palavra (outras campanhas)", {
      resto: "sem_palavra", pagina: null, cliques: null, contatos: null, pedidos: null, vendido: null, gasto: 42.17, retorno: null,
    }),
  ],
  totais: { anuncio: 1, graca: 1 },
  recomendacoes: [
    { tipo: "verba", titulo: "Vende bem e a verba acaba cedo", texto: "“calça jeans” voltou 9,0 vezes, e a campanha dela perdeu 42% das buscas por falta de verba. Cabe mais verba aqui." },
    { tipo: "aparece", titulo: "Você paga e já aparece de graça", texto: "Em “loja exemplo” você é o 1º de graça e gastou R$ 120,00 no anúncio. Teste baixar esse valor por 14 dias." },
    { tipo: "pagina", titulo: "Vende no anúncio e não tem página", texto: "“kit revenda” trouxe 5 pedidos pagando. De graça você está em 23º. Vale um texto no blog." },
  ],
  semPalavra: { iphone: 12, sem_palavra: 0, link_repetido: 1, esperando: 3, nao_encontrado: 0 },
};

async function simular(page: Page, resposta: object = RESPOSTA) {
  const pedidos: string[] = [];
  await page.route("**/api/auth/me", (r) => r.fulfill({ json: { role: "owner", tenantId: "loja-de-teste", modules: [] } }));
  await page.route("**/api/jornada/status", (r) => r.fulfill({ json: { enabled: true, temVisita: true } }));
  await page.route("**/api/site", (r) => r.fulfill({ json: { marca: {}, modelos: [], paginas: [] } }));
  await page.route("**/api/jornada/palavras?**", (r) => {
    pedidos.push(new URL(r.request().url()).search);
    return r.fulfill({ json: resposta });
  });
  return pedidos;
}

const celula = (page: Page, nome: string) => page.getByRole("row", { name: new RegExp(nome) });

test("linhas, filtro por tipo, planilha do filtro e o que falta", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await simular(page);
  await page.goto("/painel/resultados/palavras", { waitUntil: "load" });
  await expect(page.getByRole("link", { name: "Palavras", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(celula(page, "loja exemplo")).toContainText("≈ R$ 1.610");
  await expect(celula(page, "calça jeans atacado")).toContainText("R$ 380,50");
  await expect(celula(page, "sem palavra")).toContainText("R$ 42,17");
  await expect(page.getByText("Era 11,2 há 30 dias. Quanto menor, melhor.")).toBeVisible();
  await expect(page.getByText(/16 visitas do Google ficaram sem palavra: 12 de iPhone/)).toBeVisible();
  await expect(page.getByText("Busca de graça lida até 20/12")).toBeVisible();
  await expect(page.getByRole("button", { name: "Criar com o modelo de blog" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Abrir no Google Ads" })).toHaveAttribute("rel", "noreferrer");

  await page.getByRole("button", { name: "De graça", exact: true }).click();
  await expect(celula(page, "calça jeans atacado")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Baixar planilha" })).toHaveAttribute("href", /tipo=graca$/);
});

test("o período mora no endereço", async ({ page }) => {
  const pedidos = await simular(page);
  await page.goto("/painel/resultados/palavras", { waitUntil: "load" });
  await page.getByRole("group", { name: "A venda vai para" }).getByRole("button", { name: "Primeiro clique" }).click();
  await expect(page).toHaveURL(/\/painel\/resultados\/palavras\?credito=primeiro$/);
  await expect.poll(() => pedidos.at(-1)).toContain("credito=primeiro");
});

test("sem as conexões não há zero: há o convite para ligar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await simular(page, {
    ...RESPOSTA, google: { ligada: false, lidoAte: null }, busca: { ligada: false, lidoAte: null }, recomendacoes: [],
    resumo: { ...RESPOSTA.resumo, posicao: { agora: null, antes: null } },
    linhas: [linha("anuncio:a", "calça jeans", { gasto: null, retorno: null })],
  });
  await page.goto("/painel/resultados/palavras", { waitUntil: "load" });
  await expect(page.getByRole("link", { name: "Ligar o Google Ads", exact: true })).toHaveAttribute("href", /rastreamento#fonte-google$/);
  await expect(page.getByRole("link", { name: "Ligar a busca de graça" })).toHaveAttribute("href", /rastreamento#busca-de-graca$/);
  await expect(celula(page, "calça jeans")).toContainText("ligar o Google Ads");
});

test("em 390 px cada palavra vira um cartão e nada passa da largura", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await simular(page);
  await page.goto("/painel/resultados/palavras", { waitUntil: "load" });
  await expect(page.getByRole("listitem").filter({ hasText: "calça jeans atacado" })).toBeVisible();
  await expect(page.getByRole("table")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  for (const [largura, altura] of [[390, 844], [768, 1024], [1280, 900]] as const) {
    await page.setViewportSize({ width: largura, height: altura });
    await page.screenshot({ path: `test-results/palavras-${largura}.png`, fullPage: true });
  }
});
