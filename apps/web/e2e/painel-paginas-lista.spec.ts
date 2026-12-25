import { expect, test, type Page } from "@playwright/test";

import { exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

/**
 * A lista "Suas páginas" de uma loja com muitas páginas, no celular. `/api/site` e `/api/pages` são respondidas aqui,
 * com dado inventado.
 */

const pagina = (n: number, caminho: string, nome: string, modelo = "grupo-vip", situacao = "rascunho") => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  caminho, nome, modelo, situacao, atualizadaEm: "2026-12-01T12:00:00Z",
});

const PAGINAS = [
  ...["/trocas", "/entrega", "/termos", "/privacidade", "/catalogo", "/oferta", "/brinde", "/quiz"].map((caminho, i) =>
    pagina(i + 1, caminho, `Página de exemplo ${i + 1}`)),
  { ...pagina(9, "/", "Início da Loja Exemplo com um nome bem comprido para quebrar a linha no celular", "grupo-vip", "no_ar"), foraDoGoogle: true },
  ...Array.from({ length: 13 }, (_, i) =>
    pagina(i + 10, `/blog/artigo-${i + 1}`, `Artigo de exemplo ${i + 1}`, "artigo", i < 2 ? "no_ar" : "rascunho")),
];

async function abrir(page: Page) {
  await page.route("**/api/site", (rota) =>
    rota.fulfill({
      json: {
        modelos: [
          { id: "grupo-vip", nome: "Grupo VIP", descricao: "Leva para o grupo", funil: "vip" },
          { id: "artigo", nome: "Artigo do blog", descricao: "Um texto do blog", funil: "todos" },
        ],
        paginas: PAGINAS,
      },
    }),
  );
  await page.route("**/api/pages", (rota) => rota.fulfill({ json: [] }));
  await page.goto("/painel/pages");
  await expect(page.getByRole("heading", { name: "Suas páginas" })).toBeVisible({ timeout: 30_000 });
}

const semSobraNaLargura = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

test.use({ viewport: { width: 390, height: 844 } });

test.describe("Páginas: loja com muitas páginas, no celular", () => {
  test.beforeEach(() => exigeCredenciais());

  test("a primeira página aparece sem rolar, com o Início no topo e a linha inteira clicável", async ({ page }) => {
    await abrir(page);
    const linhas = page.getByRole("link", { name: /^Abrir / });
    const primeira = linhas.first();
    await expect(primeira).toHaveAccessibleName(/^Abrir Início da Loja Exemplo/);
    await expect(primeira).toHaveAccessibleDescription(/Grupo VIP · \/\s+No ar\s*Fora do Google/);
    await expect(primeira).toBeInViewport({ ratio: 1 });
    await expect(primeira).toHaveAttribute("href", /\/painel\/pages\/site\/0{8}-/);
    expect((await primeira.boundingBox())!.height).toBeGreaterThanOrEqual(56);
    await semSobraNaLargura(page);
    await semErroDeRuntime(page);
  });

  test("os artigos ficam fechados e abrem pelo teclado", async ({ page }) => {
    await abrir(page);
    const artigo = page.getByRole("link", { name: "Abrir Artigo de exemplo 1", exact: true });
    await expect(artigo).toBeHidden();
    const grupo = page.locator("summary").filter({ hasText: "Artigos do blog" });
    await expect(grupo).toContainText("13 artigos, 2 no ar");
    expect((await grupo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await grupo.focus();
    await page.keyboard.press("Enter");
    await expect(artigo).toBeVisible();
    await semSobraNaLargura(page);
  });

  test("Nova página leva aos modelos, e o formulário antigo fica no fim deles", async ({ page }) => {
    await abrir(page);
    await page.getByRole("link", { name: "Nova página" }).press("Enter");
    const modelos = page.getByRole("heading", { name: "Modelos", exact: true });
    await expect(modelos).toBeFocused();
    await expect(modelos).toBeInViewport({ ratio: 1 });
    const simples = page.getByRole("link", { name: "Só quer uma página simples de captação? Criar uma" });
    await expect(simples).toHaveAttribute("href", "/painel/pages/nova");
    expect((await simples.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await semSobraNaLargura(page);
  });
});
