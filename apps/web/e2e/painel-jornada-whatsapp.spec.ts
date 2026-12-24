import { expect, test, type Page } from "@playwright/test";

import type { EstadoDoWhatsappNaTela, NumeroNaTela } from "../src/lib/jornada/conversa/contrato";
import { exigeCredenciais } from "./sessao-helpers";

/**
 * Resultados › Rastreamento, o cartão do WhatsApp do atendimento (Jornada W1). As rotas são simuladas (page.route), com dados
 * inventados, e a Meta é uma página de mentira. O que se mede: loja sem a liberação não vê nem pede nada; a caixa das listas
 * é obrigatória; conectar e desligar mandam o pedido certo; a volta diz o que houve; cabe em 390 px. E o endereço de aviso
 * de verdade, sem assinatura, responde 401.
 */
test.beforeEach(() => exigeCredenciais());

const numero = (extra: Partial<NumeroNaTela>): NumeroNaTela => ({
  chave: "1100000001", texto: "(11) 0000-0001", id: null, situacao: "nao_ligado", desde: null, ultimoSinal: null, motivo: null, hoje: 0, sete: 0, ...extra,
});
const estado: EstadoDoWhatsappNaTela = {
  liberada: true, podeMudar: true,
  numeros: [
    numero({ id: "aaaaaaaa-0000-4000-8000-000000000001", situacao: "ligado", desde: "2026-12-20T12:00:00Z", ultimoSinal: new Date(Date.now() - 180_000).toISOString(), hoje: 12, sete: 1080 }),
    numero({
      chave: "1100000002", texto: "(11) 0000-0002", id: "aaaaaaaa-0000-4000-8000-000000000002", situacao: "caiu", desde: "2026-12-01T12:00:00Z", hoje: 0, sete: 31,
      motivo: "A Meta desligou a conexão. Isso acontece quando o aplicativo fica cerca de 14 dias sem abrir no celular. Abra o WhatsApp Business nele e conecte de novo.",
    }),
    numero({ chave: "1100000003", texto: "(11) 0000-0003" }),
  ],
};

async function simular(page: Page, liberada = true) {
  const pedidos: { metodo: string; caminho: string; corpo: unknown }[] = [];
  await page.route("**/api/jornada/**", (r) => r.fulfill({ status: 500, json: { error: "fora" } }));
  await page.route("**/api/jornada/status", (r) => r.fulfill({ json: { enabled: true, temVisita: true, ...(liberada ? { whatsapp: true } : {}) } }));
  await page.route(/\/api\/jornada\/whatsapp(\/conectar)?$/, (r) => {
    const req = r.request();
    pedidos.push({ metodo: req.method(), caminho: new URL(req.url()).pathname, corpo: req.postDataJSON() });
    if (req.method() === "POST") return r.fulfill({ json: { authUrl: "https://pagina-da-meta.test/conectar" } });
    return r.fulfill({ json: req.method() === "GET" ? estado : { ok: true } });
  });
  await page.route("https://pagina-da-meta.test/**", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: "<h1>Página da Meta</h1>" }));
  return pedidos;
}
const abrir = (page: Page, query = "") => page.goto(`/painel/resultados/rastreamento${query}`, { waitUntil: "load" });
const cartao = (page: Page) => page.getByRole("region", { name: "WhatsApp do atendimento" });

test("loja sem a liberação: sem cartão e sem pedido", async ({ page }) => {
  const pedidos = await simular(page, false);
  await abrir(page);
  await expect(page.getByRole("heading", { name: "Resultados", level: 1 })).toBeVisible();
  await expect(page.getByText("Não deu para carregar as fontes.")).toBeVisible();
  await expect(cartao(page)).toHaveCount(0);
  expect(pedidos).toEqual([]);
});

test("cada número com a sua situação, e cabe em 390 px", async ({ page }, info) => {
  await simular(page);
  await abrir(page, "?numero=aaaaaaaa-0000-4000-8000-000000000002#whatsapp-do-atendimento");
  await expect(cartao(page).getByText("12 conversas hoje · 1.080 conversas em 7 dias")).toBeVisible();
  await expect(cartao(page).getByText("cerca de 14 dias sem abrir")).toBeVisible();
  await expect(page).not.toHaveURL(/numero=/);
  await cartao(page).getByRole("button", { name: "Conectar o (11) 0000-0003" }).click();
  for (const largura of [390, 768, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sobra, `sobra em ${largura}`).toBeLessThanOrEqual(0);
    await cartao(page).screenshot({ path: info.outputPath(`whatsapp-${largura}.png`) });
  }
});

test("conectar: a caixa das listas é obrigatória, e o navegador vai para a página da Meta", async ({ page }) => {
  const pedidos = await simular(page);
  await abrir(page);
  await cartao(page).getByRole("button", { name: "Conectar o (11) 0000-0003" }).click();
  const seguir = cartao(page).getByRole("button", { name: "Continuar para a Meta" });
  await expect(seguir).toBeDisabled();
  await cartao(page).getByLabel("Entendi que as listas de transmissão deste número param").check();
  await seguir.click();
  await expect(page.getByRole("heading", { name: "Página da Meta" })).toBeVisible();
  expect(pedidos.filter((p) => p.metodo !== "GET")).toEqual([
    { metodo: "POST", caminho: "/api/jornada/whatsapp/conectar", corpo: { chave: "1100000003", entendiAsListas: true } },
  ]);
});

test("desligar pede confirmação e diz como soltar no aplicativo", async ({ page }) => {
  const pedidos = await simular(page);
  await abrir(page);
  await cartao(page).getByRole("button", { name: "Desligar o (11) 0000-0001" }).click();
  await expect(page.getByRole("dialog")).toContainText("Plataforma comercial › Desconectar");
  await page.getByRole("dialog").getByRole("button", { name: "Desligar" }).click();
  await expect(cartao(page).getByRole("status")).toContainText("Desligado.");
  expect(pedidos.filter((p) => p.metodo !== "GET")).toEqual([
    { metodo: "DELETE", caminho: "/api/jornada/whatsapp", corpo: { id: "aaaaaaaa-0000-4000-8000-000000000001" } },
  ]);
});

test("a volta diz o que houve, uma vez", async ({ page }) => {
  await simular(page);
  await abrir(page, "?whatsapp=erro_pouco_uso#whatsapp-do-atendimento");
  await expect(cartao(page).getByRole("alert")).toContainText("tente em algumas semanas");
  await expect(page).not.toHaveURL(/whatsapp=/);
});

test("o endereço de aviso de verdade: sem assinatura é 401, e a tela da loja sem liberação diz só isso", async ({ page, request }) => {
  const r = await request.post("/api/whatsapp/aviso", { data: { event: "message.received" } });
  expect(r.status()).toBe(401);
  await abrir(page);
  const estadoDaLoja = await page.request.get("/api/jornada/whatsapp");
  expect([403, 200]).toContain(estadoDaLoja.status());
  expect(JSON.stringify(await estadoDaLoja.json())).not.toContain("numeros");
});
