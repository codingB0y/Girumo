import { expect, test } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";

/**
 * O retorno do total da aba Anúncios (Jornada T8) quando parte das vendas veio de fora das campanhas com gasto: o cartão do
 * topo, o funil e o pé da tabela dizem o mesmo número, e as frases que o explicam cabem na tela. Respostas inventadas.
 */
const NOME_COMPRIDO = "lancamento-primavera-revendedoras-do-interior";
const contagens = { cadastros: 0, foram: 0, entraram: 0, ja_membros: 0, compradores: 0, pedidos: 0, vendido: 0 };
const campanha = (nome: string | null, numeros: Record<string, number>, gasto: number | null = null) => ({
  nivel: "campanha", campanha: nome, conjunto: null, anuncio: null, ...contagens, ...numeros, gasto,
});
const RELATORIO = {
  tem_cadastro: true,
  relatorio: {
    periodo: { de: "2026-11-01", ate: "2026-11-30" },
    total: { cadastros: 380, foram: 290, entraram: 214, ja_membros: 12, compradores: 19, pedidos: 21, vendido: 15300, gasto: 1500, conversas: 140 },
    linhas: [
      campanha("Coleção de verão atacado", { cadastros: 60, foram: 52, entraram: 40, ja_membros: 2, compradores: 3, pedidos: 3, vendido: 1800 }, 1200),
      campanha(NOME_COMPRIDO, { cadastros: 200, foram: 180, entraram: 140, ja_membros: 4, compradores: 10, pedidos: 12, vendido: 9400 }),
      { ...campanha(NOME_COMPRIDO, { cadastros: 200 }), nivel: "conjunto", conjunto: "publico-aberto-mulheres-que-revendem-roupa-infantil" },
      campanha("Chama no WhatsApp", { conversas: 140 }, 300),
      campanha(null, { cadastros: 120, foram: 58, entraram: 34, ja_membros: 6, compradores: 6, pedidos: 6, vendido: 4100 }),
    ],
    por_origem: [{ origem: "ig", cadastros: 380, vendido: 15300 }],
    por_dia: [{ dia: "2026-11-01", cadastros: 380, entraram: 214 }],
    fora: { entradas_sem_cadastro: 0, pedidos_sem_origem: 0, vendido_sem_origem: 0 },
  },
};

test.describe("retorno do total só das campanhas com gasto", () => {
  exigeCredenciais();

  test("topo, funil e tabela dizem o mesmo, e cabe do celular ao computador", async ({ page }, info) => {
    await page.route("**/api/resultados/anuncios?*", (r) => r.fulfill({ json: RELATORIO }));
    await page.route("**/api/anuncios/gasto*", (r) => r.fulfill({ json: { campanhas: [], lancamentos: [] } }));
    await page.goto("/painel/resultados/anuncios", { waitUntil: "load" });

    const topo = page.getByRole("region", { name: "Números do período" });
    await expect(topo).toContainText("Retorno1,5×R$ 1.800 vendidos nas campanhas com gasto");
    const funil = page.getByRole("region", { name: "Do anúncio à venda" });
    await expect(funil).toContainText("60 cadastros e R$ 1.800 vendidos. 1 campanha trouxe cadastro e está sem gasto.");
    await expect(funil).toContainText("Ficam de fora R$ 300 de anúncio de conversa");

    for (const largura of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width: largura, height: 900 });
      const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sobra, `sobra em ${largura}`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: info.outputPath(`retorno-${largura}.png`), fullPage: true });
    }

    // Em 1280 px: o custo de cada degrau, o bico e o pé da tabela.
    await expect(funil.getByText("R$ 20,00", { exact: true })).toBeVisible();
    await expect(funil.getByText("1,5× de retorno")).toBeVisible();
    const pe = page.getByRole("row", { name: /^Total dos anúncios/ });
    await expect(pe.getByRole("cell").last()).toHaveText("1,5×");
    await expect(page.getByText("No total, o retorno é só das campanhas com gasto.")).toBeVisible();
    // 15.300 ÷ 1.500: a conta que juntava a venda de todo mundo com o gasto de uma parte.
    await expect(page.getByText("10,2×")).toHaveCount(0);
  });

  test("nome comprido de campanha e de conjunto não esconde o Retorno no computador", async ({ page }) => {
    // Com e sem a coluna de conversas: os espaços são outros.
    let conversas = true;
    await page.route("**/api/resultados/anuncios?*", (r) => {
      const { relatorio } = RELATORIO;
      return r.fulfill({ json: conversas ? RELATORIO : { ...RELATORIO, relatorio: { ...relatorio, total: { ...relatorio.total, conversas: 0 } } } });
    });
    await page.route("**/api/anuncios/gasto*", (r) => r.fulfill({ json: { campanhas: [], lancamentos: [] } }));
    await page.setViewportSize({ width: 1280, height: 900 });

    for (conversas of [true, false]) {
      await page.goto("/painel/resultados/anuncios", { waitUntil: "load" });
      const tabela = page.getByRole("table", { name: "Resultado por campanha, conjunto e anúncio" });
      await expect(tabela.getByRole("columnheader", { name: "Conversas" })).toHaveCount(conversas ? 1 : 0);
      const escondido = () => tabela.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
      expect(await escondido(), `campanhas, conversas: ${conversas}`).toBeLessThanOrEqual(0);
      await tabela.getByRole("button", { name: `Abrir ${NOME_COMPRIDO}` }).click();
      await expect(tabela.getByText("publico-aberto-mulheres-que-revendem-roupa-infantil")).toBeVisible();
      expect(await escondido(), `conjunto aberto, conversas: ${conversas}`).toBeLessThanOrEqual(0);
    }
  });
});
