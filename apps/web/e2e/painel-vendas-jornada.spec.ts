import { expect, type Page, test } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";
import type { CodigoAchado, VendaDoMes, VendasDoMes } from "../src/lib/vendas/tipos";

/**
 * Vendas com a Jornada: código da conversa e origem da venda. As rotas de vendas são simuladas
 * (page.route): nada toca o banco. O que se mede é o que a tela mostra e o que ela manda.
 */
test.beforeEach(() => exigeCredenciais());

const VENDA: VendaDoMes = {
  id: "00000000-0000-4000-8000-000000000001", cliente: "Cliente Exemplo", telefone: "5511900000000", total: 189.9,
  criadaEm: new Date().toISOString(), itens: [{ nome: "Vestido midi", quantidade: 1, valorUnitario: 189.9 }],
  editavel: true, origem: "manual", rastro: { texto: null, declarada: null, podeMarcar: true },
};

const ACHADO: CodigoAchado = {
  ultima: {
    quando: new Date().toISOString(), pagina: "loja.exemplo/vestidos", tipo: "pago", canal: "Instagram", 
    anuncio: "Vestidos de festa", produtos: ["Vestido midi"], acoes: ["sacola", "frete"], deGrupo: false,
  },
  antes: null,
};

async function simular(page: Page, lista: Partial<VendasDoMes> = {}) {
  const posts: { caminho: string; corpo: unknown }[] = [];
  const buscas: string[] = [];
  await page.route("**/api/vendas**", async (rota) => {
    const url = new URL(rota.request().url());
    if (rota.request().method() === "POST") {
      posts.push({ caminho: url.pathname, corpo: rota.request().postDataJSON() as unknown });
      await rota.fulfill({ json: { ok: true } });
      return;
    }
    const resposta: VendasDoMes = {
      mes: "2026-12", total: VENDA.total, quantidade: 1, truncado: false, vendas: [VENDA], blingAtivo: false,
      jornada: true, ...lista,
    };
    await rota.fulfill({ json: resposta });
  });
  await page.route("**/api/jornada/hoje", (rota) => rota.fulfill({ json: { linhas: [] } }));
  await page.route("**/api/jornada/codigo/*", async (rota) => {
    buscas.push(new URL(rota.request().url()).pathname);
    await rota.fulfill({ json: ACHADO });
  });
  return { posts, buscas };
}

test("a prévia do código só chama a rota com um código completo e mostra o que o cliente viu", async ({ page }) => {
  const { buscas } = await simular(page);
  await page.goto("/painel/vendas");
  await page.getByRole("button", { name: "Origem da venda de Cliente Exemplo" }).click();
  const campo = page.locator(`#origem-${VENDA.id}-codigo`);

  await campo.fill("7K3");
  await expect(page.getByText("O código tem 5 letras e números, como 7K3F2.")).toBeVisible();
  expect(buscas).toEqual([]);

  await campo.fill("(7k3f2)");
  await expect(page.getByText("Veio do anúncio “Vestidos de festa”")).toBeVisible();
  await expect(page.getByText("Pôs na sacola")).toBeVisible();
  expect(buscas).toEqual(["/api/jornada/codigo/7K3F2"]);
});

test("Origem liga o código à venda e anota o que o cliente contou", async ({ page }) => {
  const { posts } = await simular(page);
  await page.goto("/painel/vendas");
  await expect(page.getByTestId("origem-da-venda")).toHaveText("Sem origem");
  const abrir = page.getByRole("button", { name: "Origem da venda de Cliente Exemplo" });

  await abrir.click();
  await page.locator(`#origem-${VENDA.id}-codigo`).fill("7k3f2");
  await page.getByRole("button", { name: "Ligar à venda" }).click();
  await expect(page.getByText("Venda de Cliente Exemplo ligada à conversa.")).toBeAttached();
  await expect(abrir).toBeFocused();

  await abrir.click();
  await page.getByRole("button", { name: "Instagram", exact: true }).click();
  await expect.poll(() => posts.length).toBe(2);
  const caminho = `/api/vendas/${VENDA.id}/origem`;
  expect(posts).toEqual([
    { caminho, corpo: { codigo: "7K3F2" } },
    { caminho, corpo: { declarada: "instagram" } },
  ]);
});

test("loja com Bling não tem campo no registro, só a orientação", async ({ page }) => {
  await simular(page, { blingAtivo: true });
  await page.goto("/painel/vendas");
  await expect(page.getByText("escreva o código nas observações internas do pedido")).toBeVisible();
  await expect(page.locator("#venda-codigo")).toHaveCount(0);
});

test("sem a Jornada a tela não ganha nada nem chama as rotas dela", async ({ page }) => {
  const daJornada: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/jornada/")) daJornada.push(r.url());
  });
  await simular(page, { jornada: undefined, vendas: [{ ...VENDA, rastro: undefined }] });
  await page.goto("/painel/vendas");
  await expect(page.getByRole("button", { name: "Corrigir venda de Cliente Exemplo" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Quem é essa pessoa?" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Para chamar hoje" })).toHaveCount(0);
  await expect(page.getByTestId("origem-da-venda")).toHaveCount(0);
  expect(daJornada).toEqual([]);
});

test("o registro manda o código normalizado e diz quando não achou", async ({ page }) => {
  await simular(page);
  const corpos: Record<string, unknown>[] = [];
  // Registradas depois de `simular`: a rota mais nova vale.
  await page.route("**/api/vendas/contato**", (rota) =>
    rota.fulfill({ json: { contato: { id: "c1", nome: "Cliente Exemplo", telefone: VENDA.telefone }, optout: false } }),
  );
  await page.route("**/api/vendas", async (rota) => {
    if (rota.request().method() !== "POST") return rota.fallback();
    corpos.push(rota.request().postDataJSON() as Record<string, unknown>);
    await rota.fulfill({ status: 201, json: { ...VENDA, codigo: "nao_achei" } });
  });
  await page.goto("/painel/vendas");
  // Antes da hidratação o texto digitado se perde; esta seção só existe depois dela.
  await expect(page.getByRole("region", { name: "Quem é essa pessoa?" })).toBeVisible();
  await page.getByLabel("WhatsApp do cliente").fill("11900000000");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await page.locator("#venda-codigo").fill("(7k3f2)");
  await page.getByLabel("Nome do produto").fill("Vestido midi");
  await page.getByLabel("Valor un. (R$)").fill("189,90");
  await page.getByRole("button", { name: /^Registrar venda/ }).click();

  await expect(page.getByTestId("venda-registrada")).toContainText("Não achei esse código. Você pode ligar depois em Minhas vendas.");
  expect(corpos).toHaveLength(1);
  expect(corpos[0].codigo).toBe("7K3F2");
});

test("trocar o cliente limpa o código digitado", async ({ page }) => {
  await simular(page);
  await page.route("**/api/vendas/contato**", (rota) =>
    rota.fulfill({ json: { contato: { id: "c1", nome: "Cliente Exemplo", telefone: VENDA.telefone }, optout: false } }),
  );
  await page.goto("/painel/vendas");
  await expect(page.getByRole("region", { name: "Quem é essa pessoa?" })).toBeVisible();
  const buscar = async () => {
    await page.getByLabel("WhatsApp do cliente").fill("11900000000");
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
  };
  await buscar();
  await page.locator("#venda-codigo").fill("7K3F2");
  await page.getByRole("button", { name: "Trocar cliente" }).click();
  await buscar();
  await expect(page.locator("#venda-codigo")).toHaveValue("");
});
