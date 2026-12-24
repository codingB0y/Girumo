import { expect, test, type Page } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";
import type { EstadoDaMetaNaTela } from "../src/lib/jornada/gasto/meta-contrato";

/**
 * Resultados › Anúncios, o cartão da Meta (Jornada G2). As rotas são simuladas (page.route), com dados inventados. O que
 * se mede: loja sem liberação não muda; a conta mostra o imposto sugerido e o confirmar manda o pedido certo;
 * desconectar pede confirmação; cabe em 390 px.
 */
test.beforeEach(() => exigeCredenciais());

const conectada: EstadoDaMetaNaTela = {
  liberada: true, conectada: true, reautorizar: false, impostoSugerido: 13.83,
  contas: [{
    id: "act_100000000000001", nome: "Conta de anúncios da Loja Exemplo com um nome bem comprido", impostoPct: null, status: "ativa",
    ultimaLeitura: "2026-12-24T12:00:00Z", erro: null, incluida: true, somaNoTotal: true, aviso: null,
  }],
  campanhas: [{ nome: "Coleção de exemplo com um nome comprido para caber na coluna", sete: 1234.56, trinta: 5432.1 }],
  trocados: [{ campanha: "campanha-exemplo", de: "2026-12-01", ate: "2026-12-20" }],
};

async function simular(page: Page, estado: EstadoDaMetaNaTela) {
  const escritas: { metodo: string; corpo: unknown }[] = [];
  await page.route(/\/api\/anuncios\/meta(\?.*)?$/, (r) => {
    const metodo = r.request().method();
    if (metodo === "GET") return r.fulfill({ json: estado });
    escritas.push({ metodo, corpo: r.request().postDataJSON() });
    return r.fulfill({ json: { ok: true } });
  });
  return escritas;
}

const abrir = (page: Page) => page.goto("/painel/resultados/anuncios?meta=conectado", { waitUntil: "load" });
const titulo = (page: Page) => page.getByRole("heading", { name: "Gasto automático da Meta" });

test("loja sem liberação: a aba não ganha nada", async ({ page }) => {
  await simular(page, { liberada: false, conectada: false });
  const lido = page.waitForResponse("**/api/anuncios/meta");
  await abrir(page);
  await lido;
  await expect(titulo(page)).toHaveCount(0);
});

test("conectada: confirmar o imposto e desconectar mandam o pedido certo, e cabe em 390 px", async ({ page }, info) => {
  const escritas = await simular(page, conectada);
  await abrir(page);
  await expect(titulo(page)).toBeVisible();
  await expect(page.getByText("Conectado. O gasto aparece aqui")).toBeVisible();
  await expect(page).not.toHaveURL(/meta=/);

  for (const largura of [390, 768, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sobra, `sobra em ${largura}`).toBeLessThanOrEqual(0);
    const secao = page.locator("section[aria-labelledby=meta-titulo]");
    await secao.screenshot({ path: info.outputPath(`meta-${largura}.png`) });
  }

  await page.getByRole("button", { name: "Confirmar imposto" }).click();
  await expect.poll(() => escritas.length).toBe(1);
  expect(escritas[0]).toEqual({ metodo: "PATCH", corpo: { contaId: "act_100000000000001", impostoPct: 13.83 } });

  await page.getByRole("button", { name: "Desconectar", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Desconectar" }).click();
  await expect.poll(() => escritas.length).toBe(2);
  expect(escritas[1].metodo).toBe("DELETE");
});
