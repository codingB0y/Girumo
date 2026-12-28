import { expect, test } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";

/**
 * Loja com a Jornada e a conta de anúncios ligada (Jornada T11): o conjunto que chega no link só com o número aparece com o nome
 * da conta, na tabela, no cartão do celular e na gaveta, que segue perguntando pelo número. E o cartão do gasto diz de onde ele
 * vem. Respostas inventadas.
 */
const CONJUNTO = "120210000000000021";
const contagens = { cadastros: 40, foram: 30, entraram: 22, ja_membros: 1, compradores: 2, pedidos: 2, vendido: 900, gasto: null };
const linha = (nivel: string, conjunto: string | null = null, anuncio: string | null = null) => ({
  nivel, campanha: "promo-natal", conjunto, anuncio, ...contagens, ...(conjunto && { nomes: { conjunto: "Público aberto" } }),
});
const RELATORIO = {
  tem_cadastro: true,
  relatorio: {
    periodo: { de: "2026-11-01", ate: "2026-11-30" },
    total: { ...contagens, gasto: 300 },
    linhas: [{ ...linha("campanha"), gasto: 300 }, linha("conjunto", CONJUNTO), linha("anuncio", CONJUNTO, "Vídeo da vitrine")],
    por_origem: [], por_dia: [],
    fora: { entradas_sem_cadastro: 0, pedidos_sem_origem: 0, vendido_sem_origem: 0 },
  },
};

test.describe("o nome da conta no lugar do número do link", () => {
  exigeCredenciais();

  for (const largura of [1280, 390]) {
    test(`em ${largura} px, da campanha até "Ver quem"`, async ({ page }) => {
      await page.route("**/api/jornada/status", (r) => r.fulfill({ json: { enabled: true, temVisita: true } }));
      await page.route("**/api/resultados/anuncios?*", (r) => r.fulfill({ json: RELATORIO }));
      await page.route("**/api/anuncios/gasto*", (r) => r.fulfill({ json: { campanhas: [], lancamentos: [] } }));
      const perguntas: URLSearchParams[] = [];
      await page.route("**/api/resultados/anuncios/pessoas?*", (r) => {
        perguntas.push(new URL(r.request().url()).searchParams);
        return r.fulfill({ json: { por_origem: [], compradores: [], contatos_dos_compradores: 0, sem_compra: 0 } });
      });
      await page.setViewportSize({ width: largura, height: 900 });
      await page.goto("/painel/resultados/anuncios", { waitUntil: "load" });

      const topo = page.getByRole("region", { name: "Números do período" });
      await expect(topo).toContainText("o automático e, onde não há, o lançado · lançar");

      const noComputador = largura === 1280;
      const lugar = noComputador
        ? page.getByRole("table", { name: "Resultado por campanha, conjunto e anúncio" })
        : page.getByRole("article", { name: "promo-natal" });
      await lugar.getByRole("button", { name: noComputador ? "Abrir promo-natal" : /^Ver 1 conjunto/ }).click();
      await expect(lugar.getByText("Público aberto", { exact: true })).toBeVisible();
      if (noComputador) await lugar.getByRole("button", { name: "Abrir Público aberto" }).click();
      await lugar.getByRole("button", { name: "Ver quem veio por Vídeo da vitrine" }).click();

      await expect(page.getByRole("dialog")).toContainText("promo-natal › Público aberto");
      await expect(page.getByText(CONJUNTO)).toHaveCount(0);
      // Quem veio é procurado pelo texto do link: com o nome no lugar do número, a gaveta viria vazia.
      expect(perguntas.map((p) => [p.get("campanha"), p.get("conjunto"), p.get("anuncio")])).toEqual([["promo-natal", CONJUNTO, "Vídeo da vitrine"]]);

      const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sobra).toBeLessThanOrEqual(0);
    });
  }
});
