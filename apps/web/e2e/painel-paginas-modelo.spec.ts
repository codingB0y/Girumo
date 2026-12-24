import { expect, test, type Page } from "@playwright/test";

import { modeloPronto } from "../src/lib/modelos/registro";
import { exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

/**
 * Páginas-modelo: galeria e editor (Jornada M4).
 *
 * As rotas `/api/site` são respondidas aqui, com dados de exemplo: a loja de QA não tem `site_enabled`, e o teste é o
 * da tela (as rotas têm teste próprio em `src/app/api/site`).
 */

const ID = "33333333-3333-4333-8333-333333333333";
const CONFLITO = { error: "Outra pessoa salvou antes.", motivo: "rev" };

type Patch = { rev: number; rascunho: Record<string, unknown>; escondidas: string[] };

async function interceptar(page: Page, o: { liberada?: boolean; conflito?: boolean } = {}): Promise<Patch[]> {
  const patches: Patch[] = [];
  const modelo = modeloPronto("grupo-vip")?.modelo;
  expect(modelo, "o modelo grupo-vip precisa estar no registro").toBeTruthy();

  await page.route("**/api/site", (rota) =>
    o.liberada === false
      ? rota.fulfill({ status: 404, json: { error: "Não encontrado." } })
      : rota.fulfill({
          json: { modelos: [{ id: "grupo-vip", nome: modelo!.nome, descricao: modelo!.descricao, funil: modelo!.funil }], paginas: [] },
        }),
  );
  await page.route("**/api/site/produtos", (rota) => rota.fulfill({ status: 404, json: {} }));
  await page.route("**/api/site/paginas", (rota) => rota.fulfill({ status: 201, json: { id: ID } }));
  await page.route(`**/api/site/paginas/${ID}`, (rota) => {
    if (rota.request().method() === "PATCH") {
      const corpo = rota.request().postDataJSON() as Patch;
      patches.push(corpo);
      return o.conflito ? rota.fulfill({ status: 409, json: CONFLITO }) : rota.fulfill({ json: { rev: corpo.rev + 1 } });
    }
    return rota.fulfill({
      json: {
        pagina: {
          id: ID, caminho: "/grupo-vip", nome: "Página de exemplo", modelo: "grupo-vip", situacao: "rascunho",
          rascunho: modelo!.exemplo, escondidas: [], rev: 1, versaoDoModelo: modelo!.versao, versao: null,
        },
        marca: {
          nome: "Loja Exemplo", logo: null, cores: { principal: "", destaque: "", fundo: "", texto: "" },
          cnpj: null, endereco: null, whatsapp: null, instagram: null, politicas: [],
        },
        endereco: "loja-exemplo",
        campanhas: [],
        chats: [],
        paginas: [{ caminho: "/grupo-vip", nome: "Página de exemplo" }],
      },
    });
  });
  return patches;
}

const previa = (page: Page) => page.locator('iframe[title="Prévia da página"]');
const htmlDaPrevia = (page: Page) => previa(page).getAttribute("srcdoc");

async function abrirEditor(page: Page) {
  await page.goto(`/painel/pages/site/${ID}`);
  await expect(page.getByRole("heading", { level: 1, name: "Página de exemplo" })).toBeVisible({ timeout: 30_000 });
}

test.describe("páginas-modelo: galeria e editor", () => {
  test.beforeEach(() => exigeCredenciais());

  test("loja sem a liberação vê Páginas sem a galeria", async ({ page }) => {
    await interceptar(page, { liberada: false });
    const lida = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/site", { timeout: 30_000 });
    await page.goto("/painel/pages");
    await lida;
    await expect(page.getByRole("heading", { name: "Páginas", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Modelos", exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Suas páginas" })).toHaveCount(0);
    await semErroDeRuntime(page);
  });

  test("usar um modelo cria a página e abre o editor", async ({ page }) => {
    await interceptar(page);
    await page.goto("/painel/pages");
    await expect(page.getByRole("heading", { name: "Modelos", exact: true })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /^Usar este modelo/ }).click();
    await expect(page).toHaveURL(new RegExp(`/painel/pages/site/${ID}$`), { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Página de exemplo" })).toBeVisible({ timeout: 30_000 });
    await semErroDeRuntime(page);
  });

  test("escrever muda a prévia e salva; a prévia não roda script", async ({ page }) => {
    const patches = await interceptar(page);
    await abrirEditor(page);
    await expect(previa(page)).toHaveAttribute("sandbox", "allow-same-origin");

    await page.getByRole("navigation", { name: "Partes da página" }).getByRole("button", { name: /^Chamada/ }).click();
    await page.getByLabel("Título", { exact: true }).fill("Coleção nova da {loja}");

    await expect.poll(() => htmlDaPrevia(page)).toContain("Coleção nova da Loja Exemplo");
    await expect.poll(() => patches.length).toBeGreaterThan(0);
    expect(patches.at(-1)).toMatchObject({ rev: 1, rascunho: { titulo: "Coleção nova da {loja}" }, escondidas: [] });
    await expect(page.getByText("Rascunho salvo", { exact: true })).toBeVisible();
    await semErroDeRuntime(page);
  });

  test("tocar numa parte da prévia abre os campos dela", async ({ page }) => {
    await interceptar(page);
    await abrirEditor(page);
    await expect.poll(() => htmlDaPrevia(page)).toContain('data-parte="chamada"');

    // O ponto do título na tela: o iframe é desenhado escalado e não recebe o clique (uma camada por cima recebe).
    const ponto = () =>
      previa(page).evaluate((quadro: HTMLIFrameElement) => {
        const titulo = quadro.contentDocument?.querySelector('[data-parte="chamada"]');
        if (!titulo) return null;
        titulo.scrollIntoView({ block: "center" });
        const escala = quadro.getBoundingClientRect().width / quadro.clientWidth;
        const q = quadro.getBoundingClientRect();
        const r = titulo.getBoundingClientRect();
        return { x: q.left + (r.left + r.width / 2) * escala, y: q.top + (r.top + 20) * escala };
      });
    await expect(async () => {
      const p = await ponto();
      expect(p).not.toBeNull();
      await page.mouse.click(p!.x, p!.y);
      await expect(page.getByRole("heading", { level: 2, name: "Chamada" })).toBeFocused({ timeout: 1_000 });
    }).toPass();
    await expect(page.getByLabel("Título", { exact: true })).toBeVisible();
  });

  test("se outra pessoa salvou antes, o que foi escrito continua na tela", async ({ page }) => {
    const patches = await interceptar(page, { conflito: true });
    await abrirEditor(page);
    await page.getByLabel("Texto da faixa").fill("Faixa que não pode sumir");
    await expect(page.getByText("Outra pessoa salvou antes. O que você digitou continua na tela.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Carregar a versão salva" })).toBeVisible();
    await expect(page.getByLabel("Texto da faixa")).toHaveValue("Faixa que não pode sumir");
    expect(patches).toHaveLength(1);
  });

  test("no celular, Campos e Prévia são abas", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await interceptar(page);
    await abrirEditor(page);
    const campos = page.getByRole("tab", { name: "Campos" });
    await expect(campos).toHaveAttribute("aria-selected", "true");
    await expect(previa(page)).toBeHidden();

    await campos.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Prévia" })).toHaveAttribute("aria-selected", "true");
    await expect(previa(page)).toBeVisible();
    await expect(page.getByLabel("Texto da faixa")).toBeHidden();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
