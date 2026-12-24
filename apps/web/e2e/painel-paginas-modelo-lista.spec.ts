import { expect, test, type Page } from "@playwright/test";

import { modeloQuiz } from "../src/lib/modelos/quiz";
import type { ItemDeLista } from "../src/lib/modelos/tipos";
import { exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

/**
 * A lista com itens recolhidos do editor (Jornada M16b), com o quiz no tamanho máximo (12 perguntas, 8 respostas) no
 * celular. As rotas `/api/site` são respondidas aqui, com dado inventado.
 */

const ID = "44444444-4444-4444-8444-444444444444";
const perguntas: ItemDeLista[] = Array.from({ length: 12 }, (_, q) => ({
  pergunta: `Pergunta de exemplo ${q + 1}`,
  opcoes: Array.from({ length: 8 }, (_, r) => ({ rotulo: `Resposta ${q + 1}.${r + 1} bem comprida mesmo` })),
}));
const conteudo = { ...modeloQuiz.exemplo, perguntas };

type Patch = { rev: number; rascunho: { perguntas: ItemDeLista[] } };

async function interceptar(page: Page): Promise<Patch[]> {
  const patches: Patch[] = [];
  await page.route(`**/api/site/paginas/${ID}/publicar`, (rota) =>
    rota.fulfill({
      status: 422,
      json: {
        error: "Ainda falta preencher.", motivo: "pendencias", rev: 1 + patches.length,
        faltas: [{ parte: "perguntas", campo: "perguntas.10.opcoes.6.meio_texto", nome: "Tela do meio: texto", motivo: "falta" }],
      },
    }),
  );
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
          id: ID, caminho: "/quiz", nome: "Quiz de exemplo", modelo: "quiz", situacao: "rascunho", rascunho: conteudo,
          escondidas: [], rev: 1, versaoDoModelo: modeloQuiz.versao, versao: null, confirmadas: [], busca: {},
        },
        marca: {
          nome: "Loja Exemplo", logo: null, cores: { principal: "", destaque: "", fundo: "", texto: "" },
          cnpj: null, endereco: null, whatsapp: null, instagram: null, politicas: [],
        },
        endereco: "loja-exemplo", campanhas: [], chats: [], paginas: [], publicada: null, dominio: null,
      },
    });
  });
  return patches;
}

test.use({ viewport: { width: 390, height: 844 } });

async function abrirPerguntas(page: Page) {
  await page.goto(`/painel/pages/site/${ID}`);
  await expect(page.getByRole("heading", { level: 1, name: "Quiz de exemplo" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("navigation", { name: "Partes da página" }).getByRole("button", { name: /^Perguntas/ }).click();
}

const linha = (page: Page, caminho: string) => page.locator(`#campo-${caminho}-abre`);
const semSobraNaLargura = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

test.describe("editor: lista com itens recolhidos", () => {
  test.beforeEach(() => exigeCredenciais());

  test("abre um por vez, pelo teclado, e a lista de dentro funciona à parte", async ({ page }) => {
    await interceptar(page);
    await abrirPerguntas(page);
    const primeira = linha(page, "perguntas-0");
    const segunda = linha(page, "perguntas-1");
    await expect(primeira).toHaveAttribute("aria-expanded", "false");
    await expect(primeira).toContainText("Pergunta de exemplo 1");
    await expect(page.locator("#campo-perguntas-0-pergunta")).toBeHidden();
    await semSobraNaLargura(page);

    await primeira.press("Enter");
    await expect(primeira).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#campo-perguntas-0-pergunta")).toBeVisible();
    const resposta = linha(page, "perguntas-0-opcoes-7");
    await expect(resposta).toContainText("Resposta 1.8");
    await resposta.press("Space");
    await expect(page.locator("#campo-perguntas-0-opcoes-7-rotulo")).toBeVisible();
    await expect(primeira).toHaveAttribute("aria-expanded", "true");
    expect((await resposta.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await semSobraNaLargura(page);

    await segunda.click();
    await expect(primeira).toHaveAttribute("aria-expanded", "false");
    await expect(segunda).toHaveAttribute("aria-expanded", "true");
    await semErroDeRuntime(page);
  });

  test("reordena e apaga fechado; o que estava aberto continua aberto, com o que há dentro", async ({ page }) => {
    const patches = await interceptar(page);
    await abrirPerguntas(page);
    await linha(page, "perguntas-1").click();
    await linha(page, "perguntas-1-opcoes-2").click();

    await page.getByRole("button", { name: "Subir pergunta 2", exact: true }).click();
    await expect(linha(page, "perguntas-0")).toContainText("Pergunta de exemplo 2");
    await expect(linha(page, "perguntas-0")).toHaveAttribute("aria-expanded", "true");
    await expect(linha(page, "perguntas-1")).toHaveAttribute("aria-expanded", "false");
    await expect(linha(page, "perguntas-0-opcoes-2")).toHaveAttribute("aria-expanded", "true");

    await page.getByRole("button", { name: "Tirar pergunta 3", exact: true }).click();
    await expect(linha(page, "perguntas-2")).toContainText("Pergunta de exemplo 4");
    await expect(linha(page, "perguntas-2")).toHaveAttribute("aria-expanded", "false");
    await expect(linha(page, "perguntas-0")).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => patches.at(-1)?.rascunho.perguntas.length).toBe(11);
  });

  test("adicionar abre o item novo no primeiro campo; o que falta aparece na linha fechada", async ({ page }) => {
    await interceptar(page);
    await abrirPerguntas(page);
    await page.getByRole("button", { name: "Tirar pergunta 12", exact: true }).click();
    await page.getByRole("button", { name: "Adicionar pergunta" }).click();
    await expect(page.locator("#campo-perguntas-11-pergunta")).toBeFocused();
    await linha(page, "perguntas-11").click();
    await expect(linha(page, "perguntas-11")).toContainText("Falta preencher");
    await semSobraNaLargura(page);
  });

  test("a pendência abre os itens de fora para dentro e foca o campo", async ({ page }) => {
    await interceptar(page);
    await abrirPerguntas(page);
    await page.getByRole("button", { name: "Publicar", exact: true }).click();
    const falta = page.getByRole("dialog", { name: "Falta para publicar" });
    await falta.getByRole("button", { name: /^Ir para Tela do meio: texto/ }).click();
    await expect(page.locator("#campo-perguntas-10-opcoes-6-meio_texto")).toBeFocused();
    await expect(linha(page, "perguntas-10")).toHaveAttribute("aria-expanded", "true");
    await expect(linha(page, "perguntas-10-opcoes-6")).toHaveAttribute("aria-expanded", "true");
  });

  test("resposta só para um perfil: escolhe entre as de antes, grava o nome estável e avisa quando a apontada some", async ({ page }) => {
    const patches = await interceptar(page);
    await abrirPerguntas(page);
    await linha(page, "perguntas-1").click();
    await linha(page, "perguntas-1-opcoes-0").click();
    const quem = page.locator("#campo-perguntas-1-opcoes-0-so_para");
    await expect(quem.locator("option")).toHaveCount(9); // todo mundo e as oito da 1ª pergunta
    await quem.selectOption({ label: "Pergunta 1: Resposta 1.2 bem comprida mesmo" });
    type Opcoes = { chave?: string; so_para?: string }[];
    const opcoes = (q: number) => patches.at(-1)?.rascunho.perguntas[q].opcoes as Opcoes | undefined;
    await expect.poll(() => opcoes(1)?.[0].so_para).toBeTruthy();
    expect(opcoes(0)![1].chave).toBe(opcoes(1)![0].so_para);
    await semSobraNaLargura(page);

    await linha(page, "perguntas-0").click();
    await page.getByRole("button", { name: "Tirar resposta 2", exact: true }).first().click();
    await linha(page, "perguntas-1").click();
    await expect(page.getByText("Por isso esta aparece para todos.")).toBeVisible();
    await expect(page.locator("#campo-perguntas-1-opcoes-0-chave")).toHaveCount(0);
  });
});
