import { expect, test, type Page } from "@playwright/test";

import { montarContexto } from "../src/lib/modelos/contexto";
import { modeloLoja } from "../src/lib/modelos/loja";
import { lerMarca } from "../src/lib/modelos/marca";
import { modeloProduto } from "../src/lib/modelos/produto";
import { renderPagina } from "../src/lib/modelos/render";
import type { Modelo } from "../src/lib/modelos/tipos";

/**
 * A linha "catálogo · políticas" do rodapé tem a altura do texto e alvo de toque de 44px, que sobra para cima e para
 * baixo sem ocupar lugar. A página é montada sem banco: só o CSS está em jogo.
 */
test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 } });

async function abrir(page: Page, modelo: Modelo, politicas: string[]) {
  const contexto = montarContexto({
    modelo, modo: "publica", conteudo: { ...modelo.exemplo, rodape_catalogo: "Ver o catálogo" },
    marca: lerMarca({ nome: "Loja Exemplo", politicas: politicas.map((nome, i) => ({ nome, url: `https://loja-exemplo.com.br/${i}` })) }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
  });
  const busca = { titulo: "Loja Exemplo", descricao: "", imagem: null, indexar: false, canonica: null };
  await page.setContent(renderPagina({ modelo, contexto, busca, medidor: null, rastreio: { pixel: null, ga4: null } }, { modo: "publica", nonce: null }));
}

/** Cada link responde em toda a faixa de 44px à volta do meio dele, e a linha de cima continua sendo dela. */
const conferir = (page: Page) =>
  page.locator("footer .rodape-link").evaluate((linha) => {
    linha.scrollIntoView({ block: "center" });
    const quem = (x: number, y: number) => document.elementFromPoint(x, y);
    const links = [...linha.querySelectorAll("a")].map((a) => {
      const r = a.getBoundingClientRect();
      const meio = r.top + r.height / 2;
      return { altura: r.height, alvo: [-21, 0, 21].every((dy) => quem(r.left + r.width / 2, meio + dy) === a) };
    });
    const antes = linha.previousElementSibling!.getBoundingClientRect();
    return {
      altura: linha.getBoundingClientRect().height,
      texto: parseFloat(getComputedStyle(linha).lineHeight),
      links,
      deCima: quem(antes.left + 5, antes.top + antes.height / 2) === linha.previousElementSibling,
    };
  });

for (const modelo of [modeloLoja, modeloProduto]) {
  test(`${modelo.id}: a linha do rodapé tem a altura do texto, com alvos de 44px`, async ({ page }) => {
    await abrir(page, modelo, ["Trocas"]);
    const r = await conferir(page);
    expect(r.altura).toBeCloseTo(r.texto, 0);
    expect(r.links).toHaveLength(2);
    for (const a of r.links) {
      expect(a.altura).toBeGreaterThanOrEqual(44);
      expect(a.alvo).toBe(true);
    }
    expect(r.deCima).toBe(true);
  });

  test(`${modelo.id}: quebrada em duas linhas, um alvo não cobre o outro`, async ({ page }) => {
    await abrir(page, modelo, ["Trocas e devoluções da loja", "Política de privacidade", "Prazos de entrega"]);
    const r = await conferir(page);
    expect(r.altura).toBeGreaterThan(r.texto * 1.5);
    expect(r.links).toHaveLength(4);
    for (const a of r.links) expect(a.alvo).toBe(true);
    expect(r.deCima).toBe(true);
  });
}
