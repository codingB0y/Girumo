import { expect, test, type Page } from "@playwright/test";

/**
 * Cartão "Domínio do site" (Configurações, Conexão): o passo de DNS e os endereços do site antigo (Jornada, M14b). As rotas
 * respondem no navegador, porque o CI não tem a Vercel; elas têm teste próprio em `api/dominio`.
 */

const DOMINIO = { hostname: "loja-exemplo.com.br", par: "www.loja-exemplo.com.br", status: "pending", problema: "dns", verificadoEm: null, registros: [] };
const FALTAM = [
  { tipo: "A", nome: "loja-exemplo.com.br", valor: "203.0.113.7" },
  { tipo: "CNAME", nome: "www.loja-exemplo.com.br", valor: "alvo.exemplo-dns.com" },
];

async function abrir(page: Page, dominio: object = DOMINIO): Promise<string[]> {
  const enviadas: string[] = [];
  let salvos: { de: string; para: string }[] = [];
  await page.route("**/api/dominio?uso=site", (r) => r.fulfill({ json: { habilitado: true, dominio } }));
  await page.route("**/api/dominio/verificar?uso=site", (r) => r.fulfill({ json: { dominio: DOMINIO, desafios: FALTAM } }));
  await page.route("**/api/dominio/enderecos-antigos", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { enderecos: salvos } });
    const { lista } = r.request().postDataJSON() as { lista: string };
    enviadas.push(lista);
    if (lista.includes("outra.com")) return r.fulfill({ status: 422, json: { error: "Os dois endereços precisam ser do domínio loja-exemplo.com.br.", linha: 2 } });
    salvos = [{ de: "/index.php", para: "/" }, { de: "/produtos/grupo-vip.html", para: "/vip" }];
    return r.fulfill({ json: { gravados: 2 } });
  });
  await page.goto("/painel/configuracoes", { waitUntil: "load" });
  await page.getByTestId("configuracoes-portas").getByRole("button", { name: "Conexão" }).click();
  await expect(page.getByTestId("configuracoes-dominio-site")).toBeVisible({ timeout: 30_000 });
  return enviadas;
}

test("o passo de DNS diz o que muda, sem mandar esperar a Girumo", async ({ page }) => {
  await abrir(page);
  const cartao = page.getByTestId("configuracoes-dominio-site");
  await cartao.getByRole("button", { name: "Verificar agora" }).click();
  await expect(cartao).toContainText("203.0.113.7");
  await expect(cartao).toContainText("Assim que você trocar, o site de hoje deixa de abrir neste endereço");
  await expect(cartao).not.toContainText("quando a Girumo avisar");
});

test("com o site da loja na frente: o DNS não muda, os endereços aparecem, e remover não tira o site do ar", async ({ page }) => {
  await abrir(page, { ...DOMINIO, status: "active", problema: null, frente: ["/comprar", "/comprar/*", "/*"] });
  const cartao = page.getByTestId("configuracoes-dominio-site");
  await expect(cartao).toContainText("O site da loja continua neste endereço, e o DNS dele não muda. Ele mostra as páginas do Girumo que estiverem no ar em:");
  await expect(page.getByTestId("dominio-site-na-frente").getByRole("listitem")).toHaveText(["/comprar", "/comprar/…", "todos os endereços"]);
  await expect(cartao).not.toContainText("cai neste endereço");
  await cartao.getByRole("button", { name: "Remover" }).click();
  await expect(cartao.getByRole("alert")).toHaveText(
    "As páginas do Girumo deixam de abrir neste endereço, e o site da loja volta a mostrar as dele. Para voltar atrás, fale com o suporte.",
  );
  await expect(cartao).not.toContainText("vai parar de abrir");
});

test("site na frente e posse provada: só falta verificar, sem mandar apontar o endereço para o Girumo", async ({ page }) => {
  await abrir(page, { ...DOMINIO, frente: [] });
  const cartao = page.getByTestId("configuracoes-dominio-site");
  await expect(cartao).toContainText("Ele ainda não mostra nenhuma página feita no Girumo.");
  await expect(cartao.getByRole("button", { name: "Verificar agora" })).toBeVisible();
  for (const texto of ["Aguardando DNS", "Falta apontar", "o que não mexer", "Aponte o endereço"]) await expect(cartao).not.toContainText(texto);
  await expect(page.getByTestId("enderecos-antigos"), "endereço velho quem atende é o site da loja").toHaveCount(0);
  await abrir(page, { ...DOMINIO, frente: ["/comprar"] });
  await expect(cartao).toContainText("Depois de verificar, ele mostra as páginas do Girumo que estiverem no ar em:");
});

test("endereços antigos: o erro diz a linha e mantém a lista; o certo salva e mostra", async ({ page }) => {
  const enviadas = await abrir(page);
  const parte = page.getByTestId("enderecos-antigos");
  const campo = parte.getByLabel("Lista de endereços");
  const salvar = parte.getByRole("button", { name: "Salvar endereços" });
  await expect(salvar).toBeDisabled();
  await campo.fill("/index.php, /\n/x, https://outra.com/");
  await salvar.click();
  await expect(parte.getByRole("alert")).toContainText("Linha 2:");
  await expect(parte.getByRole("alert")).toContainText("Nada foi salvo.");
  await expect(campo).toHaveValue(/outra\.com/);
  await campo.fill("/index.php, /\n/produtos/grupo-vip.html, /vip");
  await salvar.click();
  await expect(campo).toHaveValue("");
  await parte.getByText("2 endereços antigos salvos").click();
  await expect(parte).toContainText("/produtos/grupo-vip.html → /vip");
  expect(enviadas).toHaveLength(2);
});

test("cabe no celular, no tablet e no computador", async ({ page }) => {
  await abrir(page);
  await page.getByRole("button", { name: "Verificar agora" }).last().click();
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByTestId("enderecos-antigos")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}`).toBeLessThanOrEqual(0);
    if (process.env.FOTOS) await page.getByTestId("configuracoes-dominio-site").screenshot({ path: `${process.env.FOTOS}/dominio-${width}.png` });
  }
});
