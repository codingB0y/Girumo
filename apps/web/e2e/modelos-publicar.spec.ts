import { randomInt, randomUUID } from "node:crypto";

import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloCatalogo } from "../src/lib/modelos/catalogo";
import { modeloGrupoVip } from "../src/lib/modelos/grupo-vip";
import { idDoCampo } from "../src/lib/modelos/editor";
import { lerMarca } from "../src/lib/modelos/marca";
import { faltaParaPublicar } from "../src/lib/modelos/publicar";
import type { Conteudo } from "../src/lib/modelos/tipos";
import { ehBancoDeTeste } from "./banco-de-teste";
import { comFotosDaLoja } from "./modelos-fotos";
import { ESTADO_LOGADO, exigeCredenciais, semErroDeRuntime, TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * Publicar uma página pronta de ponta a ponta (Jornada, M5b): a lojista cria o Grupo VIP no painel, publica, abre o
 * endereço público, muda, volta a uma versão, pausa e religa. Banco, rotas e cache de verdade, na loja do usuário de
 * teste. O que o teste cria é apagado no fim, e a liberação da loja volta a ser o que era. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const SORTE = randomInt(1_000_000);
const LINK = `e2e-publicar-${SORTE}`;
const PRIMEIRO = `Coleção Exemplo ${SORTE}`;
const SEGUNDO = `Reposição Exemplo ${SORTE}`;
const WHATSAPP = "11900000000";

test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
let loja = "";
let campanha = "";
let paginaId = "";
/** Endereços por onde a página passou num teste: sobram redirecionamento e linha da Jornada. */
const largados: string[] = [];
/** Páginas que um teste criou direto no banco. */
const criadas: string[] = [];
/** Como a loja estava antes, para devolver. */
let liberadaAntes: boolean | null = null;
let tinhaEndereco = false;
/** Só quando o teste mexe na marca da loja. */
let marcaAntes: { brand: unknown } | null = null;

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

  const ajustes = ok(await banco.from("tenant_settings").select("site_enabled").eq("tenant_id", loja).limit(1));
  liberadaAntes = ajustes[0] ? Boolean(ajustes[0].site_enabled) : null;
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  tinhaEndereco = ok(await banco.from("site_settings").select("tenant_id").eq("tenant_id", loja).limit(1)).length > 0;

  // Antiga de propósito: as telas do painel abrem na campanha mais nova.
  campanha = randomUUID();
  ok(
    await banco
      .from("campaign_groups")
      .insert({ id: campanha, tenant_id: loja, name: `Grupo VIP Exemplo ${SORTE}`, slug: LINK, group_ids: [], created_at: "2020-01-01T00:00:00Z" })
      .select("id"),
  );
  ok(
    await banco
      .from("tracked_links")
      .insert({ tenant_id: loja, campaign_group_id: campanha, slug: LINK, target_url: "https://chat.whatsapp.com/E2ELojaExemplo0010" })
      .select("id"),
  );
});

test.afterAll(async () => {
  if (!loja) return;
  if (largados.length) {
    const { slug } = ok(await banco.from("site_settings").select("slug").eq("tenant_id", loja).single());
    ok(await banco.from("site_redirects").delete().eq("tenant_id", loja).in("from_path", largados).select("from_path"));
    ok(await banco.from("journey_pages").delete().eq("tenant_id", loja).in("path", largados.map((c) => `/s/${slug}${c}`)).select("path"));
  }
  if (criadas.length) ok(await banco.from("site_pages").delete().eq("tenant_id", loja).in("id", criadas).select("id"));
  if (paginaId) {
    const caminho = await caminhoPublico().catch(() => null);
    if (caminho) ok(await banco.from("journey_pages").delete().eq("tenant_id", loja).eq("path", caminho).select("path"));
    ok(await banco.from("site_pages").delete().eq("tenant_id", loja).eq("id", paginaId).select("id"));
  }
  ok(await banco.from("tracked_links").delete().eq("tenant_id", loja).eq("slug", LINK).select("id"));
  ok(await banco.from("campaign_groups").delete().eq("tenant_id", loja).eq("id", campanha).select("id"));
  if (!tinhaEndereco) ok(await banco.from("site_settings").delete().eq("tenant_id", loja).select("tenant_id"));
  else if (marcaAntes) ok(await banco.from("site_settings").update(marcaAntes).eq("tenant_id", loja).select("tenant_id"));
  if (liberadaAntes !== true) {
    ok(await banco.from("tenant_settings").update({ site_enabled: liberadaAntes ?? false }).eq("tenant_id", loja).select("tenant_id"));
  }
});

test.beforeEach(() => {
  exigeCredenciais();
  test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");
});

/** `/s/<loja>/<página>`, do que está no banco. */
async function caminhoPublico(): Promise<string> {
  const { slug } = ok(await banco.from("site_settings").select("slug").eq("tenant_id", loja).single());
  const { path } = ok(await banco.from("site_pages").select("path").eq("tenant_id", loja).eq("id", paginaId).single());
  return `/s/${slug}${path}`;
}

const campo = (page: Page, id: string) => page.locator(`[id="${idDoCampo(id)}"]`);
const botaoPublicar = (page: Page) => page.locator("#modelo-publicar");
const noAr = (page: Page) => page.getByRole("dialog", { name: "Sua página está no ar" });

async function abrirParte(page: Page, nome: string) {
  await page.getByRole("navigation", { name: "Partes da página" }).getByRole("button", { name: new RegExp(`^${nome}`) }).click();
}

/** Muda um campo e espera o salvar automático terminar. */
async function salvando(page: Page, mudar: () => Promise<unknown>) {
  const salvo = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith(`/api/site/paginas/${paginaId}`));
  await mudar();
  expect((await salvo).status()).toBe(200);
  await expect(page.getByText("Rascunho salvo", { exact: true })).toBeVisible();
}

async function fechar(page: Page, nome: string) {
  const dialogo = page.getByRole("dialog", { name: nome });
  await dialogo.getByRole("button", { name: "Fechar" }).click();
  await expect(dialogo).toHaveCount(0);
}

/** Quem visita: outro navegador, sem sessão. */
async function visitante(browser: Browser) {
  const contexto = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  return { contexto, tela: await contexto.newPage() };
}

async function ve(tela: Page, titulo: string) {
  const resposta = await tela.goto(await caminhoPublico());
  expect(resposta?.status()).toBe(200);
  await expect(tela.getByRole("heading", { level: 1 })).toContainText(titulo);
}

test("criar, publicar, ver, mudar, voltar versão, pausar e religar", async ({ page, browser }) => {
  test.setTimeout(150_000);

  await test.step("cria a página a partir do modelo", async () => {
    await page.goto("/painel/pages");
    await page.getByRole("button", { name: "Usar este modelo: Grupo VIP" }).click({ timeout: 30_000 });
    await page.waitForURL(/\/painel\/pages\/site\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    paginaId = new URL(page.url()).pathname.split("/").pop()!;
    // A loja do painel é a mesma que o teste preparou.
    ok(await banco.from("site_pages").select("id").eq("tenant_id", loja).eq("id", paginaId).single());
  });

  await test.step("escreve o título e escolhe a campanha", async () => {
    await abrirParte(page, "Chamada");
    await salvando(page, () => campo(page, "titulo").fill(PRIMEIRO));
    await abrirParte(page, "Formulário");
    await salvando(page, () => campo(page, "campanha").selectOption(campanha));
  });

  await test.step("publicar trava nas fotos de exemplo", async () => {
    await botaoPublicar(page).click();
    const falta = page.getByRole("dialog", { name: "Falta para publicar" });
    await expect(falta).toContainText("Troque a foto de exemplo por uma foto sua.");
    await fechar(page, "Falta para publicar");
  });

  await test.step("com as fotos da loja e as promessas confirmadas, vai ao ar", async () => {
    const atual = ok(await banco.from("site_pages").select("draft, rev").eq("tenant_id", loja).eq("id", paginaId).single());
    ok(
      await banco
        .from("site_pages")
        .update({ draft: comFotosDaLoja(atual.draft as Record<string, unknown>), rev: atual.rev + 1 })
        .eq("tenant_id", loja)
        .eq("id", paginaId)
        .select("id"),
    );
    await page.reload();
    await expect(botaoPublicar(page)).toBeEnabled({ timeout: 30_000 });
    await botaoPublicar(page).click();

    const falta = page.getByRole("dialog", { name: "Falta para publicar" });
    const promessas = falta.getByLabel("É verdade na minha loja");
    await expect(promessas).toHaveCount(3);
    for (const caixa of await promessas.all()) await caixa.check();
    await falta.getByRole("button", { name: "Publicar", exact: true }).click();

    await expect(noAr(page)).toBeVisible();
    const url = await noAr(page).getByRole("link", { name: "Abrir" }).getAttribute("href");
    // O host mostrado é o público; o teste abre o mesmo caminho no servidor dele.
    expect(new URL(url!).pathname).toBe(await caminhoPublico());
    await fechar(page, "Sua página está no ar");
  });

  const { contexto, tela } = await visitante(browser);
  await test.step("quem visita vê a página", async () => {
    await ve(tela, PRIMEIRO);
    await expect(tela.locator('[data-parte="formulario"]')).toBeVisible();
  });

  await test.step("publicar de novo troca o que está no ar", async () => {
    await abrirParte(page, "Chamada");
    await salvando(page, () => campo(page, "titulo").fill(SEGUNDO));
    // Salvar não publica.
    await ve(tela, PRIMEIRO);
    await botaoPublicar(page).click();
    await expect(noAr(page)).toBeVisible();
    await fechar(page, "Sua página está no ar");
    await ve(tela, SEGUNDO);
  });

  await test.step("voltar à versão 1 traz o texto antigo", async () => {
    await page.getByRole("button", { name: "Versões", exact: true }).click();
    const versoes = page.getByRole("dialog", { name: "Versões publicadas" });
    await versoes.getByRole("button", { name: "Voltar para a versão 1" }).click();
    await versoes.getByRole("button", { name: "Voltar para esta", exact: true }).click();
    await expect(noAr(page)).toBeVisible({ timeout: 30_000 });
    await fechar(page, "Sua página está no ar");
    await ve(tela, PRIMEIRO);
    await abrirParte(page, "Chamada");
    await expect(campo(page, "titulo")).toHaveValue(PRIMEIRO);
  });

  await test.step("pausada dá 404; religada volta", async () => {
    await page.getByRole("button", { name: "Pausar", exact: true }).click();
    const pergunta = page.getByRole("dialog", { name: "Pausar a página?" });
    await pergunta.getByRole("button", { name: "Pausar", exact: true }).click();
    await expect(page.getByText("Pausada", { exact: true })).toBeVisible();
    const pausada = await tela.goto(await caminhoPublico());
    expect(pausada?.status()).toBe(404);
    await expect(tela.getByText("Página não encontrada.")).toBeVisible();

    await page.getByRole("button", { name: "Voltar ao ar" }).click();
    await expect(page.getByRole("button", { name: "Pausar", exact: true })).toBeVisible();
    await ve(tela, PRIMEIRO);
  });

  await contexto.close();
  await semErroDeRuntime(page);
});

type Aberta = { pagina: { rev: number; rascunho: Record<string, unknown>; escondidas: string[] } };

/** Salva um título pela API, como o editor, e devolve o `rev` novo. */
async function salvarTitulo(api: APIRequestContext, titulo: string): Promise<number> {
  const url = `/api/site/paginas/${paginaId}`;
  const { pagina } = (await (await api.get(url)).json()) as Aberta;
  const r = await api.patch(url, { data: { rev: pagina.rev, rascunho: { ...pagina.rascunho, titulo }, escondidas: pagina.escondidas } });
  expect(r.status()).toBe(200);
  return ((await r.json()) as { rev: number }).rev;
}

async function quantasVersoes(api: APIRequestContext): Promise<number> {
  const r = await api.get(`/api/site/paginas/${paginaId}/versoes`);
  expect(r.status()).toBe(200);
  return ((await r.json()) as { versoes: unknown[] }).versoes.length;
}

test("duas pessoas publicando ao mesmo tempo: sai uma versão só", async ({ page }) => {
  const api = page.request;
  const rev = await salvarTitulo(api, `Ao mesmo tempo ${SORTE}`);
  const antes = await quantasVersoes(api);

  const publicar = () => api.post(`/api/site/paginas/${paginaId}/publicar`, { data: { rev } });
  const respostas = await Promise.all([publicar(), publicar()]);

  expect(await quantasVersoes(api)).toBe(antes + 1);
  // Quem chegou depois leva 409, mesmo que leia o publicado já depois do outro gravar.
  expect(respostas.map((r) => r.status()).sort()).toEqual([200, 409]);
  expect(await respostas.find((r) => r.status() === 409)!.json()).toMatchObject({ motivo: "rev" });
});

test("o endereço publicado entra no funil da Jornada, e o que a loja corrigiu não muda", async ({ page }) => {
  const caminho = await caminhoPublico();
  const linhas = async () => ok(await banco.from("journey_pages").select("funnel, source").eq("tenant_id", loja).eq("path", caminho));
  expect(await linhas()).toEqual([{ funnel: "vip", source: "modelo" }]);

  ok(await banco.from("journey_pages").update({ funnel: "loja", source: "manual" }).eq("tenant_id", loja).eq("path", caminho).select("path"));
  const rev = await salvarTitulo(page.request, `Depois da correção ${SORTE}`);
  const r = await page.request.post(`/api/site/paginas/${paginaId}/publicar`, { data: { rev } });
  expect(r.status()).toBe(200);
  expect(await linhas()).toEqual([{ funnel: "loja", source: "manual" }]);
});

/** Segura o primeiro pedido de `metodo` a `caminho` até `soltar`. `chegou` resolve quando ele sai da tela. */
async function segurar(page: Page, metodo: string, caminho: string) {
  let soltar!: () => void;
  const preso = new Promise<void>((pronto) => (soltar = pronto));
  const chegou = page.waitForRequest((r) => r.method() === metodo && r.url().endsWith(caminho));
  await page.route(`**${caminho}`, async (rota) => {
    if (rota.request().method() === metodo) await preso;
    await rota.continue();
  });
  return { chegou, soltar };
}

test("nas folhas o foco não se perde, e o que se digita durante um envio fica", async ({ page }) => {
  test.setTimeout(90_000);
  const url = `/api/site/paginas/${paginaId}`;
  await page.goto(`/painel/pages/site/${paginaId}`);
  const botaoVersoes = page.getByRole("button", { name: "Versões", exact: true });
  await expect(botaoVersoes).toBeEnabled({ timeout: 30_000 });
  const versoes = page.getByRole("dialog", { name: "Versões publicadas" });
  const voltarPara1 = versoes.getByRole("button", { name: "Voltar para a versão 1" });

  await test.step("fechar as versões devolve o foco a quem abriu", async () => {
    await botaoVersoes.click();
    await expect(voltarPara1).toBeVisible();
    await fechar(page, "Versões publicadas");
    await expect.soft(botaoVersoes).toBeFocused({ timeout: 3_000 });
  });

  await test.step("escolher uma versão e cancelar levam o foco junto", async () => {
    await botaoVersoes.click();
    await voltarPara1.press("Enter");
    await expect.soft(versoes.getByText("Voltar para a versão 1?")).toBeFocused({ timeout: 3_000 });
    await versoes.getByRole("button", { name: "Cancelar" }).press("Enter");
    await expect.soft(versoes.getByRole("list")).toBeFocused({ timeout: 3_000 });
    await fechar(page, "Versões publicadas");
  });

  await test.step("voltar versão com o salvar no ar diz por que não foi", async () => {
    const salvar = await segurar(page, "PATCH", url);
    await abrirParte(page, "Chamada");
    await campo(page, "titulo").fill(`Salvando ${SORTE}`);
    await botaoVersoes.click();
    await salvar.chegou;
    await voltarPara1.click();
    await versoes.getByRole("button", { name: "Voltar para esta", exact: true }).click();
    await expect.soft(versoes.getByRole("alert")).toContainText("Espere terminar de salvar", { timeout: 3_000 });
    salvar.soltar();
    await expect(page.getByText("Rascunho salvo", { exact: true })).toBeVisible();
    await fechar(page, "Versões publicadas");
  });

  await test.step("busca: o que se digita durante o envio fica", async () => {
    const titulo = page.locator("#modelo-busca-titulo");
    await titulo.fill("Busca enviada");
    const envio = await segurar(page, "PUT", `${url}/busca`);
    await page.locator("form", { has: titulo }).getByRole("button", { name: "Salvar", exact: true }).click();
    await envio.chegou;
    await titulo.fill("Busca digitada depois");
    envio.soltar();
    await expect(page.getByText("Salvo.", { exact: true })).toBeVisible();
    await expect.soft(titulo).toHaveValue("Busca digitada depois", { timeout: 3_000 });
  });

  await test.step("endereço: o que se digita durante o envio fica", async () => {
    const endereco = page.locator("#modelo-endereco");
    const enviado = `e2e-enviado-${SORTE}`;
    largados.push(`/${await endereco.inputValue()}`, `/${enviado}`);
    await endereco.fill(enviado);
    const envio = await segurar(page, "PUT", `${url}/endereco`);
    await page.getByRole("button", { name: "Mudar endereço" }).click();
    await envio.chegou;
    await endereco.fill(`e2e-depois-${SORTE}`);
    envio.soltar();
    await expect(page.getByText(/^Endereço mudado/)).toBeVisible();
    await expect.soft(endereco).toHaveValue(`e2e-depois-${SORTE}`, { timeout: 3_000 });
  });
});

/** Um catálogo pronto para publicar: sem a parte das fotos de exemplo, e com as promessas já confirmadas. */
async function criarCatalogo(caminho: string, nome: string, menu: Conteudo["menu"]): Promise<string> {
  const conteudo: Conteudo = { ...modeloCatalogo.exemplo, menu };
  const escondidas = ["loja"];
  const promessas = faltaParaPublicar({
    modelo: modeloCatalogo, conteudo, confirmadas: [], escondidas, marca: lerMarca({ nome: "Loja Exemplo", whatsapp: WHATSAPP }),
    grupos: {}, chats: [], caminhos: [],
  }).flatMap((f) => (f.confirmar ? [f.confirmar] : []));
  const linha = {
    tenant_id: loja, path: caminho, name: nome, model: "catalogo", model_version: modeloCatalogo.versao, draft: conteudo, hidden: escondidas, confirmed: promessas,
  };
  const { id } = ok(await banco.from("site_pages").insert(linha).select("id").single()) as { id: string };
  criadas.push(id);
  largados.push(caminho);
  return id;
}

test("botão para página fora do ar: avisa no campo e ao publicar, e o aviso some quando ela vai ao ar", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { brand, slug } = ok(await banco.from("site_settings").select("brand, slug").eq("tenant_id", loja).single());
  marcaAntes = { brand };
  ok(await banco.from("site_settings").update({ brand: { ...(brand as object), whatsapp: WHATSAPP } }).eq("tenant_id", loja).select("tenant_id"));
  const { contexto, tela } = await visitante(browser);
  try {
    const outra = { caminho: `/e2e-outra-${SORTE}`, nome: `Outra Exemplo ${SORTE}` };
    const idDaOutra = await criarCatalogo(outra.caminho, outra.nome, []);
    const esta = `/e2e-esta-${SORTE}`;
    const id = await criarCatalogo(esta, `Esta Exemplo ${SORTE}`, [{ texto: "Ver a outra", link: { tipo: "pagina", caminho: outra.caminho } }]);
    const frase = `“${outra.nome}” ainda não está no ar.`;
    const link = campo(page, "menu.0.link");
    const aviso = page.locator(`[id="${idDoCampo("menu.0.link")}-aviso"]`);
    const botaoNaPagina = tela.getByRole("link", { name: "Ver a outra" }).first();

    await test.step("no campo, antes de publicar", async () => {
      await page.goto(`/painel/pages/site/${id}`);
      await expect(botaoPublicar(page)).toBeEnabled({ timeout: 30_000 });
      await abrirParte(page, "Topo");
      await expect(aviso).toContainText(frase);
    });

    await test.step("publicar não trava, e a folha leva ao campo", async () => {
      await botaoPublicar(page).click();
      await expect(noAr(page)).toContainText("Confira antes de divulgar");
      await expect(noAr(page)).toContainText(frase);
      await noAr(page).getByRole("button", { name: "Ir para Leva para em Topo, item 1" }).click();
      await expect(noAr(page)).toHaveCount(0);
      await expect(link).toBeFocused();
    });

    await test.step("quem visita não vê o botão", async () => {
      expect((await tela.goto(`/s/${slug}${esta}`))?.status()).toBe(200);
      await expect(tela.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(botaoNaPagina).toHaveCount(0);
    });

    await test.step("com a outra no ar, o aviso some sem recarregar e o botão aparece", async () => {
      const { rev } = ok(await banco.from("site_pages").select("rev").eq("tenant_id", loja).eq("id", idDaOutra).single());
      const publicada = await page.request.post(`/api/site/paginas/${idDaOutra}/publicar`, { data: { rev } });
      expect(publicada.status(), await publicada.text()).toBe(200);
      expect(((await publicada.json()) as { avisos: unknown[] }).avisos).toEqual([]);
      // Voltar para a aba relê os dados da loja.
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(aviso).toHaveCount(0);
      // Nem salvar nem publicar trazem de volta o que valia antes da releitura.
      const salvou = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith(`/api/site/paginas/${id}`));
      await campo(page, "menu.0.texto").fill("Ver a outra página");
      expect((await salvou).status()).toBe(200);
      await expect(page.getByText("Rascunho salvo", { exact: true })).toBeVisible();
      await expect(aviso).toHaveCount(0);
      await botaoPublicar(page).click();
      await expect(noAr(page)).toBeVisible();
      await expect(noAr(page).getByText("Confira antes de divulgar")).toHaveCount(0);
      await expect(aviso).toHaveCount(0);
      await tela.goto(`/s/${slug}${esta}`);
      await expect(botaoNaPagina).toHaveAttribute("href", `/s/${slug}${outra.caminho}`);
    });
    await semErroDeRuntime(page);
  } finally {
    await contexto.close();
  }
});

test("no celular, a folha do que falta agrupa, conta e lembra o que foi marcado", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const caminho = `/e2e-falta-${SORTE}`;
  const linha = {
    tenant_id: loja, path: caminho, name: `Falta Exemplo ${SORTE}`, model: "grupo-vip", model_version: modeloGrupoVip.versao,
    draft: modeloGrupoVip.exemplo, hidden: [], confirmed: [],
  };
  const { id } = ok(await banco.from("site_pages").insert(linha).select("id").single()) as { id: string };
  criadas.push(id);
  largados.push(caminho);

  await page.goto(`/painel/pages/site/${id}`);
  await expect(botaoPublicar(page)).toBeEnabled({ timeout: 30_000 });
  await botaoPublicar(page).click();
  const folha = page.getByRole("dialog", { name: "Falta para publicar" });
  const total = folha.getByRole("status");
  const caixas = folha.getByRole("checkbox");
  const fotos = folha.getByRole("region", { name: /^Fotos para trocar/ }).getByRole("button");

  await expect(folha.getByRole("heading", { level: 3 })).toHaveText([
    /^Confirme o que é verdade na sua loja/, /^Fotos para trocar/, /^Para preencher/,
  ]);
  await expect(caixas).toHaveCount(3);
  const quantas = await fotos.count();
  await expect(total).toHaveText(`Faltam ${quantas} fotos, 3 confirmações e 1 campo.`);
  await expect(folha.getByText("Troque a foto de exemplo por uma foto sua.")).toHaveCount(1);
  for (const foto of await fotos.all()) expect((await foto.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await folha.evaluate((el) => [...el.querySelectorAll("*")].every((n) => n.getBoundingClientRect().right <= 390))).toBe(true);

  await caixas.nth(0).press("Space");
  await caixas.nth(1).check();
  await expect(total).toHaveText(`Faltam ${quantas} fotos, 1 confirmação e 1 campo.`);

  await fotos.first().press("Enter");
  await expect(folha).toHaveCount(0);
  await botaoPublicar(page).click();
  await expect(caixas.nth(0)).toBeChecked();
  await expect(caixas.nth(1)).toBeChecked();
  await expect(caixas.nth(2)).not.toBeChecked();
  await expect(total).toHaveText(`Faltam ${quantas} fotos, 1 confirmação e 1 campo.`);

  // A frase mudou: a marca dela cai, a da outra fica.
  await fechar(page, "Falta para publicar");
  await abrirParte(page, "Chamada");
  const salvo = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith(`/api/site/paginas/${id}`));
  await campo(page, "titulo_destaque").fill("com novidade toda semana");
  expect((await salvo).status()).toBe(200);
  await expect(botaoPublicar(page)).toBeEnabled();
  await botaoPublicar(page).click();
  await expect(total).toHaveText(`Faltam ${quantas} fotos, 2 confirmações e 1 campo.`);
});
