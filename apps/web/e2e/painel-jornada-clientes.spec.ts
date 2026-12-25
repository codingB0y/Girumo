import { expect, test, type Page } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";

/**
 * Resultados › Clientes (Jornada T3). As rotas são simuladas (page.route), com dados inventados. O que se mede: a lista,
 * a busca fora do endereço, a ficha, o id de pessoa unida, esquecer, a resposta atrasada, marcar a venda sem origem e a
 * tela em 390 px.
 */
test.beforeEach(() => exigeCredenciais());

const ANA = "30a70000-0000-4000-8000-0000000000a1";
const ANTIGA = "30a70000-0000-4000-8000-0000000000a9";
const BRUNA = "30a70000-0000-4000-8000-0000000000a2";

const naLista = (id: string, nome: string) => ({
  id, anonima: false, nome, telefone: "+5511900000000", codigo: "7K3F2", tipo: "pago", canal: "Instagram",
  campanha: "Campanha de teste", via: "codigo", certeza: "confirmada", faixa: 3, visitas: 2,
  primeira: "2026-12-01T12:00:00+00:00", ultima: "2026-12-20T12:00:00+00:00", pedidos: 1, vendido: 150,
});

const ficha = (id: string, nome: string) => ({
  id, anonima: false, nome, telefone: "+5511900000000", temEmail: false, codigos: ["7K3F2"], aparelhos: [],
  desde: "2026-12-01T12:00:00+00:00", grupos: [], conversas: [],
  visitas: [{
    id: "v1", em: "2026-12-02T10:00:00+00:00", ate: "2026-12-02T10:20:00+00:00", medida: true, superficie: "site",
    entrada: "loja.example/natal", tipo: "pago", canal: "Instagram", campanha: "Campanha de teste", conjunto: null,
    anuncio: null, palavra: null, via: "codigo", certeza: "confirmada", fez: [], paginas: ["/natal"],
    produtos: ["Produto de teste"], contato: null, whatsapp: null, sacola: null, pagamento: null,
    cidade: "Cidade Exemplo", estado: "SP",
  }],
  pedidos: [],
});

async function simular(page: Page) {
  const esquecidas = new Set<string>();
  const nomes: Record<string, string> = { [ANA]: "Ana Exemplo", [BRUNA]: "Bruna Exemplo" };
  await page.route("**/api/auth/me", (r) => r.fulfill({ json: { role: "owner", tenantId: "loja-de-teste", modules: [] } }));
  await page.route("**/api/jornada/status", (r) => r.fulfill({ json: { enabled: true, temVisita: true } }));
  await page.route("**/api/jornada/pessoas", (r) => {
    const { q } = r.request().postDataJSON() as { q: string };
    const pessoas = Object.entries(nomes)
      .filter(([id, nome]) => !esquecidas.has(id) && nome.toLowerCase().includes(q.toLowerCase()))
      .map(([id, nome]) => naLista(id, nome));
    return r.fulfill({ json: { periodo: { de: "2026-12-01", ate: "2026-12-20" }, pessoas, proxima: null } });
  });
  await page.route("**/api/jornada/pessoas/*", (r) => {
    const pedido = new URL(r.request().url()).pathname.split("/").pop()!;
    const id = pedido === ANTIGA ? ANA : pedido;
    return r.fulfill({ json: { pessoa: ficha(id, nomes[id] ?? "Pessoa de teste") } });
  });
  await page.route("**/api/jornada/pessoas/*/esquecer", (r) => {
    esquecidas.add(new URL(r.request().url()).pathname.split("/").at(-2)!);
    return r.fulfill({ json: { ok: true } });
  });
}

const linha = (page: Page, nome: string) => page.getByRole("list", { name: "Pessoas" }).getByRole("button", { name: new RegExp(nome) });

test("lista, busca fora do endereço e ficha", async ({ page }) => {
  await simular(page);
  const enderecos: string[] = [];
  page.on("request", (r) => enderecos.push(r.url()));
  await page.goto("/painel/resultados/clientes", { waitUntil: "load" });
  await expect(page.getByRole("link", { name: "Clientes", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(linha(page, "Bruna Exemplo")).toBeVisible();

  await page.getByLabel("Quem é essa pessoa?").fill("Ana");
  await expect(linha(page, "Bruna Exemplo")).toHaveCount(0);
  await expect(page.getByText("1 pessoa na lista")).toBeVisible();
  expect(page.url()).not.toContain("Ana");
  expect(enderecos.filter((u) => /[?&]q=|=Ana\b/.test(u))).toEqual([]);

  await linha(page, "Ana Exemplo").click();
  await expect(page).toHaveURL(new RegExp(`pessoa=${ANA}`));
  await expect(page.getByRole("heading", { name: "Ana Exemplo" })).toBeFocused();
  await expect(page.getByRole("heading", { name: "O caminho" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Chamar no WhatsApp" })).toHaveAttribute("rel", "noopener noreferrer");
});

test("o id de pessoa unida dá lugar ao de quem ficou", async ({ page }) => {
  await simular(page);
  await page.goto(`/painel/resultados/clientes?pessoa=${ANTIGA}`, { waitUntil: "load" });
  await expect(page.getByRole("heading", { name: "Ana Exemplo" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`pessoa=${ANA}`));
});

test("esquecer tira a pessoa da lista", async ({ page }) => {
  await simular(page);
  await page.goto("/painel/resultados/clientes", { waitUntil: "load" });
  await linha(page, "Ana Exemplo").click();
  await page.getByRole("button", { name: "Esquecer esta pessoa" }).click();
  const dialogo = page.getByRole("dialog", { name: "Esquecer esta pessoa" });
  await dialogo.getByLabel(/Digite ESQUECER/).fill("ESQUECER");
  await dialogo.getByRole("button", { name: "Esquecer", exact: true }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(linha(page, "Ana Exemplo")).toHaveCount(0);
  await expect(linha(page, "Bruna Exemplo")).toBeVisible();
  await expect(page).not.toHaveURL(/pessoa=/);
  await expect(page.getByLabel("Quem é essa pessoa?")).toBeFocused();
});

/** Segura o `POST` até o teste soltar: a resposta que chega com outra pessoa aberta. */
async function segurar(page: Page, rota: string, json: object) {
  let soltar!: () => void;
  const solto = new Promise<void>((pronto) => (soltar = pronto));
  await page.route(rota, async (r) => {
    await solto;
    await r.fulfill({ json });
  });
  return soltar;
}

test("esquecer que demora: não dá para fechar, e a resposta não troca quem está aberta", async ({ page }) => {
  await simular(page);
  const soltar = await segurar(page, "**/api/jornada/pessoas/*/esquecer", { ok: true });
  await page.goto("/painel/resultados/clientes", { waitUntil: "load" });
  await linha(page, "Ana Exemplo").click();
  await page.getByRole("button", { name: "Esquecer esta pessoa" }).click();
  const dialogo = page.getByRole("dialog", { name: "Esquecer esta pessoa" });
  await dialogo.getByLabel(/Digite ESQUECER/).fill("ESQUECER");
  await dialogo.getByRole("button", { name: "Esquecer", exact: true }).click();
  await dialogo.getByRole("button", { name: "Fechar" }).click();
  await page.keyboard.press("Escape");
  await expect(dialogo).toBeVisible();

  // Só o "voltar" do navegador sai dali. A resposta que chega depois não mexe na Bruna.
  await page.goBack();
  await linha(page, "Bruna Exemplo").click();
  await expect(page.getByRole("heading", { name: "Bruna Exemplo" })).toBeVisible();
  soltar();
  await expect(page.getByText("Pessoa esquecida.")).toBeAttached();
  await expect(page).toHaveURL(new RegExp(`pessoa=${BRUNA}`));
  await expect(page.getByRole("heading", { name: "Bruna Exemplo" })).toBeVisible();
});

test("venda ligada que demora: a ficha de quem está aberta não vira carregamento sem fim", async ({ page }) => {
  await simular(page);
  await page.route(`**/api/jornada/pessoas/${ANA}`, (r) => r.fulfill({
    json: {
      pessoa: {
        ...ficha(ANA, "Ana Exemplo"),
        pedidos: [{
          id: "d1", pedidoId: "30a70000-0000-4000-8000-0000000000e1", em: "2026-12-03T10:00:00+00:00", valor: 100,
          situacao: "paga", origem: "bling", primeira: true, contada: null, itens: null, ultimo: null, primeiro: null,
        }],
      },
    },
  }));
  const soltar = await segurar(page, "**/api/vendas/*/origem", { ok: true });
  await page.goto("/painel/resultados/clientes", { waitUntil: "load" });
  await linha(page, "Ana Exemplo").click();
  await page.getByRole("button", { name: /Origem da venda de Ana/ }).click();
  await page.getByRole("button", { name: "Google" }).click();
  await linha(page, "Bruna Exemplo").click();
  await expect(page.getByRole("heading", { name: "Bruna Exemplo" })).toBeVisible();

  const listaDeNovo = page.waitForResponse((r) => r.url().endsWith("/api/jornada/pessoas"));
  soltar();
  await listaDeNovo;
  await expect(page.getByRole("heading", { name: "Bruna Exemplo" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Carregando a pessoa" })).toHaveCount(0);
});

test("vendas sem origem: a lista explica como marcar, e a venda de quem já era cliente sai dela", async ({ page }) => {
  await simular(page);
  const corpos: unknown[] = [];
  await page.route("**/api/jornada/pessoas", (r) => {
    const { filtro } = r.request().postDataJSON() as { filtro: string };
    const pessoas = [naLista(ANA, "Ana Exemplo"), naLista(BRUNA, "Bruna Exemplo")];
    const mostra = filtro === "sem_origem" && corpos.length > 0 ? pessoas.slice(1) : pessoas;
    return r.fulfill({ json: { periodo: { de: "2026-12-01", ate: "2026-12-20" }, pessoas: mostra, proxima: null } });
  });
  const credito = {
    via: "declarada", certeza: "declarada", visitaId: null, tipo: "indefinido", canal: "Já era cliente", campanha: null,
    conjunto: null, anuncio: null, palavra: null, pagina: null,
  };
  await page.route(`**/api/jornada/pessoas/${ANA}`, (r) => {
    const marcada = corpos.length > 0;
    return r.fulfill({
      json: {
        pessoa: {
          ...ficha(ANA, "Ana Exemplo"),
          visitas: [],
          pedidos: [{
            id: "d1", pedidoId: "30a70000-0000-4000-8000-0000000000e1", em: "2026-12-03T10:00:00+00:00", valor: 100,
            situacao: "paga", origem: "bling", primeira: !marcada, contada: marcada ? "ja_era_cliente" : null, itens: null,
            ultimo: marcada ? credito : null, primeiro: marcada ? credito : null,
          }],
        },
      },
    });
  });
  await page.route("**/api/vendas/*/origem", (r) => {
    corpos.push(r.request().postDataJSON());
    return r.fulfill({ json: { ok: true } });
  });

  await page.goto("/painel/resultados/clientes?filtro=sem_origem", { waitUntil: "load" });
  await expect(page.getByRole("button", { name: "Sem origem", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Do maior valor para o menor\. Abra a pessoa, toque em “Origem” na venda mais antiga/)).toBeVisible();
  await linha(page, "Ana Exemplo").click();
  await page.getByRole("button", { name: /Origem da venda de Ana/ }).click();
  await page.getByRole("button", { name: "Já era cliente", exact: true }).click();

  await expect(linha(page, "Ana Exemplo")).toHaveCount(0);
  await expect(linha(page, "Bruna Exemplo")).toBeVisible();
  await expect(page.getByText("Origem: Já era cliente")).toBeVisible();
  // O topo da ficha responde o que ela contou, e não "Não sabemos".
  await expect(page.getByRole("article").getByText("Contada pela cliente", { exact: true })).toBeVisible();
  expect(corpos).toEqual([{ declarada: "ja_era_cliente" }]);
});

test("cabe em 390 px: a pessoa toma a tela e volta para a lista", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await simular(page);
  await page.goto("/painel/resultados/clientes", { waitUntil: "load" });
  const sobra = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await expect(linha(page, "Ana Exemplo")).toBeVisible();
  expect(await sobra()).toBeLessThanOrEqual(0);

  await linha(page, "Ana Exemplo").click();
  await expect(page.getByRole("heading", { name: "Ana Exemplo" })).toBeVisible();
  await expect(linha(page, "Ana Exemplo")).toBeHidden();
  expect(await sobra()).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: "Voltar para a lista" }).click();
  await expect(linha(page, "Ana Exemplo")).toBeFocused();
});

test("ficha: a conversa no WhatsApp do atendimento, com o número da loja e o tempo da resposta", async ({ page }, info) => {
  await simular(page);
  await page.route(`**/api/jornada/pessoas/${ANA}`, (r) => r.fulfill({
    json: { pessoa: { ...ficha(ANA, "Ana Exemplo"), conversas: [
      { em: "2026-12-03T13:00:00+00:00", numero: "1100000009", resposta: 720, semResposta: false },
      { em: "2026-12-12T13:00:00+00:00", numero: "1100000008", resposta: null, semResposta: true },
    ] } },
  }));
  await page.goto(`/painel/resultados/clientes?pessoa=${ANA}`, { waitUntil: "load" });
  const caminho = page.getByRole("region", { name: "O caminho" });
  await expect(caminho.getByRole("heading", { name: "Chamou no WhatsApp do atendimento" })).toHaveCount(2);
  await expect(caminho).toContainText("No (11) 0000-0009 da loja");
  await expect(caminho).toContainText("Primeira resposta em 12 min");
  await expect(caminho).toContainText("Sem resposta em 24 horas");
  for (const largura of [390, 768, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `sobra em ${largura}`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath(`ficha-${largura}.png`), fullPage: true });
  }
});
