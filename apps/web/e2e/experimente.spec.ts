import { expect, test } from "@playwright/test";

/**
 * A `/lp3` promete que nada do que se escreve nela é guardado. Aqui se escreve, se simula, e nada disso pode sair
 * do navegador: nem em requisição, endereço, armazenamento ou cookie. O nome só vai na mensagem do WhatsApp.
 */

declare global {
  interface Window {
    anotarMedicao: (corpo: string) => void;
  }
}

test.use({ storageState: { cookies: [], origins: [] } });

const LOJA = "Loja Exemplo Zq7";
const POST = "Promo de teste Kx9, pedido no link";

test("/lp3 simula o post com o nome da loja sem mandar nada para fora", async ({ page }) => {
  const requisicoes: string[] = [];
  page.on("request", (r) => requisicoes.push(`${r.url()} ${r.postData() ?? ""}`));
  // A medição sai por `sendBeacon` com Blob, que o `postData()` não lê; e ela só sai em navegador de gente.
  await page.exposeFunction("anotarMedicao", (corpo: string) => requisicoes.push(corpo));
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
    const enviar = Navigator.prototype.sendBeacon;
    Navigator.prototype.sendBeacon = function (url, corpo) {
      if (corpo instanceof Blob) void corpo.text().then((texto) => window.anotarMedicao(texto));
      return enviar.call(this, url, corpo);
    };
  });

  await page.goto("/lp3?utm_source=e2e");
  await page.getByRole("textbox", { name: "Nome da sua loja" }).fill(LOJA);
  await page.getByRole("textbox", { name: "Texto do post" }).fill(POST);
  await page.locator("#topo").getByRole("button", { name: /^Simular nos meus/ }).click();
  await expect(page.getByRole("button", { name: "Simular de novo" })).toBeVisible({ timeout: 20_000 });

  const fim = page.locator('[data-outbound="whatsapp_click"][data-onde="fecho"]');
  expect(new URL((await fim.getAttribute("href"))!).searchParams.get("text")).toContain(`Aqui é da ${LOJA}.`);

  // O toque é o que a medição grava: ele sai, sem o que foi escrito. A navegação para o WhatsApp fica presa.
  await page.evaluate(() => document.addEventListener("click", (e) => e.preventDefault()));
  await fim.click();
  await page.waitForLoadState("networkidle");

  const guardado = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie, location.href]));
  const saiu = decodeURIComponent([...requisicoes, guardado].join("\n").replaceAll("+", " "));
  expect(saiu).toContain('"placement":"fecho"');
  expect(saiu).not.toContain("Zq7");
  expect(saiu).not.toContain("Kx9");
});
