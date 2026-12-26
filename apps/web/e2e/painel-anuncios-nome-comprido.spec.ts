import { expect, test } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";

/**
 * Nome de campanha comprido na marca do gráfico por dia: não passa da borda da
 * tela nem cria rolagem lateral. As respostas são inventadas; nada vai ao banco.
 */
const NOME = "Loja Exemplo colecao de inverno atacado revendedoras do sul 01".slice(0, 60);
const DIAS = Array.from({ length: 30 }, (_, i) => `2026-10-${String(i + 1).padStart(2, "0")}`);
const MARCAS = [DIAS[1], DIAS[15], DIAS[28]];

const contagens = { cadastros: 3, foram: 3, entraram: 2, ja_membros: 0, compradores: 0, pedidos: 0, vendido: 0 };
const RELATORIO = {
  tem_cadastro: true,
  relatorio: {
    periodo: { de: DIAS[0], ate: DIAS[29] },
    total: { ...contagens, gasto: 90 },
    linhas: [],
    por_origem: [],
    por_dia: DIAS.map((dia) => ({ dia, cadastros: 1, entraram: 1 })),
    fora: { entradas_sem_cadastro: 0, pedidos_sem_origem: 0, vendido_sem_origem: 0 },
  },
};
const GASTO = {
  campanhas: [],
  lancamentos: MARCAS.map((dia, i) => ({ id: `g${i}`, utm_campaign: NOME, starts_on: dia, ends_on: dia, amount: 30 })),
};

test.describe("gráfico por dia com nome de campanha comprido", () => {
  exigeCredenciais();

  for (const largura of [320, 390, 768]) {
    test(`cabe em ${largura} px`, async ({ page }) => {
      await page.route("**/api/resultados/anuncios?*", (r) => r.fulfill({ json: RELATORIO }));
      await page.route("**/api/anuncios/gasto*", (r) => r.fulfill({ json: GASTO }));
      await page.setViewportSize({ width: largura, height: 800 });
      await page.goto("/painel/resultados/anuncios", { waitUntil: "load" });

      const grafico = page.locator("figure").filter({ has: page.getByRole("img", { name: /^Cadastros e entradas por dia/ }) });
      const marcas = grafico.getByTitle(/entrou no ar$/);
      await expect(marcas).toHaveCount(3);
      await expect(marcas.first()).toHaveAttribute("title", new RegExp(`${NOME} entrou no ar$`));
      await expect(grafico.locator("figcaption")).toContainText(NOME);

      // Cada marca fica dentro do gráfico, com algum texto à vista.
      const caixa = (await grafico.boundingBox())!;
      for (const marca of await marcas.all()) {
        const m = (await marca.boundingBox())!;
        expect(m.x).toBeGreaterThanOrEqual(caixa.x);
        expect(m.x + m.width).toBeLessThanOrEqual(caixa.x + caixa.width + 0.5);
        expect(m.width).toBeGreaterThan(60);
      }

      const estouros = await page.evaluate(() => {
        const tela = document.documentElement.clientWidth;
        const cortado = (el: Element): boolean => {
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            if (getComputedStyle(p).overflowX !== "visible" && p.getBoundingClientRect().right <= tela + 0.5) return true;
          }
          return false;
        };
        return [...document.querySelectorAll("main *")]
          .filter((el) => el.getBoundingClientRect().right > tela + 0.5 && !cortado(el))
          .slice(0, 5)
          .map((el) => `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 40)}"`);
      });
      expect(estouros).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    });
  }
});
