import { expect, test } from "@playwright/test";

import { montarContexto } from "../src/lib/modelos/contexto";
import { modeloInicio } from "../src/lib/modelos/inicio";
import { modeloLoja } from "../src/lib/modelos/loja";
import { lerMarca } from "../src/lib/modelos/marca";
import { modeloOferta } from "../src/lib/modelos/oferta";
import { modeloProduto } from "../src/lib/modelos/produto";
import { renderPagina } from "../src/lib/modelos/render";

/**
 * O título da gaveta da sacola se lê em qualquer modelo: o CSS de cada um pinta os próprios `h2`, e a gaveta tem fundo
 * dela. A página é montada sem banco: só o CSS está em jogo.
 */
const PRODUTO = {
  sku: "1", produto: "1", nome: "Peça", slug: "peca", preco: 10, precoPromocional: null, temEstoque: true, fotos: [], categoria: null,
  vitrine: { visivel: true, nome: null, fotos: [], noKit: [], idades: null, selo: null, resumo: null, video: null, ordem: null },
};

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 } });

for (const modelo of [modeloInicio, modeloLoja, modeloProduto, modeloOferta]) {
  test(`${modelo.id}: o título da gaveta tem contraste com o fundo`, async ({ page }) => {
    // A gaveta só existe na página pública e com o que vender: um produto com link de pagamento.
    const contexto = montarContexto({
      modelo, modo: "publica", marca: lerMarca({ nome: "Loja Exemplo" }), lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
      conteudo: { ...modelo.exemplo, sacola: true, destaque_produtos: ["1"], vendidos_produtos: ["1"] },
      produtos: [PRODUTO], filho: PRODUTO.slug,
      venda: { sacola: "girumo_sacola_x", links: { "1": "https://pagar.loja-exemplo.com.br/r/AAAAAAAAAA:1" } },
    });
    const busca = { titulo: "Loja Exemplo", descricao: "", imagem: null, indexar: false, canonica: null };
    await page.setContent(renderPagina({ modelo, contexto, busca, medidor: null, rastreio: { pixel: null, ga4: null } }, { modo: "publica", nonce: null }));

    const gaveta = page.locator("dialog[data-girumo-sacola]");
    await gaveta.evaluate((d: HTMLDialogElement) => d.showModal());
    await expect(page.locator("#gs-titulo")).toBeVisible();

    const contraste = await page.locator("#gs-titulo").evaluate((titulo) => {
      // O canvas devolve qualquer cor do CSS em RGBA.
      const pincel = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const rgba = (cor: string) => {
        pincel.clearRect(0, 0, 1, 1);
        pincel.fillStyle = cor;
        pincel.fillRect(0, 0, 1, 1);
        return [...pincel.getImageData(0, 0, 1, 1).data];
      };
      const luz = (cor: number[]) => {
        const [r, g, b] = cor.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      let de: Element | null = titulo.closest(".gs-topo");
      while (de && rgba(getComputedStyle(de).backgroundColor)[3] === 0) de = de.parentElement;
      const fundo = de ? rgba(getComputedStyle(de).backgroundColor) : [255, 255, 255, 255];
      const [a, b] = [luz(rgba(getComputedStyle(titulo).color)), luz(fundo)].sort((x, y) => y - x);
      return (a! + 0.05) / (b! + 0.05);
    });
    expect(contraste).toBeGreaterThanOrEqual(4.5);
  });
}
