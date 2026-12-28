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
  tipos: [{ tipo: "pago", valor: 8300, pedidos: 30 }, { tipo: "direto", valor: 980, pedidos: 4 }, { tipo: "sem", valor: 3200, pedidos: 13 }],
  dias: [],
  funis: [
    { chave: "todos", nome: "Loja toda", vendido: 12480 },
    { chave: "vip", nome: "Grupo VIP", vendido: 2100 },
  ],
  anuncios: null,
  doFunil: { vendido: 12480, pedidos: 47, gasto: 1900 },
  faixas: [
    { nome: "visitaram", pessoas: 3200 }, { nome: "mostraram interesse", pessoas: 900 },
    { nome: "deixaram contato", pessoas: 210 }, { nome: "fizeram pedido", pessoas: 47 }, { nome: "pagaram", pessoas: 41 },
  ],
  fora: { pedidos: 4, valor: 980 },
  conversas: null,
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
  const origens = page.getByRole("region", { name: "De onde vieram as vendas" });
  await expect(origens.getByRole("link", { name: "Marcar a origem" })).toHaveAttribute("href", "/painel/resultados/clientes?filtro=sem_origem");
  await expect(origens.getByRole("link", { name: "Criar link para postar" })).toHaveAttribute("href", "/painel/resultados/rastreamento#link-para-postar");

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

test("WhatsApp 1 a 1: a tela diz qual conta vale e mostra o tempo da primeira resposta", async ({ page }, info) => {
  await simular(page, true);
  const conversas = { dias: 30, pelaConversa: 12, numeros: 4, ligados: 3, conversas: 420, respondidas: 380, semResposta: 17, mediana: 540 };
  const nomes = ["abriram a página", "falaram com o chat", "chamaram no WhatsApp", "abriram pedido", "pagaram"];
  await page.route("**/api/jornada/relatorio?*", (r) => {
    const funil = new URL(r.request().url()).searchParams.get("funil");
    return r.fulfill({
      json: {
        periodo: { de: "2026-12-01", ate: "2026-12-30" },
        relatorio: {
          ...relatorio, conversas, funis: [...relatorio.funis, { chave: "x1", nome: "WhatsApp 1 a 1", vendido: 900 }],
          ...(funil === "x1" ? { faixas: nomes.map((nome, i) => ({ nome, pessoas: [900, 400, 210, 47, 41][i] })) } : {}),
        },
      },
    });
  });
  await page.goto("/painel/resultados?funil=x1", { waitUntil: "load" });
  const cone = page.getByRole("region", { name: "Funil: WhatsApp 1 a 1" });
  await expect(cone).toContainText("conta quem mandou mensagem em 12 dos 30 dias");
  await expect(cone).toContainText("estão ligados 3 de 4 números da loja");
  const cartao = page.getByRole("region", { name: "WhatsApp do atendimento" });
  await expect(cartao).toContainText("9 min até a primeira resposta");
  await expect(cartao).toContainText("17 conversas sem resposta em 24 horas");
  await expect(cartao).toContainText("de segunda a sábado, das 8h às 18h");
  for (const largura of [390, 768, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `sobra em ${largura}`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath(`funil-x1-${largura}.png`), fullPage: true });
  }
  // Nos outros funis a faixa não existe, e a explicação também não.
  await page.goto("/painel/resultados", { waitUntil: "load" });
  await expect(page.getByRole("region", { name: "Funil: Loja toda" })).toBeVisible();
  await expect(page.getByText("Chamaram no WhatsApp”")).toHaveCount(0);
});

test("loja medida há 10 dias: em 30 dias o cone diz desde quando e não dá custo por pessoa; em 7 dias, dá", async ({ page }, info) => {
  await simular(page, true);
  const medidaDesde = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  await page.route("**/api/jornada/relatorio?*", (r) => {
    const busca = new URL(r.request().url()).searchParams;
    return r.fulfill({ json: { periodo: { de: busca.get("de"), ate: busca.get("ate") }, relatorio, medidaDesde } });
  });
  await page.goto("/painel/resultados", { waitUntil: "load" });
  const cone = page.getByRole("region", { name: "Funil: Loja toda" });
  await expect(cone).toContainText(`As visitas são contadas desde ${Number(medidaDesde.slice(8))} de `);
  await expect(cone).toContainText("R$ 1.900 em anúncio");
  await expect(cone).not.toContainText("por visitante");
  for (const largura of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `sobra em ${largura}`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath(`funil-medida-${largura}.png`), fullPage: true });
  }
  await page.getByRole("button", { name: "7 dias" }).click();
  await expect(cone).toContainText("por visitante");
  await expect(cone).not.toContainText("As visitas são contadas");
});

test("conta só do Google e venda também da Meta: o retorno é o do Google, e a tela diz o que falta", async ({ page }, info) => {
  await simular(page, true);
  const zero = { conta: null, gasto: 0, vendido: 0, pedidos: 0, visitas: 0 };
  const anuncios: RelatorioDaJornada["anuncios"] = {
    google: { conta: true, gasto: 1900, vendido: 760, pedidos: 3, visitas: 90 },
    meta: { ...zero, vendido: 7540, pedidos: 27, visitas: 900 },
    outra: zero,
  };
  await page.route("**/api/jornada/relatorio?*", (r) =>
    r.fulfill({ json: { periodo: { de: "2026-12-01", ate: "2026-12-30" }, relatorio: { ...relatorio, anuncios } } }),
  );
  await page.goto("/painel/resultados", { waitUntil: "load" });
  await expect(page.getByRole("region", { name: "Resumo da loja toda" }))
    .toContainText("No Google, voltou pelo menos 0,4 vez. A conta da Meta não está conectada.");
  const cone = page.getByRole("region", { name: "Funil: Loja toda" });
  await expect(cone).toContainText("em anúncio, sem o gasto da Meta");
  await expect(cone).not.toContainText("por visitante");
  // Três pedidos do Google na semana: o gasto e a venda saem, e a razão não.
  const semana = page.getByRole("region", { name: "Resumo da semana" });
  await expect(semana).toContainText("Vendas que vieram de anúncio do Google");
  await expect(semana).not.toContainText("Voltou");
  for (const largura of [390, 768, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `sobra em ${largura}`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath(`funil-so-google-${largura}.png`), fullPage: true });
  }
});

test("sem visita medida, com venda pelo código do anúncio: aviso em cima, números e tabela", async ({ page }, info) => {
  await simular(page, true);
  await page.route("**/api/jornada/status", (r) => r.fulfill({ json: { enabled: true, temVisita: false } }));
  await page.goto("/painel/resultados?funil=vip", { waitUntil: "load" });
  await expect(page.getByRole("heading", { name: "A etiqueta ainda não mandou visita" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Resumo da loja toda" })).toBeVisible();
  await expect(page.getByText("Loja Exemplo, anúncio de teste").filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "30 dias" })).toBeVisible();
  await expect(page.getByText("O caminho até a venda")).toBeVisible(); // o da visão geral, embaixo
  await expect(page.getByRole("region", { name: /^Funil:/ })).toHaveCount(0);
  for (const largura of [390, 768, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `sobra em ${largura}`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath(`funil-sem-visita-${largura}.png`), fullPage: true });
  }
});
