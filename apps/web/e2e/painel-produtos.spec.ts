import { expect, test, type Page } from "@playwright/test";

import { exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

/**
 * Tela Produtos (Jornada M8).
 *
 * As rotas `/api/site/*` e `/api/jornada/*` são respondidas aqui, com dados inventados: a loja de QA não tem
 * `site_enabled` nem Yampi. As rotas de verdade têm teste próprio em `src/app/api/site/produtos`.
 */

const HOSTIL = '<img src=x onerror="window.__furou=1">';
const FOTO = "https://images.yampi.me/exemplo.png";
const PONTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBQIBqxGZ7wAAAABJRU5ErkJggg==",
  "base64",
);
const SEM_ORDEM = { resumo: null, selo: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] as string[], descricaoDasFotos: {}, tituloNaBusca: null as string | null };
const VITRINE = { ...SEM_ORDEM, ordem: null as number | null };

type Sku = Record<string, unknown> & { sku: string; vitrine: typeof VITRINE };

function sku(n: number, produto: string, nome: string, extra: Record<string, unknown> = {}): Sku {
  return {
    sku: String(n), produto, nome, slug: `produto-${produto}`, preco: 100, precoPromocional: null, temEstoque: true, categoria: "Conjuntos",
    fotos: [{ url: FOTO, alt: "" }], vitrine: VITRINE, ativo: true, estoque: 3, temLink: true, atualizadoEm: "2026-12-20T10:00:00Z", ...extra,
  };
}

const CATALOGO: Sku[] = [
  ...["P", "M", "G", "GG", "XG"].map((t, i) => sku(101 + i, "11", `Conjunto Exemplo - ${t}`)),
  sku(201, "22", HOSTIL, { preco: 0, fotos: [] }),
  sku(301, "33", "Vestido Exemplo", { temEstoque: false, estoque: 0 }),
];

type Opcoes = {
  produtos?: Sku[];
  liberada?: boolean;
  conectada?: boolean;
  jornada?: boolean;
  falha?: string;
  atualizar?: { status: number; corpo: object };
};

type Gravacao = { sku: string; corpo: Record<string, unknown> };

async function interceptar(page: Page, o: Opcoes = {}) {
  const gravacoes: Gravacao[] = [];
  const cortes: string[] = [];
  const ordens: { sku: string; ordem: number }[] = [];
  const liberada = o.liberada !== false;
  await page.route("https://images.yampi.me/**", (r) => r.fulfill({ body: PONTO, contentType: "image/png" }));
  await page.route("**/api/site/status", (r) => r.fulfill({ json: { enabled: liberada } }));
  await page.route("**/api/jornada/status", (r) => r.fulfill({ json: o.jornada ? { enabled: true, temVisita: true } : { enabled: false } }));
  await page.route("**/api/jornada/cortes*", (r) => {
    cortes.push(r.request().url());
    return r.fulfill({
      json: { linhas: [{ chave: "conjunto exemplo - p", detalhe: null, viram: 2140, naSacola: 186, pedidos: 38, vendido: 20406 }], total: 1 },
    });
  });
  await page.route("**/api/site/produtos", (r) =>
    liberada
      ? r.fulfill({
          json: {
            conectada: o.conectada !== false,
            atualizacao: { atualizadoEm: o.conectada === false ? null : "2026-12-20T10:00:00Z", emAndamento: false, pulados: 0, erro: null },
            produtos: o.produtos ?? CATALOGO,
            paginas: [{ id: "33333333-3333-4333-8333-333333333333", nome: "Comprar", caminho: "/comprar", noAr: true, skus: ["101"], todos: false }],
          },
        })
      : r.fulfill({ status: 403, json: { error: "Páginas prontas não liberadas para a loja." } }),
  );
  await page.route("**/api/site/produtos/*", (r) => {
    const id = new URL(r.request().url()).pathname.split("/").pop()!;
    if (id === "atualizar") {
      const a = o.atualizar ?? { status: 200, corpo: { parcial: false, lidos: 7, pulados: 0 } };
      return r.fulfill({ status: a.status, json: a.corpo });
    }
    const corpo = r.request().postDataJSON() as Record<string, unknown>;
    if (id === "ordem") {
      const { ordens: pedidas } = corpo as { ordens: { sku: string; ordem: number }[] };
      ordens.push(...pedidas);
      return r.fulfill({ json: { salvos: pedidas.map((p) => p.sku) } });
    }
    gravacoes.push({ sku: id, corpo });
    return id === o.falha ? r.fulfill({ status: 500, json: { error: "x" } }) : r.fulfill({ json: { vitrine: { ordem: null, ...corpo } } });
  });
  return { gravacoes, cortes, ordens };
}

async function abrir(page: Page) {
  const resposta = await page.goto("/painel/produtos");
  await expect(page.getByRole("heading", { level: 1, name: "Produtos" })).toBeVisible({ timeout: 30_000 });
  return resposta!;
}

async function abrirMenuMais(page: Page) {
  // O aviso de ambiente local cobre a barra.
  const banner = page.getByRole("button", { name: "Fechar banner dev" });
  if (await banner.isVisible()) await banner.click();
  await page.getByTestId("painel-barra").getByRole("button", { name: "Mais" }).click();
}

const lista = (page: Page) => page.getByRole("list", { name: "Produtos", exact: true });
const editar = (page: Page) => page.getByRole("region", { name: "Editar produto" });

test.describe("tela Produtos", () => {
  test.beforeEach(() => exigeCredenciais());

  test("loja sem as páginas liberadas não vê a tela nem o item no menu", async ({ page }) => {
    await interceptar(page, { liberada: false });
    await abrir(page);
    await expect(page.getByText("ainda não está liberada para a sua loja")).toBeVisible();
    await expect(lista(page)).toHaveCount(0);
    await abrirMenuMais(page);
    await expect(page.getByTestId("painel-menu-mais").getByRole("link", { name: "Páginas" })).toBeVisible();
    await expect(page.getByTestId("painel-menu-mais").getByRole("link", { name: "Produtos" })).toHaveCount(0);
    await semErroDeRuntime(page);
  });

  test("uma linha por produto, foto da Yampi pela CSP, preço sem edição e onde aparece", async ({ page }) => {
    await interceptar(page);
    const resposta = await abrir(page);
    expect(resposta.headers()["content-security-policy"]).toContain("https://images.yampi.me");
    await expect(lista(page).getByRole("listitem")).toHaveCount(3);
    const foto = lista(page).locator("img").first();
    await expect.poll(() => foto.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await lista(page).getByRole("button", { name: /^Conjunto Exemplo/ }).click();
    await expect(editar(page).getByText("vem da Yampi", { exact: true })).toBeVisible();
    await expect(editar(page).getByRole("link", { name: "/comprar" })).toBeVisible();
    // Só o que é da loja tem campo.
    await expect(editar(page).getByLabel(/preço|estoque|custo/i)).toHaveCount(0);
    await expect(editar(page).getByRole("spinbutton")).toHaveCount(0);
    await expect(page.getByText(/Custo/)).toHaveCount(0);
    await abrirMenuMais(page);
    await expect(page.getByTestId("painel-menu-mais").getByRole("link", { name: "Produtos" })).toBeVisible();
  });

  test("produto com 5 tamanhos salvo uma vez grava os 5", async ({ page }) => {
    const { gravacoes } = await interceptar(page);
    await abrir(page);
    await lista(page).getByRole("button", { name: /^Conjunto Exemplo/ }).click();
    await editar(page).getByLabel("Selo").fill("Mais vendido");
    await editar(page).getByLabel("O que vem (um item por linha)").fill("1 blusa\n\n1 short");
    await editar(page).getByLabel("Título no Google").fill("Conjunto no atacado por {preço}");
    await editar(page).getByRole("button", { name: "Salvar" }).click();
    await expect(editar(page).getByRole("alert")).toContainText("{preço} não funciona");
    await editar(page).getByLabel("Título no Google").fill("Conjunto no atacado por {preco}");
    await editar(page).getByRole("button", { name: "Salvar" }).click();
    await expect(editar(page).getByText("Salvo nas 5 variações.")).toBeVisible();
    expect(gravacoes.map((g) => g.sku).sort()).toEqual(["101", "102", "103", "104", "105"]);
    // O salvar de textos não leva `ordem`: não passa por cima da que outra aba salvou.
    const textos = { selo: "Mais vendido", noKit: ["1 blusa", "1 short"], tituloNaBusca: "Conjunto no atacado por {preco}" };
    for (const g of gravacoes) expect(g.corpo).toEqual({ ...SEM_ORDEM, ...textos });
  });

  test("diz qual variação não salvou", async ({ page }) => {
    await interceptar(page, { falha: "103" });
    await abrir(page);
    await lista(page).getByRole("button", { name: /^Conjunto Exemplo/ }).click();
    await editar(page).getByLabel("Selo").fill("Novo");
    await editar(page).getByRole("button", { name: "Salvar" }).click();
    await expect(editar(page).getByRole("alert")).toContainText("Não salvou em 1 de 5: G.");
    await expect(editar(page).getByLabel("Selo")).toHaveValue("Novo");
  });

  test("sem preço, sem foto e com nome hostil: tudo vira texto; custo só quando vem", async ({ page }) => {
    await interceptar(page);
    await abrir(page);
    const linha = lista(page).getByRole("listitem").filter({ hasText: HOSTIL });
    await expect(linha).toContainText("Sem preço");
    await expect(linha.getByRole("img", { name: "Sem foto" })).toBeVisible();
    expect(await page.evaluate(() => (window as { __furou?: number }).__furou)).toBeUndefined();

    await page.unroute("**/api/site/produtos");
    await page.route("**/api/site/produtos", (r) =>
      r.fulfill({
        json: {
          conectada: true, atualizacao: { atualizadoEm: null, emAndamento: false, pulados: 0, erro: null }, paginas: [],
          produtos: [sku(1, "1", "Peça com custo", { custo: 40 })],
        },
      }),
    );
    await page.reload();
    await expect(editar(page).getByText("Custo R$ 40,00")).toBeVisible({ timeout: 30_000 });
  });

  test("Jornada desligada: sem colunas e sem pedido; ligada: números ou traço", async ({ page }) => {
    const desligada = await interceptar(page);
    await abrir(page);
    await expect(lista(page).getByRole("listitem")).toHaveCount(3);
    await expect(page.getByText(/Viram|Vendido|Na sacola|Compraram/)).toHaveCount(0);
    expect(desligada.cortes).toEqual([]);

    await page.unrouteAll();
    await interceptar(page, { jornada: true });
    await page.reload();
    const conjunto = lista(page).getByRole("listitem").filter({ hasText: "Conjunto Exemplo" });
    await expect(conjunto).toContainText("R$ 20.406,00", { timeout: 30_000 });
    await expect(conjunto).toContainText("2.140");
    await expect(lista(page).getByRole("listitem").filter({ hasText: "Vestido Exemplo" }).locator("dd").first()).toHaveText("—");
  });

  test("ordena pelo teclado e arrastando; com busca ou filtro, não ordena", async ({ page }) => {
    const { gravacoes, ordens } = await interceptar(page);
    await abrir(page);
    const nomes = () => lista(page).getByRole("listitem").evaluateAll((ls) => ls.map((l) => l.getAttribute("data-produto")));
    await expect(lista(page).getByRole("listitem")).toHaveCount(3);
    const antes = await nomes();
    const primeiro = lista(page).getByRole("listitem").first();
    await primeiro.getByRole("button", { name: /^Descer / }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(nomes).toEqual([antes[1], antes[0], antes[2]]);
    // O foco acompanha o produto que mudou de lugar.
    await expect(page.locator(`#produto-${antes[0]}-descer`)).toBeFocused();
    // Só a ordem sai da tela: nenhum texto é regravado.
    await expect.poll(() => ordens.length).toBeGreaterThan(0);
    for (const o of ordens) expect(Object.keys(o).sort()).toEqual(["ordem", "sku"]);
    expect(gravacoes).toEqual([]);

    await lista(page).locator(`[data-produto="${antes[2]}"]`).dragTo(lista(page).locator(`[data-produto="${antes[1]}"]`));
    await expect.poll(nomes).toEqual([antes[2], antes[1], antes[0]]);

    await page.getByRole("button", { name: /^Sem estoque/ }).click();
    await expect(lista(page).getByRole("listitem")).toHaveCount(1);
    await expect(lista(page).getByRole("button", { name: /^(Subir|Descer) / })).toHaveCount(0);
    await page.getByRole("button", { name: /^Todos/ }).click();
    await page.getByRole("searchbox", { name: "Buscar produto" }).fill("exemplo gg");
    await expect(lista(page).getByRole("listitem")).toHaveCount(1);
  });

  test("Buscar na Yampi agora diz o que houve; loja sem Yampi vê como conectar", async ({ page }) => {
    await interceptar(page, { atualizar: { status: 429, corpo: { error: "Os produtos estão sendo atualizados ou acabaram de ser. Tente em 2 minutos." } } });
    await abrir(page);
    await page.getByRole("button", { name: "Buscar na Yampi agora" }).click();
    await expect(page.getByText("Tente em 2 minutos.")).toBeVisible();

    await page.unrouteAll();
    await interceptar(page, { conectada: false, produtos: [] });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Conecte a Yampi" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("link", { name: "Abrir Integrações" })).toHaveAttribute("href", "/painel/configuracoes?secao=integracoes");
    await expect(page.getByRole("button", { name: "Buscar na Yampi agora" })).toHaveCount(0);
  });

  test("2.000 SKUs: desenha 50 produtos por vez", async ({ page }) => {
    await interceptar(page, { produtos: Array.from({ length: 2000 }, (_, i) => sku(i + 1, String(i + 1), `Peça ${String(i + 1).padStart(4, "0")}`, { fotos: [] })) });
    await abrir(page);
    await expect(lista(page).getByRole("listitem")).toHaveCount(50);
    await page.getByRole("button", { name: "Mostrar mais (1950 restantes)" }).click();
    await expect(lista(page).getByRole("listitem")).toHaveCount(100);
    await page.getByRole("searchbox", { name: "Buscar produto" }).fill("Peça 1999");
    await expect(lista(page).getByRole("listitem")).toHaveCount(1);
  });

  test("em 390 px o formulário abre numa folha e nada passa da largura", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await interceptar(page, { jornada: true });
    await abrir(page);
    await expect(lista(page).getByRole("listitem")).toHaveCount(3);
    await expect(editar(page)).toHaveCount(0);
    const sobra = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await sobra()).toBeLessThanOrEqual(0);
    await lista(page).getByRole("button", { name: /^Conjunto Exemplo/ }).click();
    const folha = page.getByTestId("folha-do-produto");
    await expect(folha.getByRole("button", { name: "Salvar" })).toBeVisible();
    await folha.getByRole("button", { name: "Fechar" }).click();
    await expect(folha).toHaveCount(0);
  });

  test("tamanho escondido não esconde o resto ao salvar um selo, e o visível misto é avisado", async ({ page }) => {
    const produtos = CATALOGO.map((v) => (v.sku === "101" ? { ...v, vitrine: { ...VITRINE, visivel: false }, temLink: false } : v));
    const { gravacoes } = await interceptar(page, { produtos });
    await abrir(page);
    await lista(page).getByRole("button", { name: /^Conjunto Exemplo/ }).click();
    await expect(editar(page).getByText("umas visíveis, outras escondidas")).toBeVisible();
    await expect(editar(page).getByText("sem link de pagamento")).toHaveCount(1);
    const visivel = editar(page).getByLabel("Visível nas páginas");
    expect(await visivel.evaluate((c: HTMLInputElement) => c.indeterminate)).toBe(true);
    await editar(page).getByLabel("Selo").fill("Novo");
    await expect(lista(page).getByText("não salvo")).toBeVisible();
    await editar(page).getByRole("button", { name: "Salvar" }).click();
    await expect(editar(page).getByText("Salvo nas 5 variações.")).toBeVisible();
    expect(gravacoes.map((g) => [g.sku, g.corpo.visivel]).sort()).toEqual([["101", false], ["102", true], ["103", true], ["104", true], ["105", true]]);
    await expect(lista(page).getByText("não salvo")).toHaveCount(0);
  });

  test("falha continua à vista ao trocar de produto, e sair pergunta antes", async ({ page }) => {
    await interceptar(page, { falha: "103" });
    await abrir(page);
    await lista(page).getByRole("button", { name: /^Conjunto Exemplo/ }).click();
    await editar(page).getByLabel("Selo").fill("Novo");
    await editar(page).getByRole("button", { name: "Salvar" }).click();
    await lista(page).getByRole("button", { name: /^Vestido Exemplo/ }).click();
    await expect(page.getByRole("region", { name: "Lista de produtos" }).getByRole("alert")).toContainText("Não salvou tudo em Conjunto Exemplo.");
    const banner = page.getByRole("button", { name: "Fechar banner dev" });
    if (await banner.isVisible()) await banner.click();
    await page.getByTestId("painel-barra").getByRole("link", { name: "Contatos" }).click();
    await expect(page.getByText("Sair sem salvar?")).toBeVisible();
    await expect(page).toHaveURL(/\/painel\/produtos/);
  });

  test("levar ao topo avisa a posição; escondido diz que não aparece", async ({ page }) => {
    const produtos = CATALOGO.map((v) => (v.produto === "11" ? { ...v, vitrine: { ...VITRINE, visivel: false } } : v));
    await interceptar(page, { produtos });
    await abrir(page);
    await lista(page).getByRole("button", { name: /^Conjunto Exemplo/ }).click();
    await expect(editar(page).getByText("Agora não aparece em nenhuma página: está escondido.")).toBeVisible();
    await lista(page).getByRole("button", { name: "Levar Vestido Exemplo para o topo" }).click();
    await expect(page.getByText(/^Vestido Exemplo, posição 1 de 3$/)).toBeAttached();
    await expect(lista(page).getByRole("listitem").first()).toContainText("Vestido Exemplo");
    // O formulário aberto não troca quando a lista muda.
    await expect(editar(page).getByText("Conjunto Exemplo", { exact: true })).toBeVisible();
  });

  test("nome e fotos na loja: a lista mostra os dois nomes, a ordem e a descrição das fotos mudam e dá para voltar às da Yampi", async ({ page }) => {
    const fotos = ["Zm90by11bQ", "Zm90by1kb2lz"];
    const produtos = CATALOGO.map((v) => (v.produto === "11" ? { ...v, vitrine: { ...VITRINE, fotos } } : v));
    await page.route("**/_next/image*", (r) => r.fulfill({ body: PONTO, contentType: "image/png" }));
    const { gravacoes } = await interceptar(page, { produtos });
    await abrir(page);
    await lista(page).getByRole("button", { name: /^Conjunto Exemplo/ }).click();
    await editar(page).getByLabel("Nome na loja").fill("Conjunto Lua");
    await editar(page).getByText("Descrição das fotos", { exact: true }).click();
    await editar(page).getByRole("textbox", { name: "Descrição da foto 1" }).fill("Conjunto azul, de frente");
    await editar(page).getByRole("button", { name: "Passar a foto 1 para depois" }).click();
    // A descrição acompanha a foto.
    await expect(editar(page).getByRole("textbox", { name: "Descrição da foto 2" })).toHaveValue("Conjunto azul, de frente");
    await expect(editar(page).getByRole("textbox", { name: "Descrição da foto 1" })).toHaveAttribute("placeholder", "Conjunto Lua, foto 1");
    await editar(page).getByRole("button", { name: "Salvar" }).click();
    await expect(editar(page).getByText("Salvo nas 5 variações.")).toBeVisible();
    const descricaoDasFotos = { [fotos[0]]: "Conjunto azul, de frente" };
    for (const g of gravacoes) expect(g.corpo).toEqual({ ...SEM_ORDEM, nome: "Conjunto Lua", fotos: [fotos[1], fotos[0]], descricaoDasFotos });
    const linha = lista(page).getByRole("listitem").filter({ hasText: "Conjunto Lua" });
    await expect(linha).toContainText("Conjunto Exemplo");
    // A busca acha pelos dois nomes.
    for (const termo of ["lua", "exemplo gg"]) {
      await page.getByRole("searchbox", { name: "Buscar produto" }).fill(termo);
      await expect(lista(page).getByRole("listitem")).toHaveCount(1);
    }
    await editar(page).getByRole("button", { name: "Voltar para as da Yampi" }).click();
    await expect(editar(page).getByRole("button", { name: /^Tirar a foto/ })).toHaveCount(0);
  });
});
