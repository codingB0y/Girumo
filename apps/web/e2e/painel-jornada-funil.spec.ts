import { expect, test, type Page } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";
import type { RelatorioDaJornada } from "../src/lib/jornada/relatorio";

/**
 * Resultados › Funil (Jornada T2). As rotas da Jornada são simuladas (page.route), com números inventados: nenhuma loja
 * de verdade precisa estar ligada. O que se mede: desligada não muda, ligada desenha o funil e a visão geral, a escolha
 * fica na URL e a tela cabe em 390 px.
 */
test.beforeEach(() => exigeCredenciais());

const relatorio: RelatorioDaJornada = {
  vendido: 12480, pagos: 41, abertos: 6, gasto: 1900,
  anterior: { vendido: 10100, pagos: 33 },
  certeza: { confirmada: 6000, telefone: 4000, declarada: 300, nenhuma: 2180 },
  tipos: [{ tipo: "pago", valor: 8300, pedidos: 30 }, { tipo: "sem", valor: 4180, pedidos: 17 }],
  dias: [],
  funis: [
    { chave: "todos", nome: "Loja toda", vendido: 12480 },
    { chave: "vip", nome: "Grupo VIP", vendido: 2100 },
  ],
  doFunil: { vendido: 12480, pedidos: 47, gasto: 1900 },
  faixas: [
    { nome: "visitaram", pessoas: 3200 }, { nome: "mostraram interesse", pessoas: 900 },
    { nome: "deixaram contato", pessoas: 210 }, { nome: "fizeram pedido", pessoas: 47 }, { nome: "pagaram", pessoas: 41 },
  ],
  fora: { pedidos: 4, valor: 980 },
};

async function simular(page: Page, ligada: boolean) {
  await page.route("**/api/jornada/status", (r) =>
    r.fulfill({ json: ligada ? { enabled: true, temVisita: true } : { enabled: false } }),
  );
  await page.route("**/api/jornada/relatorio?*", (r) => {
    const busca = new URL(r.request().url()).searchParams;
    return r.fulfill({ json: { periodo: { de: busca.get("de"), ate: busca.get("ate") }, relatorio } });
  });
  await page.route("**/api/jornada/cortes?*", (r) => {
    const busca = new URL(r.request().url()).searchParams;
    return r.fulfill({
      json: {
        periodo: { de: busca.get("de"), ate: busca.get("ate") },
        por: busca.get("por"),
        total: 1,
        linhas: [{
          chave: "exemplo", nome: "Loja Exemplo, anúncio de teste", detalhe: null, tipo: "pago", estimado: false,
          visitas: 1200, contatos: 80, pedidos: 20, vendido: 6000, viram: null, naSacola: null, gasto: 900, retorno: 6.7,
        }],
      },
    });
  });
}

test("Jornada desligada: Resultados como sempre", async ({ page }) => {
  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (/\/api\/jornada\/(relatorio|cortes)/.test(r.url())) pedidos.push(r.url());
  });
  await simular(page, false);
  await page.goto("/painel/resultados", { waitUntil: "load" });
  await expect(page.getByText("Do clique ao cliente")).toBeVisible();
  await expect(page.getByRole("link", { name: "Visão geral" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Funil", exact: true })).toHaveCount(0);
  expect(pedidos).toEqual([]);
});

test("Jornada ligada: funil em cima, visão geral embaixo, e o voltar desfaz a escolha", async ({ page }) => {
  await simular(page, true);
  await page.goto("/painel/resultados", { waitUntil: "load" });
  await expect(page.getByRole("link", { name: "Funil", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Sem visita medida")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible();
  await expect(page.getByText("O caminho até a venda")).toBeVisible();

  await page.getByRole("button", { name: /Grupo VIP/ }).click();
  await expect(page).toHaveURL(/funil=vip/);
  await page.getByRole("button", { name: "7 dias" }).click();
  await expect(page).toHaveURL(/periodo=7d/);

  await page.goBack();
  await expect(page).not.toHaveURL(/periodo=/);
  await expect(page.getByRole("button", { name: "30 dias" })).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await expect(page).not.toHaveURL(/funil=/);
  await expect(page.getByRole("button", { name: /Loja toda/ })).toHaveAttribute("aria-pressed", "true");
});

test("cabe em 390 px, com a tabela em cartões", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await simular(page, true);
  await page.goto("/painel/resultados", { waitUntil: "load" });
  await expect(page.getByText("Loja Exemplo, anúncio de teste").last()).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra).toBeLessThanOrEqual(0);
});

test("no celular o funil, os números e as vendas do dia vêm primeiro", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await simular(page, true);
  await page.goto("/painel/resultados", { waitUntil: "load" });
  const topo = async (nome: string) => (await page.getByRole("region", { name: nome, exact: true }).boundingBox())!.y;
  await expect(page.getByRole("region", { name: "Vendas pagas por dia" })).toBeVisible();
  const ordem = [
    await topo("Funil: Loja toda"), await topo("Resumo da loja toda"),
    await topo("Vendas pagas por dia"), await topo("De onde vieram as vendas"),
  ];
  expect(ordem).toEqual([...ordem].sort((a, b) => a - b));
  await page.getByLabel("Funil", { exact: true }).and(page.locator("select")).selectOption("vip");
  await expect(page).toHaveURL(/funil=vip/);
});
