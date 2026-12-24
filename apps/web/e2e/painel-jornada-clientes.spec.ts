import { expect, test, type Page } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";

/**
 * Resultados › Clientes (Jornada T3). As rotas são simuladas (page.route), com dados inventados. O que se mede: a lista,
 * a busca fora do endereço, a ficha, o id de pessoa unida, esquecer e a tela em 390 px.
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
  desde: "2026-12-01T12:00:00+00:00", grupos: [],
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
