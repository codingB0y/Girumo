import { expect, test } from "@playwright/test";

import { moca, type EstadoMock } from "./recuperar-mocks";
import { exigeCredenciais } from "./sessao-helpers";

/**
 * A porta do Recuperar: aviso de "ainda não está pronto" para quem não tem o add-on (a
 * venda está fechada), "falta configurar" para quem tem. O status é simulado (page.route):
 * nada toca o banco nem o Stripe.
 */
test.beforeEach(() => exigeCredenciais());

const TITULO = "O Recuperar ainda está sendo construído";

test("sem o add-on: avisa que ainda não está pronto, sem preço nem jeito de pagar", async ({ page }) => {
  await moca(page, { status: { enabled: false, precisaDeVoce: 0 } });
  await page.goto("/painel/recuperar", { waitUntil: "load" });
  await expect(page.getByRole("heading", { level: 1, name: TITULO })).toBeVisible();
  await expect(
    page.getByText("Ele vai chamar no WhatsApp quem deixou o carrinho ou o Pix pra trás na sua loja Yampi."),
  ).toBeVisible();
  await expect(page.getByText("A Girumo avisa quando abrir.")).toBeVisible();
  const conteudo = page.getByRole("main");
  await expect(conteudo).not.toContainText("R$");
  await expect(conteudo.getByRole("button", { name: /Ativar|Assinar|Pagar|Gerenciar cobrança/ })).toHaveCount(0);
  await expect(conteudo.getByRole("checkbox")).toHaveCount(0);
});

test("ao voltar pago, espera o webhook e abre o módulo sozinho", async ({ page }) => {
  const estado: EstadoMock = { status: { enabled: false, precisaDeVoce: 0 } };
  await moca(page, estado);
  await page.goto("/painel/recuperar?assinado=1", { waitUntil: "load" });
  await expect(page.getByText("Pagamento recebido. Liberando o Recuperar da loja…")).toBeVisible();
  estado.status = { enabled: true, precisaDeVoce: 0 };
  await expect(page.getByText("Liberado para a sua loja. Falta configurar.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1, name: TITULO })).toHaveCount(0);
});

test("o status falhou: erro com tentar de novo, nunca o aviso; ao voltar, abre o módulo", async ({ page }) => {
  const estado: EstadoMock = { status: 500 };
  await moca(page, estado);
  await page.goto("/painel/recuperar", { waitUntil: "load" });
  await expect(page.getByText("Não deu para carregar o Recuperar.")).toBeVisible();
  await expect(page.getByRole("heading", { name: TITULO })).toHaveCount(0);
  estado.status = { enabled: true, precisaDeVoce: 0 };
  await page.getByRole("button", { name: "Tentar de novo" }).click();
  await expect(page.getByText("Liberado para a sua loja. Falta configurar.")).toBeVisible();
});

test("liberado: título, os quatro passos na ordem e nenhuma ação", async ({ page }) => {
  await moca(page, { status: { enabled: true, precisaDeVoce: 0 } });
  await page.goto("/painel/recuperar", { waitUntil: "load" });
  await expect(page.getByRole("heading", { level: 1, name: "Recuperar" })).toBeVisible();
  const passos = page.getByRole("list", { name: "Passos da configuração" }).getByRole("listitem");
  await expect(passos).toHaveText([
    "Conectar a Yampi",
    "Conectar o número do atendimento",
    "Definir como a loja assina as mensagens",
    "Testar no seu WhatsApp e ligar",
  ]);
  await expect(page.getByRole("button", { name: /Ativar Recuperar|Conectar|Testar no seu WhatsApp/ })).toHaveCount(0);
});
