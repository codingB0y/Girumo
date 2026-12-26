/**
 * Trocar entre P e M em Configurações › Plano: a prévia, a confirmação e a espera do aviso do Stripe. As respostas são de
 * mentira (aqui não há Stripe); a conta e o que muda são provados em `api/billing/trocar/route.test.ts`.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

/** Só para quem quer as fotos fora do relatório do Playwright. */
const PASTA_DAS_FOTOS = process.env.FOTOS_DIR;
const FIM = "2099-01-05T15:00:00.000Z";
const PLANOS = [
  { id: "p", code: "ESSENCIAL", name: "P · Grupos", price_cents: 19700, stripe_price_id: "price_p", sort_order: 20 },
  { id: "m", code: "GROWTH", name: "M · Grupos e anúncio", price_cents: 29700, stripe_price_id: "price_m", sort_order: 30 },
  { id: "g", code: "PERFORMANCE_MAX", name: "G · Tudo montado", price_cents: 69700, stripe_price_id: null, sort_order: 40 },
];
const DO_M = [
  { grupo: "Vendas", texto: "De onde veio cada pedido, com o que ficou sem origem" },
  { grupo: "Vendas", texto: "Pedido da Yampi entra sozinho" },
  { grupo: "Vendas", texto: "Ficha da cliente, do anúncio ao pedido" },
  { grupo: "Vendas", texto: "Funil: visitou, deixou o contato, pediu, pagou" },
  { grupo: "Site", texto: "Chat que pergunta antes da vendedora" },
  { grupo: "Anúncio", texto: "Quanto cada campanha de anúncio gastou, vendeu e voltou" },
];
const MODELOS = [{ grupo: "Site", texto: "11 modelos: loja, produto, catálogo, quiz, oferta, blog" }];
const SUBIR = {
  mudou: true, sentido: "subir", de: "ESSENCIAL", para: "GROWTH", prorationDate: 1_800_000_000, ganha: [...DO_M, ...MODELOS], perde: [], semCriar: [], fica: [], soltaConexoes: false,
  previa: { fase: "ativa", quando: FIM, mensalCents: 29700, diferencaCents: 4800, totalCents: 34500, cortesiaAte: null },
};
const DESCER = {
  ...SUBIR, sentido: "descer", de: "GROWTH", para: "ESSENCIAL", ganha: [], perde: DO_M, semCriar: MODELOS, soltaConexoes: true,
  previa: { ...SUBIR.previa, mensalCents: 19700, diferencaCents: -4800, totalCents: 14900 },
};

/** A loja, com o plano que o banco diz agora. O aviso do Stripe chega algumas leituras depois da troca. */
async function abrir(page: Page, codigo: string, trocar: { get: { status?: number; json: object }; post?: { status?: number; json: object } }) {
  const loja = { codigo, atraso: 0, posts: [] as unknown[] };
  await page.route("**/api/plans", (r) => r.fulfill({ json: PLANOS }));
  await page.route("**/api/billing/trial", (r) => r.fulfill({ json: { elegivel: false, emTeste: null, cartaoRepetido: false } }));
  await page.route("**/api/subscription", (r) => {
    if (loja.posts.length && loja.atraso-- <= 0) loja.codigo = (loja.posts[0] as { plano: string }).plano;
    const plano = PLANOS.find((p) => p.code === loja.codigo)!;
    return r.fulfill({
      json: {
        status: "active", current_period_end: FIM, cancel_at_period_end: false, metadata: { stripe_status: "active", cancel_reason: null },
        plans: { code: plano.code, name: plano.name, price_cents: plano.price_cents },
      },
    });
  });
  await page.route("**/api/billing/trocar**", (r) => {
    if (r.request().method() === "GET") return r.fulfill(trocar.get);
    loja.posts.push(r.request().postDataJSON());
    return r.fulfill(trocar.post ?? { json: { mudou: true } });
  });
  await page.goto("/painel/configuracoes?secao=plano");
  await page.getByTestId("configuracoes-plano").getByRole("button", { name: "Ver o que muda" }).click({ timeout: 30_000 });
  return { loja, folha: page.getByTestId("troca-de-plano") };
}

async function conferirLarguras(page: Page, nome: string): Promise<void> {
  for (const [largura, altura] of [[390, 844], [768, 1024], [1280, 900]] as const) {
    await page.setViewportSize({ width: largura, height: altura });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `rolagem lateral em ${largura}px`).toBeLessThanOrEqual(0);
    if (!PASTA_DAS_FOTOS) continue;
    mkdirSync(PASTA_DAS_FOTOS, { recursive: true });
    await page.screenshot({ path: path.join(PASTA_DAS_FOTOS, `${nome}-${largura}.png`) });
    const corpo = page.locator(".pn-folha__corpo");
    await corpo.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await page.screenshot({ path: path.join(PASTA_DAS_FOTOS, `${nome}-${largura}-fim.png`) });
    await corpo.evaluate((el) => el.scrollTo(0, 0));
  }
}

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

test("do P para o M: vê o que ganha e a conta, confirma, e o painel espera o plano chegar", async ({ page }) => {
  const { loja, folha } = await abrir(page, "ESSENCIAL", { get: { json: SUBIR } });
  await expect(folha).toContainText("Você passa a ter");
  await expect(folha.getByTestId("troca-valor")).toContainText(/Hoje não cobra nada\. Em 05\/01 vêm R\$\s297, mais R\$\s48 dos dias que faltam\./);
  await expect(folha).not.toContainText("Para de funcionar");
  await conferirLarguras(page, "p-para-m");

  loja.atraso = 2;
  // Dois toques seguidos.
  await folha.getByRole("button", { name: "Mudar para o plano M" }).dblclick();
  await expect(folha).toContainText("Pronto. Você está no plano M.", { timeout: 15_000 });
  expect(loja.posts).toEqual([{ plano: "GROWTH", prorationDate: SUBIR.prorationDate, totalCents: 34500 }]);
  await folha.getByRole("button", { name: "Voltar ao painel" }).click();
  await expect(page.getByTestId("configuracoes-plano")).toContainText("M · Grupos e anúncio", { timeout: 30_000 });
  await expect(folha).toHaveCount(0);
});

test("do M para o P: antes de confirmar, diz o que para e o que continua", async ({ page }) => {
  const { loja, folha } = await abrir(page, "GROWTH", { get: { json: DESCER } });
  await expect(folha).toContainText("Para de funcionar");
  await expect(folha).toContainText("Página nova, só no M e no G");
  await expect(folha).toContainText("Continua com você");
  await expect(folha).toContainText("A página que está no ar");
  await expect(folha).toContainText("mesmo se passar de 3 pessoas");
  await expect(folha.getByTestId("troca-valor")).toContainText(/vêm R\$\s197, menos R\$\s48 dos dias que sobram do plano M/);
  await conferirLarguras(page, "m-para-p");
  await folha.getByRole("button", { name: "Agora não" }).click();
  await expect(folha).toHaveCount(0);
  expect(loja.posts).toEqual([]);
});

test("a recusa traz a saída: pagamento em aberto leva a Gerenciar cobrança, montagem leva ao WhatsApp", async ({ page }) => {
  const aberta = { code: "cobranca_pendente", saida: "portal", error: "Tem uma cobrança em aberto. Acerte em Gerenciar cobrança e troque depois." };
  const { folha } = await abrir(page, "ESSENCIAL", { get: { status: 409, json: aberta } });
  await expect(folha.getByRole("alert")).toHaveText(aberta.error);
  await expect(folha.getByRole("button", { name: "Gerenciar cobrança" })).toBeVisible();
  await expect(folha.getByRole("button", { name: /^Mudar para/ })).toHaveCount(0);

  await page.unrouteAll();
  const montagem = { code: "montagem", saida: "whatsapp", error: "A montagem do G está em andamento. Para mudar de plano, fale com a gente no WhatsApp." };
  const outra = await abrir(page, "ESSENCIAL", { get: { status: 409, json: montagem } });
  await expect(outra.folha.getByRole("link", { name: /^Falar com a Girumo/ })).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+\?text=/);
});

test("a prévia que venceu manda conferir de novo, e conferir mostra a conta nova", async ({ page }) => {
  const vencida = { code: "previa_vencida", saida: "previa", error: "O valor pode ter mudado. Confira de novo antes de confirmar." };
  const { folha } = await abrir(page, "ESSENCIAL", { get: { json: SUBIR }, post: { status: 409, json: vencida } });
  await folha.getByRole("button", { name: "Mudar para o plano M" }).click();
  await expect(folha.getByRole("alert")).toHaveText(vencida.error);
  await folha.getByRole("button", { name: "Conferir de novo" }).click();
  await expect(folha.getByRole("button", { name: "Mudar para o plano M" })).toBeVisible();
});
