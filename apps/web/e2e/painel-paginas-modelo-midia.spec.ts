import { expect, test, type Page } from "@playwright/test";

import { formDaLoja } from "../src/lib/modelos/dados-da-loja";
import { modeloPronto } from "../src/lib/modelos/registro";
import type { Marca } from "../src/lib/modelos/tipos";
import { exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

/**
 * Dados da loja e os campos de foto e vídeo do editor (Jornada M5).
 *
 * Como em `painel-paginas-modelo.spec.ts`, as rotas `/api/site` são respondidas aqui, com dados de exemplo.
 */

const ID = "44444444-4444-4444-8444-444444444444";
const MARCA: Marca = {
  nome: "Loja Exemplo", logo: null, cores: { principal: "", destaque: "", fundo: "", texto: "" },
  cnpj: null, endereco: null, whatsapp: null, instagram: null, politicas: [],
};
const RASTREIO = { pixel: null, ga4: null };
const SUGESTOES = { cnpj: "11.222.333/0001-81", endereco: "Rua Exemplo, 100, Cidade Exemplo" };

type Put = { atualizadoEm: string | null; form: ReturnType<typeof formDaLoja> };

async function interceptarDados(page: Page): Promise<Put[]> {
  const puts: Put[] = [];
  await page.route("**/api/site/loja", (rota) => {
    const lida = { marca: MARCA, rastreio: RASTREIO, atualizadoEm: null, sugestoes: SUGESTOES, modelos: [] };
    if (rota.request().method() !== "PUT") return rota.fulfill({ json: lida });
    const corpo = rota.request().postDataJSON() as Put;
    puts.push(corpo);
    const marca = { ...MARCA, cnpj: "11222333000181", endereco: corpo.form.endereco };
    return rota.fulfill({ json: { marca, rastreio: RASTREIO, atualizadoEm: "2026-12-01T12:00:00Z", naoSalvos: [] } });
  });
  return puts;
}

async function abrirDados(page: Page) {
  await page.goto("/painel/pages/site/dados");
  await expect(page.getByRole("heading", { level: 2, name: "Dados e contato" })).toBeVisible({ timeout: 30_000 });
}

type Patch = { rev: number; rascunho: Record<string, unknown> };

async function abrirEditor(page: Page, id: "grupo-vip" | "quiz", parte: RegExp): Promise<Patch[]> {
  const patches: Patch[] = [];
  const modelo = modeloPronto(id)!.modelo;
  await page.route("**/api/site/produtos", (rota) => rota.fulfill({ status: 404, json: {} }));
  await page.route(`**/api/site/paginas/${ID}`, (rota) => {
    if (rota.request().method() === "PATCH") {
      const corpo = rota.request().postDataJSON() as Patch;
      patches.push(corpo);
      return rota.fulfill({ json: { rev: corpo.rev + 1 } });
    }
    return rota.fulfill({
      json: {
        pagina: {
          id: ID, caminho: "/exemplo", nome: "Página de exemplo", modelo: id, situacao: "rascunho",
          rascunho: modelo.exemplo, escondidas: [], rev: 1, versaoDoModelo: modelo.versao, versao: null,
          confirmadas: [], busca: {},
        },
        marca: MARCA,
        endereco: "loja-exemplo",
        campanhas: [],
        chats: [],
        paginas: [{ caminho: "/exemplo", nome: "Página de exemplo" }],
        publicada: null,
        dominio: null,
        dominioDoSite: null,
      },
    });
  });
  await page.goto(`/painel/pages/site/${ID}`);
  await expect(page.getByRole("heading", { level: 1, name: "Página de exemplo" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("navigation", { name: "Partes da página" }).getByRole("button", { name: parte }).click();
  return patches;
}

/** Um PNG liso do tamanho pedido, desenhado no navegador: nenhum arquivo binário no repositório. */
async function png(page: Page, largura: number, altura: number): Promise<Buffer> {
  const url = await page.evaluate(
    ([l, a]) => {
      const tela = document.createElement("canvas");
      tela.width = l;
      tela.height = a;
      tela.getContext("2d")!.fillRect(0, 0, l, a);
      return tela.toDataURL("image/png");
    },
    [largura, altura],
  );
  return Buffer.from(url.split(",")[1], "base64");
}

const semRolagemDeLado = async (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

test.describe("páginas-modelo: dados da loja, foto e vídeo", () => {
  test.beforeEach(() => exigeCredenciais());

  test("dados da loja: a sugestão entra no campo e só grava depois de Salvar", async ({ page }) => {
    const puts = await interceptarDados(page);
    await abrirDados(page);
    await expect(page.getByText(`Sugestão: ${SUGESTOES.endereco}`)).toBeVisible();

    await page.getByRole("button", { name: "Usar a sugestão: Endereço" }).click();
    await expect(page.getByLabel("Endereço", { exact: true })).toHaveValue(SUGESTOES.endereco);
    await page.getByRole("button", { name: "Usar a sugestão: CNPJ" }).click();
    expect(puts).toHaveLength(0);

    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Dados da loja salvos.")).toBeVisible();
    expect(puts).toEqual([
      { atualizadoEm: null, form: { ...formDaLoja(MARCA, RASTREIO), cnpj: SUGESTOES.cnpj, endereco: SUGESTOES.endereco } },
    ]);
    await semErroDeRuntime(page);
  });

  test("dados da loja: CNPJ inválido avisa e não trava o Salvar", async ({ page }) => {
    await interceptarDados(page);
    await abrirDados(page);
    await page.getByLabel("CNPJ", { exact: true }).fill("11111111111111");
    await expect(page.getByText("CNPJ inválido. Confira os números.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Salvar", exact: true })).toBeEnabled();
    await semErroDeRuntime(page);
  });

  test("foto menor que o mínimo do campo avisa antes de enviar", async ({ page }) => {
    const envios: string[] = [];
    await page.route("**/api/media/**", (rota) => {
      envios.push(rota.request().url());
      return rota.abort();
    });
    await abrirEditor(page, "grupo-vip", /^Fotos/);
    const campo = page.getByRole("group", { name: "Peça 1", exact: true });
    await campo.locator('input[type="file"]').setInputFiles({ name: "pequena.png", mimeType: "image/png", buffer: await png(page, 200, 200) });

    await expect(campo.getByRole("alert")).toContainText("A foto tem 200 × 200 px e este espaço pede pelo menos 320 × 320 px.");
    await expect(campo.getByRole("button", { name: "Usar assim mesmo" })).toBeVisible();
    expect(envios).toHaveLength(0);
    await semErroDeRuntime(page);
  });

  test("link de vídeo recusado mostra os aceitos e não vai para o rascunho", async ({ page }) => {
    const patches = await abrirEditor(page, "quiz", /^A loja/);
    const video = page.getByLabel(/^Vídeo da loja/);
    await video.fill("https://exemplo.com/video");
    await expect(page.getByText("Este link não serve. Use um do YouTube, do Vimeo")).toBeVisible();

    // Outro campo salva: prova que o salvamento rodou e que o link recusado ficou de fora.
    await page.locator("#campo-loja_titulo").fill("A nossa loja");
    await expect.poll(() => patches.length).toBeGreaterThan(0);
    expect(patches.at(-1)?.rascunho.loja_video).toEqual(modeloPronto("quiz")!.modelo.exemplo.loja_video);
    await expect(video).toHaveValue("https://exemplo.com/video");
    await semErroDeRuntime(page);
  });

  test("em 390px, os dados da loja e as fotos não rolam de lado", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await interceptarDados(page);
    await abrirDados(page);
    await semRolagemDeLado(page);

    await abrirEditor(page, "grupo-vip", /^Fotos/);
    await expect(page.getByRole("group", { name: "Peça 1", exact: true })).toBeVisible();
    await semRolagemDeLado(page);
  });
});
