import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { idDoCampo } from "../src/lib/modelos/editor";
import { ehBancoDeTeste } from "./banco-de-teste";
import { ESTADO_LOGADO, exigeCredenciais, semErroDeRuntime, TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * A página de texto de ponta a ponta: criar pelo modelo, publicar trava dizendo o que falta, confirmar o texto, ver a
 * página no ar e receber o aviso de como pô-la nas políticas. Banco, rotas e cache de verdade, na loja do usuário de
 * teste. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);


let banco: SupabaseClient;
let loja = "";
let paginaId = "";
let liberadaAntes: boolean | null = null;
let ajustesAntes: Record<string, unknown> | null = null;

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

test.beforeAll(async ({ playwright }, info) => {
  if (!TEM_BANCO || !TEM_CREDENCIAIS) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });

  const api = await playwright.request.newContext({ baseURL: info.project.use.baseURL, storageState: ESTADO_LOGADO });
  const eu = (await (await api.get("/api/auth/me")).json()) as { tenantId?: string };
  await api.dispose();
  expect(eu.tenantId, "loja do usuário de teste").toBeTruthy();
  loja = eu.tenantId!;

  const ligado = ok(await banco.from("tenant_settings").select("site_enabled").eq("tenant_id", loja).limit(1));
  liberadaAntes = ligado[0] ? Boolean(ligado[0].site_enabled) : null;
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ajustesAntes = ok(await banco.from("site_settings").select("*").eq("tenant_id", loja).limit(1))[0] ?? null;
  // A marca começa vazia. O resto se grava pela tela, que derruba o cache: gravado aqui, a página no ar leria o antigo.
  if (ajustesAntes) ok(await banco.from("site_settings").update({ brand: {} }).eq("tenant_id", loja).select("tenant_id"));
});

test.afterAll(async () => {
  if (!loja) return;
  if (paginaId) {
    const { path } = ok(await banco.from("site_pages").select("path").eq("tenant_id", loja).eq("id", paginaId).single());
    ok(await banco.from("journey_pages").delete().eq("tenant_id", loja).like("path", `%${path}`).select("path"));
    ok(await banco.from("site_pages").delete().eq("tenant_id", loja).eq("id", paginaId).select("id"));
  }
  if (ajustesAntes) ok(await banco.from("site_settings").upsert(ajustesAntes, { onConflict: "tenant_id" }).select("tenant_id"));
  else ok(await banco.from("site_settings").delete().eq("tenant_id", loja).select("tenant_id"));
  if (liberadaAntes !== true) {
    ok(await banco.from("tenant_settings").update({ site_enabled: liberadaAntes ?? false }).eq("tenant_id", loja).select("tenant_id"));
  }
});

test.beforeEach(() => {
  exigeCredenciais();
  test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");
});

const campo = (page: Page, id: string) => page.locator(`[id="${idDoCampo(id)}"]`);
const salvo = (page: Page) => expect(page.getByText("Rascunho salvo", { exact: true })).toBeVisible({ timeout: 30_000 });
const abrirParte = (page: Page, nome: string) =>
  page.getByRole("navigation", { name: "Partes da página" }).getByRole("button", { name: new RegExp(`^${nome}`) }).click();

async function salvarDadosDaLoja(page: Page, preencher: () => Promise<void>) {
  await page.goto("/painel/pages/site/dados");
  await expect(page.locator("#loja-nome")).toBeVisible({ timeout: 30_000 });
  await preencher();
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByText("Dados da loja salvos.")).toBeVisible({ timeout: 30_000 });
}

test("criar, ver o que falta, confirmar, publicar e abrir a página de texto", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const falta = page.getByRole("dialog", { name: "Falta para publicar" });

  await test.step("cria pelo modelo", async () => {
    await page.goto("/painel/pages");
    await page.getByRole("button", { name: "Usar este modelo: Página de texto" }).click({ timeout: 30_000 });
    await page.waitForURL(/\/painel\/pages\/site\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    paginaId = new URL(page.url()).pathname.split("/").pop()!;
    await abrirParte(page, "Texto");
    await expect(page.getByText("Fotos não entram neste texto.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Adicionar foto" })).toHaveCount(0);
  });

  await test.step("publicar diz o que falta", async () => {
    await page.locator("#modelo-publicar").click();
    await expect(falta).toContainText("Preencha o contato: o texto usa {contato}.");
    await expect(falta).toContainText("Preencha a razão social: o texto usa {razao}.");
    await expect(falta).toContainText("Preencha o CNPJ e o endereço em Dados da loja: o texto usa {cnpj} e {endereco}.");
    await expect(falta.getByRole("button", { name: "Publicar", exact: true })).toBeDisabled();
    await falta.getByRole("button", { name: "Fechar" }).click();
  });

  await test.step("preenche, confirma o texto e publica", async () => {
    const editor = page.url();
    await salvarDadosDaLoja(page, async () => {
      await page.locator("#loja-nome").fill("Loja Exemplo");
      await page.locator("#loja-cnpj").fill("11222333000181");
      await page.locator("#loja-endereco").fill("Rua Exemplo, 10, Centro");
    });
    await page.goto(editor);
    await abrirParte(page, "Texto");
    await campo(page, "contato").fill("contato@loja-exemplo.com.br");
    await abrirParte(page, "Rodapé");
    await campo(page, "razao_social").fill("Loja Exemplo Ltda");
    await salvo(page);
    await page.locator("#modelo-publicar").click();
    await falta.getByLabel("É isto mesmo que a minha loja faz").check();
    await falta.getByRole("button", { name: "Publicar", exact: true }).click();
  });

  const publicada = page.getByRole("dialog", { name: "Sua página está no ar" });
  await expect(publicada).toContainText("Nenhuma política da loja leva a esta página.", { timeout: 30_000 });
  await expect(publicada.getByRole("link", { name: "Abrir Dados da loja" })).toHaveAttribute("href", "/painel/pages/site/dados");
  const url = await publicada.getByRole("link", { name: "Abrir", exact: true }).getAttribute("href");

  await test.step("põe a página nas políticas da loja", async () => {
    const { path } = ok(await banco.from("site_pages").select("path").eq("tenant_id", loja).eq("id", paginaId).single());
    await salvarDadosDaLoja(page, async () => {
      await page.getByRole("button", { name: "Adicionar política" }).click();
      await page.locator("#loja-politica-0-nome").fill("Privacidade");
      await page.locator("#loja-politica-0-url").fill(path as string);
      await page.getByRole("button", { name: "Adicionar política" }).click();
      await page.locator("#loja-politica-1-nome").fill("Trocas");
      await page.locator("#loja-politica-1-url").fill("https://loja-exemplo.com.br/trocas");
    });
  });

  await test.step("quem visita lê o texto com os dados da loja", async () => {
    const contexto = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const tela = await contexto.newPage();
    const resposta = await tela.goto(new URL(url!).pathname);
    expect(resposta?.status()).toBe(200);
    await expect(tela.getByRole("heading", { level: 1 })).toHaveText("Política de privacidade");
    await expect(tela.getByText(/^Atualizada em \d{2}\/\d{2}\/\d{4}\.$/)).toBeVisible();
    await expect(tela.getByText("Loja Exemplo Ltda, CNPJ 11.222.333/0001-81. Rua Exemplo, 10, Centro.")).toBeVisible();
    await expect(tela.locator("footer")).toContainText("Loja Exemplo Ltda · CNPJ 11.222.333/0001-81");
    // A política que aponta para a própria página não se repete no rodapé dela.
    await expect(tela.locator("footer").getByRole("link", { name: "Trocas" })).toBeVisible();
    await expect(tela.locator("footer").getByRole("link", { name: "Privacidade" })).toHaveCount(0);
    await expect(tela.locator("body")).not.toContainText(/\{(loja|razao|cnpj|endereco|contato|data)\}/);
    await semErroDeRuntime(tela);
    await contexto.close();
  });
  await semErroDeRuntime(page);
});
