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

type Opcoes = {
  liberada?: boolean;
  conflito?: boolean;
  perderPrimeiraResposta?: boolean;
  /** A página já está no ar, na versão 1. */
  publicada?: boolean;
  /** A regra de brinde que a Yampi tem e a página recusou. */
  brinde?: { modelo: "loja" | "produto" | "inicio"; recusado: "desativado" | "restricao" };
};

/** O que as rotas de publicação receberam. */
type Pedidos = { publicar: { rev: number; confirmar?: string[] }[]; situacao: { rev: number; situacao: string }[] };

const URL_NO_AR = "https://www.girumo.com.br/s/loja-exemplo/grupo-vip";

async function interceptar(page: Page, o: Opcoes = {}, pedidos: Pedidos = { publicar: [], situacao: [] }): Promise<Patch[]> {
  const patches: Patch[] = [];
  /** O que o "banco" tem. */
  let gravado = { rev: 1, rascunho: undefined as Record<string, unknown> | undefined, escondidas: [] as string[] };
  const id = o.brinde?.modelo ?? "grupo-vip";
  const modelo = modeloPronto(id)?.modelo;
  expect(modelo, `o modelo ${id} precisa estar no registro`).toBeTruthy();

  let situacao = o.publicada ? "no_ar" : "rascunho";
  const foto = () => ({ conteudo: gravado.rascunho ?? modelo!.exemplo, escondidas: gravado.escondidas, versaoDoModelo: modelo!.versao });
  await page.route(`**/api/site/paginas/${ID}/publicar`, (rota) => {
    const corpo = rota.request().postDataJSON() as Pedidos["publicar"][number];
    pedidos.publicar.push(corpo);
    if (!corpo.confirmar?.length) {
      const falta = { parte: "topo", campo: "faixa", nome: "Texto da faixa", motivo: "promessa", confirmar: "faixa", frases: ["Frete grátis"] };
      return rota.fulfill({ status: 422, json: { error: "Ainda falta preencher.", motivo: "pendencias", faltas: [falta], rev: gravado.rev } });
    }
    gravado = { ...gravado, rev: gravado.rev + 2 };
    return rota.fulfill({ json: { rev: gravado.rev, versao: 1, url: URL_NO_AR, situacao: "no_ar", avisos: [] } });
  });
  await page.route(`**/api/site/paginas/${ID}/situacao`, (rota) => {
    const corpo = rota.request().postDataJSON() as Pedidos["situacao"][number];
    pedidos.situacao.push(corpo);
    situacao = corpo.situacao;
    gravado = { ...gravado, rev: gravado.rev + 1 };
    return rota.fulfill({ json: { rev: gravado.rev, situacao } });
  });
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
      if (o.conflito || corpo.rev !== gravado.rev) return rota.fulfill({ status: 409, json: CONFLITO });
      gravado = { rev: corpo.rev + 1, rascunho: corpo.rascunho, escondidas: corpo.escondidas };
      // Gravou, mas a resposta não chega ao navegador.
      if (o.perderPrimeiraResposta && patches.length === 1) return rota.abort("failed");
      return rota.fulfill({ json: { rev: gravado.rev } });
    }
    return rota.fulfill({
      json: {
        pagina: {
          id: ID, caminho: "/grupo-vip", nome: "Página de exemplo", modelo: id, situacao,
          rascunho: gravado.rascunho ?? modelo!.exemplo, escondidas: gravado.escondidas, rev: gravado.rev,
          versaoDoModelo: modelo!.versao, versao: o.publicada ? 1 : null, confirmadas: [], busca: {},
        },
        marca: {
          nome: "Loja Exemplo", logo: null, cores: { principal: "", destaque: "", fundo: "", texto: "" },
          cnpj: null, endereco: null, whatsapp: null, instagram: null, politicas: [],
        },
        endereco: "loja-exemplo",
        campanhas: [],
        chats: [],
        paginas: [{ caminho: "/grupo-vip", nome: "Página de exemplo", situacao }],
        redirecionamentos: {},
        publicada: o.publicada ? foto() : null,
        dominio: null,
        dominioDoSite: null,
        ...(o.brinde ? { brindeRecusado: o.brinde.recusado } : {}),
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
    await page.locator("#campo-titulo").fill("Coleção nova da {loja}");

    await expect.poll(() => htmlDaPrevia(page)).toContain("Coleção nova da Loja Exemplo");
    await expect.poll(() => patches.length).toBeGreaterThan(0);
    expect(patches.at(-1)).toMatchObject({ rev: 1, rascunho: { titulo: "Coleção nova da {loja}" }, escondidas: [] });
    await expect(page.getByText("Rascunho salvo", { exact: true })).toBeVisible();
    await semErroDeRuntime(page);
  });

  test("no computador, a prévia e a lista de partes continuam à vista no fim dos campos", async ({ page }) => {
    await interceptar(page);
    await page.setViewportSize({ width: 1366, height: 700 });
    await abrirEditor(page);
    const partes = page.getByRole("navigation", { name: "Partes da página" });
    await expect.poll(() => htmlDaPrevia(page)).toContain('data-parte="chamada"');
    // Sem rolagem lisa: a posição que se mede é a final.
    await page.addStyleTag({ content: "html{scroll-behavior:auto!important}" });
    const rolou = await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      return window.scrollY;
    });
    expect(rolou).toBeGreaterThan(400);
    const barra = await page.getByTestId("painel-barra").boundingBox();
    for (const alvo of [previa(page).locator("xpath=../.."), partes]) {
      const caixa = await alvo.boundingBox();
      expect(caixa!.y).toBeGreaterThanOrEqual(barra!.y + barra!.height);
      expect(caixa!.y + caixa!.height).toBeLessThanOrEqual(700);
    }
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
    await expect(page.locator("#campo-titulo")).toBeVisible();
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

  test("resposta perdida não vira conflito: o que foi escrito depois é salvo", async ({ page }) => {
    const patches = await interceptar(page, { perderPrimeiraResposta: true });
    await abrirEditor(page);
    const faixa = page.getByLabel("Texto da faixa");
    await faixa.fill("Primeira frase");
    await expect(page.getByText("Não salvou", { exact: true })).toBeVisible();

    await faixa.fill("Segunda frase");
    await expect(page.getByText("Rascunho salvo", { exact: true })).toBeVisible();
    await expect(page.getByText("Outra pessoa salvou antes", { exact: false })).toHaveCount(0);
    await expect(faixa).toHaveValue("Segunda frase");
    // O envio com o `rev` antigo leva 409; a conferência adota o 2 e manda de novo.
    expect(patches.map((p) => p.rev)).toEqual([1, 1, 2]);
    expect(patches.at(-1)?.rascunho).toMatchObject({ faixa: "Segunda frase" });
  });

  test("campo inválido em outra parte: a situação diz onde e leva até lá", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const patches = await interceptar(page);
    await abrirEditor(page);
    const faixa = page.getByLabel("Texto da faixa");
    // O `maxlength` não deixa passar digitando: tirado aqui para produzir o erro.
    await faixa.evaluate((el) => el.removeAttribute("maxlength"));
    await faixa.fill("a".repeat(91));

    const partes = page.getByRole("navigation", { name: "Partes da página" });
    await expect(partes.getByRole("button", { name: /^Faixa do topo.*corrigir 1 campo/ })).toBeVisible();
    await partes.getByRole("button", { name: /^Chamada/ }).click();
    await page.getByRole("tab", { name: "Prévia" }).click();

    await page.getByRole("button", { name: "Corrija Texto da faixa em Faixa do topo" }).click();
    await expect(page.getByRole("tab", { name: "Campos" })).toHaveAttribute("aria-selected", "true");
    await expect(faixa).toBeFocused();
    expect(patches).toHaveLength(0);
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

  test("no celular, o título da parte escolhida fica acima da barra de baixo", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await interceptar(page);
    await abrirEditor(page);
    const partes = page.getByRole("navigation", { name: "Partes da página" }).getByRole("button");
    const barra = page.getByTestId("painel-mobile-nav");
    // Com o título atrás da barra, o navegador o dava por visível e não rolava. Isso depende da altura da tela.
    for (const altura of [640, 700, 760, 820, 880]) {
      await page.setViewportSize({ width: 390, height: altura });
      for (const i of [1, 2, (await partes.count()) - 1]) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await partes.nth(i).click();
        const titulo = page.locator("h2:focus");
        await expect(titulo).toBeVisible();
        const sobra = async () => {
          const [t, b] = [(await titulo.boundingBox())!, (await barra.boundingBox())!];
          return Math.min(t.y, b.y - t.y - t.height);
        };
        await expect.poll(sobra, { message: `parte ${i} em ${altura}px` }).toBeGreaterThanOrEqual(0);
      }
    }
  });

  test("publicar: a pendência leva ao campo, a promessa é confirmada e a página vai ao ar", async ({ page }) => {
    const pedidos: Pedidos = { publicar: [], situacao: [] };
    await interceptar(page, {}, pedidos);
    await abrirEditor(page);
    await page.getByRole("button", { name: "Publicar", exact: true }).dblclick();

    const falta = page.getByRole("dialog", { name: "Falta para publicar" });
    await expect(falta).toContainText("Frete grátis");
    expect(pedidos.publicar).toEqual([{ rev: 1 }]);
    await falta.getByRole("button", { name: "Ir para Texto da faixa em Faixa do topo" }).click();
    await expect(falta).toHaveCount(0);
    await expect(page.getByLabel("Texto da faixa")).toBeFocused();

    await page.getByRole("button", { name: "Publicar", exact: true }).click();
    await expect(falta.getByRole("button", { name: "Publicar", exact: true })).toBeDisabled();
    await falta.getByLabel("É verdade na minha loja").check();
    await falta.getByRole("button", { name: "Publicar", exact: true }).click();

    const noAr = page.getByRole("dialog", { name: "Sua página está no ar" });
    await expect(noAr).toContainText(URL_NO_AR);
    await expect(noAr.getByRole("link", { name: "Abrir" })).toHaveAttribute("rel", "noopener");
    expect(pedidos.publicar.at(-1)).toEqual({ rev: 1, confirmar: ["faixa"] });
    await noAr.getByRole("button", { name: "Fechar" }).last().click();
    await expect(page.getByText("No ar", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publicar mudanças" })).toBeVisible();
    await semErroDeRuntime(page);
  });

  test("pausar pede confirmação e diz o que o visitante vai ver", async ({ page }) => {
    const pedidos: Pedidos = { publicar: [], situacao: [] };
    await interceptar(page, { publicada: true }, pedidos);
    await abrirEditor(page);
    await page.getByRole("button", { name: "Pausar", exact: true }).click();
    const pergunta = page.getByRole("dialog", { name: "Pausar a página?" });
    await expect(pergunta).toContainText("Página não encontrada.");
    expect(pedidos.situacao).toHaveLength(0);
    await pergunta.getByRole("button", { name: "Pausar" }).click();
    await expect(page.getByText("Pausada", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Voltar ao ar" })).toBeFocused();
    expect(pedidos.situacao).toEqual([{ rev: 1, situacao: "pausada" }]);
  });

  test("no celular, o cabeçalho e o cartão da página não passam da largura", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await interceptar(page, { publicada: true });
    await abrirEditor(page);
    await expect(page.getByRole("heading", { name: "Página inteira" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publicar mudanças" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });

  test("tirar do Google: pelo teclado, com alvo de 44px, e salva junto com a busca", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await interceptar(page, { publicada: true });
    let corpo: unknown;
    await page.route(`**/api/site/paginas/${ID}/busca`, (rota) => {
      corpo = rota.request().postDataJSON();
      return rota.fulfill({ json: { rev: 2 } });
    });
    await abrirEditor(page);
    const chave = page.getByRole("switch", { name: "Aparecer no Google" });
    await expect(chave).toBeChecked();
    await expect(chave).toHaveAccessibleDescription("Só aparecem na busca as páginas no domínio próprio da sua loja.");

    // O alvo vai 8px além do desenho, em cima e embaixo.
    await chave.scrollIntoViewIfNeeded();
    const caixa = (await chave.boundingBox())!;
    for (const y of [caixa.y - 8, caixa.y + caixa.height + 8]) {
      expect(await page.evaluate(([x, alto]) => document.elementFromPoint(x, alto)?.id, [caixa.x + caixa.width / 2, y])).toBe("modelo-busca-aparecer");
    }

    await chave.press("Space");
    await expect(chave).not.toBeChecked();
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect.poll(() => corpo).toMatchObject({ rev: 1, aparecer: false });
    await expect(page.getByText("Salvo.", { exact: true })).toBeVisible();
    await expect(chave).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Salvar", exact: true })).toBeDisabled();
    await semErroDeRuntime(page);
  });

  test("a lista diz qual página está fora do Google", async ({ page }) => {
    await interceptar(page);
    const linha = { modelo: "grupo-vip", situacao: "no_ar", atualizadaEm: "2026-12-01T12:00:00Z" };
    await page.route("**/api/site", (rota) =>
      rota.fulfill({
        json: {
          modelos: [],
          paginas: [
            { ...linha, id: ID, caminho: "/so-anuncio", nome: "Página de anúncio", foraDoGoogle: true },
            { ...linha, id: "44444444-4444-4444-8444-444444444444", caminho: "/grupo-vip", nome: "Página aberta" },
          ],
        },
      }),
    );
    await page.goto("/painel/pages");
    await expect(page.getByRole("link", { name: "Abrir Página de anúncio" })).toContainText("Fora do Google", { timeout: 30_000 });
    await expect(page.getByRole("link", { name: "Abrir Página aberta" })).not.toContainText("Fora do Google");
    await semErroDeRuntime(page);
  });

  for (const [modelo, parte, recusado, frase] of [
    ["loja", "Brinde", "desativado", "mas ele está desligado lá. Ligue na Yampi: se as datas, o estoque e a regra deixarem, ele aparece aqui."],
    ["produto", "Sacola", "restricao", ". A regra dele na Yampi é de um tipo que a página ainda não mostra."],
  ] as const) {
    test(`brinde recusado pela Yampi: o aviso em "${parte}" cabe em 390 px (${modelo})`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 800 });
      await interceptar(page, { brinde: { modelo, recusado } });
      await abrirEditor(page);
      const aviso = page.getByText("Tem um brinde cadastrado na Yampi");
      await expect(aviso).toHaveCount(0);
      await page.getByRole("navigation", { name: "Partes da página" }).getByRole("button", { name: new RegExp(`^${parte}`) }).click();
      await expect(aviso).toContainText(frase);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await aviso.scrollIntoViewIfNeeded();
      await page.screenshot({ path: test.info().outputPath(`aviso-brinde-${modelo}-390.png`) });
      await semErroDeRuntime(page);
    });
  }
});
