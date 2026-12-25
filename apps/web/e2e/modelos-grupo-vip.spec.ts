import { randomInt, randomUUID } from "node:crypto";

import { expect, test, type Page, type APIRequestContext, type PlaywrightWorkerArgs } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloGrupoVip } from "../src/lib/modelos/grupo-vip";
import { ehBancoDeTeste } from "./banco-de-teste";
import { comFotosDaLoja } from "./modelos-fotos";
import { ESTADO_LOGADO, TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * A página pronta "Grupo VIP" de verdade, com banco: publicar, abrir, cadastrar e publicar de novo (Jornada, M3).
 *
 * Loja FIXA própria (criada no primeiro run, regravada nos outros), nunca a loja de QA: o cadastro cria linhas em
 * `site_captures`, que as telas de anúncios da loja de QA contam. Dado todo inventado.
 *
 * A primeira publicação vai direto na RPC, com as fotos de exemplo que a rota recusaria: é o que prova que elas não
 * aparecem no ar. A segunda passa pela rota de publicar, com o usuário de teste membro da loja fixa só durante o spec.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const LOJA = "e2e-modelos-fixa";
const ENDERECO = "e2e-modelos";
const LINK = "e2e-modelos-vip";
const PAGINA = `/s/${ENDERECO}/vip`;

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
let loja = "";
let campanha = "";
let paginaId = "";
const numeros: string[] = [];
/** Usuário de teste posto como membro da loja fixa; sai no fim. */
let membro = "";

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

/** Grava o rascunho e publica pela RPC, sem as conferências da rota. */
async function publicar(titulo: string): Promise<void> {
  const { rev } = ok(await banco.from("site_pages").select("rev").eq("tenant_id", loja).eq("id", paginaId).single());
  ok(
    await banco
      .from("site_pages")
      .update({ draft: { ...modeloGrupoVip.exemplo, titulo, campanha }, rev: rev + 1 })
      .eq("tenant_id", loja)
      .eq("id", paginaId)
      .select("id"),
  );
  ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: paginaId, p_rev: rev + 1, p_por: null }));
}

/** A API como o painel a chama: o usuário de teste, dono desta loja enquanto o arquivo roda. */
async function apiDaLoja(playwright: PlaywrightWorkerArgs["playwright"], baseURL: string | undefined): Promise<APIRequestContext> {
  const api = await playwright.request.newContext({
    baseURL,
    storageState: ESTADO_LOGADO,
    // Como o painel escolhe a loja.
    extraHTTPHeaders: { "x-tenant-id": loja },
  });
  const { data } = await banco.auth.admin.listUsers({ perPage: 1000 });
  const eu = data.users.find((u) => u.email === process.env.E2E_EMAIL);
  expect(eu, "usuário de teste").toBeTruthy();
  const jaEra = ok(await banco.from("memberships").select("tenant_id").eq("tenant_id", loja).eq("user_id", eu!.id));
  if (!jaEra.length) {
    ok(
      await banco
        .from("memberships")
        .insert({ tenant_id: loja, user_id: eu!.id, role: "owner", accepted_at: new Date().toISOString() })
        .select("tenant_id"),
    );
  }
  membro = eu!.id;
  return api;
}

async function semear(): Promise<void> {
  const existente = ok(await banco.from("organizations").select("id").eq("slug", LOJA).limit(1));
  loja = existente[0]?.id ?? randomUUID();
  if (!existente[0]) {
    ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo E2E", slug: LOJA, status: "active" }).select("id"));
  }
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(
    await banco
      .from("site_settings")
      .upsert({ tenant_id: loja, slug: ENDERECO, brand: { nome: "Loja Exemplo" } }, { onConflict: "tenant_id" })
      .select("tenant_id"),
  );

  const campanhas = ok(await banco.from("campaign_groups").select("id").eq("tenant_id", loja).eq("slug", LINK).limit(1));
  campanha =
    campanhas[0]?.id ??
    ok(await banco.from("campaign_groups").insert({ tenant_id: loja, name: "Grupo VIP Exemplo", slug: LINK, group_ids: [] }).select("id").single()).id;
  const links = ok(await banco.from("tracked_links").select("id").eq("tenant_id", loja).eq("slug", LINK).limit(1));
  if (!links[0]) {
    ok(
      await banco
        .from("tracked_links")
        .insert({ tenant_id: loja, campaign_group_id: campanha, slug: LINK, target_url: "https://chat.whatsapp.com/E2ELojaExemplo0009" })
        .select("id"),
    );
  }

  const paginas = ok(await banco.from("site_pages").select("id").eq("tenant_id", loja).eq("path", "/vip").limit(1));
  paginaId =
    paginas[0]?.id ??
    ok(await banco.from("site_pages").insert({ tenant_id: loja, path: "/vip", name: "Grupo VIP", model: "grupo-vip", model_version: 1 }).select("id").single()).id;
}

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  await semear();
});

test.afterAll(async () => {
  if (!TEM_BANCO) return;
  if (membro) ok(await banco.from("memberships").delete().eq("tenant_id", loja).eq("user_id", membro).select("tenant_id"));
  if (numeros.length) ok(await banco.from("site_captures").delete().eq("tenant_id", loja).in("whatsapp", numeros).select("id"));
});

test.beforeEach(() => test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)"));

const primeiro = `Primeiro título ${randomInt(1_000_000)}`;

async function abrir(page: Page): Promise<void> {
  const resposta = await page.goto(PAGINA);
  expect(resposta?.status()).toBe(200);
}

test("a página publicada abre, com a política de segurança dela e sem as fotos de exemplo", async ({ page, playwright }, info) => {
  await publicar(primeiro);
  // A RPC não derruba o cache: numa repetição, a página de antes ainda serviria. "No ar" de novo pela rota derruba.
  if (TEM_CREDENCIAIS) {
    const api = await apiDaLoja(playwright, info.project.use.baseURL);
    const { rev } = ok(await banco.from("site_pages").select("rev").eq("tenant_id", loja).eq("id", paginaId).single());
    const derrubado = await api.post(`/api/site/paginas/${paginaId}/situacao`, { data: { rev, situacao: "no_ar" } });
    expect(derrubado.status(), await derrubado.text()).toBe(200);
    await api.dispose();
  }
  const erros: string[] = [];
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  await abrir(page);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(primeiro);
  await expect(page.locator('[data-parte="formulario"]')).toBeVisible();
  expect(await page.locator('img[src*="/modelos/"]').count()).toBe(0);
  expect(erros.filter((e) => /Content Security Policy/i.test(e))).toEqual([]);
});

test("número errado avisa e foca o campo; número certo cadastra uma vez e leva ao link do grupo", async ({ page }) => {
  await abrir(page);
  const campo = page.locator("#wpp");
  await campo.fill("119999");
  await page.locator("#btn").click();
  await expect(page.locator("#wpp-msg")).toHaveText("Confira o número: DDD + 9 dígitos, como (11) 99999-9999.");
  await expect(campo).toBeFocused();

  const digitos = `119${String(randomInt(100_000_000)).padStart(8, "0")}`;
  numeros.push(`+55${digitos}`);
  await campo.fill(digitos);
  await page.locator("#btn").click();
  await page.waitForURL(new RegExp(`/r/${LINK}\\?cid=`));
  const cid = new URL(page.url()).searchParams.get("cid");

  const linhas = ok(await banco.from("site_captures").select("id, source").eq("tenant_id", loja).eq("whatsapp", `+55${digitos}`));
  expect(linhas).toEqual([{ id: cid, source: "pagina" }]);
});

test("publicar de novo pela rota: a mudança aparece na hora", async ({ page, playwright }, info) => {
  test.skip(!TEM_CREDENCIAIS, "precisa do usuário de teste para publicar pela rota");
  const segundo = `Segundo título ${randomInt(1_000_000)}`;
  // Guarda a página no cache antes: é a rota que tem de derrubá-lo.
  await abrir(page);

  const api = await apiDaLoja(playwright, info.project.use.baseURL);

  const { rev } = ok(await banco.from("site_pages").select("rev").eq("tenant_id", loja).eq("id", paginaId).single());
  ok(
    await banco
      .from("site_pages")
      .update({ draft: comFotosDaLoja({ ...modeloGrupoVip.exemplo, titulo: segundo, campanha }), rev: rev + 1 })
      .eq("tenant_id", loja)
      .eq("id", paginaId)
      .select("id"),
  );
  const publicada = await api.post(`/api/site/paginas/${paginaId}/publicar`, {
    data: { rev: rev + 1, confirmar: ["titulo_destaque", "texto", "beneficios.texto"] },
  });
  expect(publicada.status(), await publicada.text()).toBe(200);
  await api.dispose();

  await abrir(page);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(segundo);
});
