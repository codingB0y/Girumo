import { expect, test } from "@playwright/test";

/**
 * A `/lp3` promete que nada do que se escreve nela é guardado. Aqui se escreve, se simula, e nada disso pode sair
 * do navegador: nem em requisição, endereço, armazenamento ou cookie. O nome só vai na mensagem do WhatsApp.
 */

declare global {
  interface Window {
    medicoes: Promise<string>[];
  }
}

test.use({ storageState: { cookies: [], origins: [] } });

const LOJA = "Loja Exemplo Zq7";
const POST = "Promo de teste Kx9, pedido no link";

test("/lp3 simula o post com o nome da loja sem mandar nada para fora", async ({ page }) => {
  const requisicoes: string[] = [];
  page.on("request", (r) => requisicoes.push(`${r.url()} ${r.postData() ?? ""}`));
  // A medição sai por `sendBeacon` com Blob, que o `postData()` não lê; e ela só sai em navegador de gente.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
    window.medicoes = [];
    const enviar = Navigator.prototype.sendBeacon;
    Navigator.prototype.sendBeacon = function (url, corpo) {
      window.medicoes.push(new Response(corpo).text());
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

  // Ler o corpo de um envio leva um instante: espera todos, senão a conferência do fim leria de menos.
  const medicoes = await page.evaluate(() => Promise.all(window.medicoes));
  expect(medicoes.map((corpo) => JSON.parse(corpo))).toContainEqual(
    expect.objectContaining({ event: "whatsapp_click", placement: "fecho" }),
  );

  const guardado = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie, location.href]));
  const saiu = decodeURIComponent([...requisicoes, ...medicoes, guardado].join("\n").replaceAll("+", " "));
  expect(saiu).not.toContain("Zq7");
  expect(saiu).not.toContain("Kx9");
});
