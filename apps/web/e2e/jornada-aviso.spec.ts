import { randomUUID } from "node:crypto";
import { request as pedirHttp } from "node:http";

import { expect, test, type Browser, type BrowserContext, type Page, type Route } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { documentoPadrao } from "../src/lib/bio/documento";
import { modeloGrupoVip } from "../src/lib/modelos/grupo-vip";
import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL } from "./caminhos";

/**
 * O aviso de cookies (Jornada C1) no app de verdade, com banco, nas quatro superfícies: bio, `/p/`, `/s/` e `/r/`.
 *
 * O navegador visita `https://www.girumo.com.br`, como em produção (cookie, origem da etiqueta e CSP são as de lá); o
 * Playwright leva cada pedido ao servidor local. Meta e Google viram um arquivo vazio, então o que cada página pediu a
 * eles fica na fila do `fbq` e no `dataLayer`. Nada sai para a internet.
 *
 * Duas lojas FIXAS e próprias (com e sem aviso): os caches da Jornada são por loja, e a loja de QA não muda. No fim a
 * Jornada das duas é desligada. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const GIRUMO = "https://www.girumo.com.br";
const PIXEL = "123456789012345";
const GA4 = "G-E2EAVISO1";
/** Sem "Headless" no nome: o aviso não aparece para robô. */
const NAVEGADOR = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const NEGADO = { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
const CONCEDIDO = { ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" };
const RASTREADOR = /connect\.facebook\.net|facebook\.com|googletagmanager\.com|google-analytics\.com|doubleclick\.net/;

type Loja = { nome: string; chave: string; aviso: boolean; nova?: true };
const COM: Loja = { nome: "e2e-aviso-com", chave: "gs_e2eavisocom00000", aviso: true };
const SEM: Loja = { nome: "e2e-aviso-sem", chave: "gs_e2eavisosem00000", aviso: false };
/** Loja que acabou de entrar: sem linha em `journey_sites`, quem a cria é a primeira visita. */
const NOVA: Loja = { nome: "e2e-aviso-nova", chave: "", aviso: true, nova: true };
const caminhos = (l: Loja) => ({ bio: `/bio/${l.nome}`, lp: `/p/${l.nome}`, site: `/s/${l.nome}/vip`, link: `/r/${l.nome}` });

test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
const lojas: string[] = [];

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

const avisoNoBanco = (modo: "aviso" | "sem_aviso") => ({
  modo,
  versao: 1,
  texto: modo === "aviso" ? "Esta loja de exemplo anota a sua visita. Podemos usar também para anúncios?" : null,
  link: modo === "aviso" ? "https://loja-exemplo.com.br/privacidade" : null,
  sem_visita: true,
  declarado_em: null,
  declarado_por: null,
});

async function semear(l: Loja): Promise<void> {
  const existente = ok(await banco.from("organizations").select("id").eq("slug", l.nome).limit(1));
  const loja: string = existente[0]?.id ?? randomUUID();
  if (!existente[0]) {
    ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo Aviso", slug: l.nome, status: "active" }).select("id"));
  }
  lojas.push(loja);
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true, journey_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  if (l.nova) ok(await banco.from("journey_sites").delete().eq("tenant_id", loja).select("tenant_id"));
  else {
    ok(
      await banco
        .from("journey_sites")
        .upsert({ tenant_id: loja, site_key: l.chave, consent: avisoNoBanco(l.aviso ? "aviso" : "sem_aviso") }, { onConflict: "tenant_id" })
        .select("tenant_id"),
    );
  }

  // `/r/`: campanha com um grupo aberto, para o clique não cair no aviso de "grupo cheio".
  const jid = `12036300000000${l.nova ? "7103" : l.aviso ? "7101" : "7102"}@g.us`;
  ok(
    await banco
      .from("groups")
      .upsert(
        { tenant_id: loja, name: "Grupo Exemplo", whatsapp_group_id: jid, capacity: 1024, members: 3, is_admin: true, send_state: "open", invite_url: "https://chat.whatsapp.com/E2ELojaExemplo7001" },
        { onConflict: "tenant_id,whatsapp_group_id" },
      )
      .select("id"),
  );
  const metadata = { settings: { integracoes: { meta: { pixel_id: PIXEL }, ga4: { id: GA4 } } } };
  const campanhas = ok(await banco.from("campaign_groups").select("id").eq("tenant_id", loja).eq("slug", l.nome).limit(1));
  const campanha: string =
    campanhas[0]?.id ??
    ok(await banco.from("campaign_groups").insert({ tenant_id: loja, name: "Campanha Exemplo", slug: l.nome, group_ids: [jid], metadata }).select("id").single()).id;
  const links = ok(await banco.from("tracked_links").select("id").eq("tenant_id", loja).eq("slug", l.nome).limit(1));
  if (!links[0]) {
    ok(await banco.from("tracked_links").insert({ tenant_id: loja, campaign_group_id: campanha, slug: l.nome, target_url: "https://chat.whatsapp.com/E2ELojaExemplo7001" }).select("id"));
  }

  const documento = { ...documentoPadrao({ nome: "Loja Exemplo Aviso", campanhaId: null }), rastreio: { metaPixelId: PIXEL, ga4Id: GA4 } };
  const bios = ok(await banco.from("bio_pages").select("id").eq("tenant_id", loja).limit(1));
  if (!bios[0]) ok(await banco.from("bio_pages").insert({ tenant_id: loja, slug: l.nome, publicada: true, documento }).select("id"));
  else ok(await banco.from("bio_pages").update({ publicada: true, documento }).eq("tenant_id", loja).select("id"));

  const [modelo] = ok(await banco.from("landing_page_templates").select("id").limit(1));
  ok(
    await banco
      .from("landing_pages")
      .upsert(
        {
          tenant_id: loja,
          template_id: modelo.id,
          slug: l.nome,
          status: "published",
          campaign_slug: l.nome,
          meta_pixel_id: PIXEL,
          ga4_id: GA4,
          content: { store_name: "Loja Exemplo Aviso", headline: "Entre no grupo", description: "Página de exemplo.", photo_url: "/favicon.ico", group_topic: "novidades", primary_color: "cobalt" },
        },
        { onConflict: "slug" },
      )
      .select("id"),
  );

  ok(
    await banco
      .from("site_settings")
      .upsert({ tenant_id: loja, slug: l.nome, brand: { nome: "Loja Exemplo" }, tracking: { pixel: PIXEL, ga4: GA4 } }, { onConflict: "tenant_id" })
      .select("tenant_id"),
  );
  const paginas = ok(await banco.from("site_pages").select("id, rev").eq("tenant_id", loja).eq("path", "/vip").limit(1));
  const pagina =
    paginas[0] ?? ok(await banco.from("site_pages").insert({ tenant_id: loja, path: "/vip", name: "Grupo VIP", model: "grupo-vip", model_version: 1 }).select("id, rev").single());
  ok(await banco.from("site_pages").update({ draft: { ...modeloGrupoVip.exemplo, campanha }, rev: pagina.rev + 1 }).eq("tenant_id", loja).eq("id", pagina.id).select("id"));
  ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: pagina.id, p_rev: pagina.rev + 1, p_por: null }));
}

// --- O navegador --------------------------------------------------------------------------------

type Navegador = { contexto: BrowserContext; page: Page; pedidos: string[]; corpos: Map<string, string>; erros: string[] };

/** O pedido ao servidor local com o host de produção. `node:http` e não `route.fetch`, que guardaria cookie próprio. */
async function servirDoLocal(rota: Route, corpos: Map<string, string>): Promise<void> {
  const pedido = rota.request();
  const url = new URL(pedido.url());
  const local = new URL(BASE_URL);
  const cabecalhos = Object.fromEntries(Object.entries(await pedido.allHeaders()).filter(([n]) => !n.startsWith(":") && n !== "accept-encoding"));
  await new Promise<void>((pronto) => {
    const saida = pedirHttp(
      { hostname: local.hostname, port: local.port, method: pedido.method(), path: url.pathname + url.search, headers: { ...cabecalhos, host: url.host } },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (p: Buffer) => partes.push(p));
        res.on("end", () => {
          const body = Buffer.concat(partes);
          corpos.set(url.pathname, body.toString("utf8"));
          const headers: Record<string, string> = {};
          for (const [nome, valor] of Object.entries(res.headers)) {
            if (valor !== undefined && !/^(content-length|transfer-encoding|connection)$/.test(nome)) headers[nome] = Array.isArray(valor) ? valor.join("\n") : valor;
          }
          rota.fulfill({ status: res.statusCode ?? 502, headers, body }).then(pronto, () => pronto());
        });
      },
    );
    saida.on("error", () => void rota.abort().then(pronto, () => pronto()));
    saida.end(pedido.postDataBuffer() ?? undefined);
  });
}

async function novoNavegador(browser: Browser): Promise<Navegador> {
  const contexto = await browser.newContext({ userAgent: NAVEGADOR, storageState: { cookies: [], origins: [] } });
  const pedidos: string[] = [];
  const corpos = new Map<string, string>();
  const erros: string[] = [];
  contexto.on("request", (r) => pedidos.push(r.url()));
  await contexto.route("**/*", (rota) => {
    const url = rota.request().url();
    if (url.startsWith(`${GIRUMO}/`)) return servirDoLocal(rota, corpos);
    // Terceiros: arquivo vazio. O que a página pediu a eles fica na fila do fbq e no dataLayer.
    return rota.fulfill({ status: 200, contentType: url.includes("chat.whatsapp.com") ? "text/html" : "text/javascript", body: "" });
  });
  const page = await contexto.newPage();
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  return { contexto, page, pedidos, corpos, erros };
}

type Comando = unknown[];
const filaDoPixel = (page: Page) =>
  page.evaluate(() => ((window as unknown as { fbq?: { queue: ArrayLike<unknown>[] } }).fbq?.queue ?? []).map((a) => Array.from(a)) as Comando[]);
const camadaDoGtag = (page: Page) =>
  page.evaluate(() => ((window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? []).filter((a) => typeof a.length === "number").map((a) => Array.from(a)) as Comando[]);

const posicao = (fila: Comando[], ...inicio: string[]) => fila.findIndex((c) => inicio.every((v, i) => c[i] === v));
const ultimaPermissao = (fila: Comando[]) => fila.filter((c) => c[0] === "consent").at(-1);

async function abrir(n: Navegador, caminho: string): Promise<void> {
  n.pedidos.length = 0;
  const resposta = await n.page.goto(`${GIRUMO}${caminho}`);
  expect(resposta?.status(), caminho).toBe(200);
  await expect.poll(async () => posicao(await filaDoPixel(n.page), "init"), { message: `pixel em ${caminho}` }).toBeGreaterThanOrEqual(0);
  await expect.poll(async () => posicao(await camadaDoGtag(n.page), "config"), { message: `GA4 em ${caminho}` }).toBeGreaterThanOrEqual(0);
}

/** Nasceu negado: `revoke` antes do `init` e `default` negado antes do `config`; nada concedido depois. */
async function conferirNegado(page: Page, onde: string): Promise<void> {
  const pixel = await filaDoPixel(page);
  const revoga = posicao(pixel, "consent", "revoke");
  expect(revoga, `${onde}: revoke antes do init`).toBeGreaterThanOrEqual(0);
  expect(revoga).toBeLessThan(posicao(pixel, "init"));
  expect(ultimaPermissao(pixel), onde).toEqual(["consent", "revoke"]);
  const gtag = await camadaDoGtag(page);
  const padrao = posicao(gtag, "consent", "default");
  expect(padrao, `${onde}: default antes do config`).toBeGreaterThanOrEqual(0);
  expect(padrao).toBeLessThan(posicao(gtag, "config"));
  expect(gtag[padrao][2], onde).toEqual(NEGADO);
  expect(ultimaPermissao(gtag)?.[2], onde).toEqual(NEGADO);
}

/** Nasceu permitido (nenhum `revoke` nem `default`) e a etiqueta confirmou. */
async function conferirConcedido(page: Page, onde: string): Promise<void> {
  await expect.poll(async () => ultimaPermissao(await filaDoPixel(page)), { message: onde }).toEqual(["consent", "grant"]);
  await expect.poll(async () => ultimaPermissao(await camadaDoGtag(page))?.[2], { message: onde }).toEqual(CONCEDIDO);
  expect(posicao(await filaDoPixel(page), "consent", "revoke"), onde).toBe(-1);
  expect(posicao(await camadaDoGtag(page), "consent", "default"), onde).toBe(-1);
}

const banner = (page: Page) => page.getByRole("region", { name: "Aviso de cookies" });
const preferencias = (page: Page) => page.getByRole("button", { name: "Preferências de cookies" });

/** O `/r/` segue sozinho para o WhatsApp em 600 ms: o que vale é o HTML servido e o que ele pediu. */
async function abrirLink(n: Navegador, l: Loja): Promise<string> {
  n.pedidos.length = 0;
  n.corpos.delete(caminhos(l).link);
  await n.page.goto(`${GIRUMO}${caminhos(l).link}`, { waitUntil: "commit" });
  await n.page.waitForURL(/chat\.whatsapp\.com/);
  const html = n.corpos.get(caminhos(l).link) ?? "";
  expect(html, "tela de entrada do /r/").toContain("Abrindo o WhatsApp");
  return html;
}

async function linkSemRastreador(n: Navegador, l: Loja = COM): Promise<void> {
  const html = await abrirLink(n, l);
  expect(html).not.toMatch(/fbevents|fbq\(|gtag|googletagmanager|a\.js|p\.js|t\.js/);
  expect(n.pedidos.filter((u) => RASTREADOR.test(u))).toEqual([]);
  expect(n.pedidos.filter((u) => /\/j\/\w+\.js/.test(u))).toEqual([]);
}

async function linkComRastreador(n: Navegador, l: Loja): Promise<void> {
  const html = await abrirLink(n, l);
  expect(html).toContain(`fbq('init',"${PIXEL}")`);
  expect(html).toContain(`gtag('config',"${GA4}")`);
  expect(n.pedidos.some((u) => u.includes("connect.facebook.net/en_US/fbevents.js"))).toBe(true);
  expect(n.pedidos.some((u) => u.includes(`googletagmanager.com/gtag/js?id=${GA4}`))).toBe(true);
}

// --- Os testes ----------------------------------------------------------------------------------

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  await semear(COM);
  await semear(SEM);
  await semear(NOVA);
});

test.afterAll(async () => {
  if (!TEM_BANCO || !lojas.length) return;
  ok(await banco.from("tenant_settings").update({ journey_enabled: false }).in("tenant_id", lojas).select("tenant_id"));
  ok(await banco.from("journey_sites").update({ consent: avisoNoBanco("sem_aviso") }).in("tenant_id", lojas).select("tenant_id"));
});

test.beforeEach(() => test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)"));

test("sem resposta: pixel e GA4 nascem negados, o aviso aparece, e o /r/ sai sem rastreador", async ({ browser }) => {
  const n = await novoNavegador(browser);
  const c = caminhos(COM);
  // O /r/ primeiro: é o primeiro pedido que o servidor faz por esta loja, com o cache vazio.
  await linkSemRastreador(n);
  for (const caminho of [c.bio, c.lp, c.site]) {
    await abrir(n, caminho);
    await expect(banner(n.page), caminho).toBeVisible();
    await expect(n.page.getByRole("button", { name: "Só medir a visita" }), caminho).toBeVisible();
    await conferirNegado(n.page, caminho);
  }
  await linkSemRastreador(n);
  await expect(banner(n.page)).toHaveCount(0);
  expect(n.erros.filter((e) => /Content Security Policy/i.test(e))).toEqual([]);
  await n.contexto.close();
});

test("'Pode' dado na bio vale no /s/, no /p/ e no /r/; 'só medir' revoga na hora", async ({ browser }) => {
  const n = await novoNavegador(browser);
  const c = caminhos(COM);
  await abrir(n, c.bio);
  await n.page.getByRole("button", { name: "Pode", exact: true }).click();
  await expect(banner(n.page)).toHaveCount(0);
  await expect.poll(async () => ultimaPermissao(await filaDoPixel(n.page))).toEqual(["consent", "grant"]);
  await expect.poll(async () => ultimaPermissao(await camadaDoGtag(n.page))?.[2]).toEqual(CONCEDIDO);
  const resposta = (await n.contexto.cookies(GIRUMO)).find((k) => k.name.startsWith("_gjc"));
  expect(resposta?.value).toMatch(/^1\.1\./);

  for (const caminho of [c.site, c.lp, c.bio]) {
    await abrir(n, caminho);
    await expect(preferencias(n.page), caminho).toBeVisible();
    await expect(banner(n.page), caminho).toHaveCount(0);
    await conferirConcedido(n.page, caminho);
  }
  await linkComRastreador(n, COM);

  await abrir(n, c.lp);
  await preferencias(n.page).click();
  await n.page.getByRole("button", { name: "Só medir a visita" }).click();
  // Na mesma página, sem recarregar.
  expect(ultimaPermissao(await filaDoPixel(n.page))).toEqual(["consent", "revoke"]);
  expect(ultimaPermissao(await camadaDoGtag(n.page))?.[2]).toEqual(NEGADO);
  await expect(banner(n.page)).toHaveCount(0);

  await linkSemRastreador(n);
  for (const caminho of [c.site, c.bio]) {
    await abrir(n, caminho);
    await expect(preferencias(n.page), caminho).toBeVisible();
    await conferirNegado(n.page, caminho);
  }
  await n.contexto.close();
});

test("loja sem aviso: nada de a.js nem p.js, nenhuma chamada de permissão, e o /r/ como sempre", async ({ browser }) => {
  const n = await novoNavegador(browser);
  const c = caminhos(SEM);
  for (const caminho of [c.bio, c.lp, c.site]) {
    const configurada = caminho === c.bio ? null : n.page.waitForResponse((r) => r.url().includes("/api/p/j/c/"));
    await abrir(n, caminho);
    await configurada;
    await n.page.waitForLoadState("networkidle");
    expect(n.pedidos.filter((u) => /\/j\/[ap]\.js/.test(u)), caminho).toEqual([]);
    // A bio sem aviso não ganha nem a etiqueta; /p/ e /s/ já a tinham.
    expect(n.pedidos.some((u) => u.includes("/j/t.js")), caminho).toBe(caminho !== c.bio);
    expect((await filaDoPixel(n.page)).filter((k) => k[0] === "consent"), caminho).toEqual([]);
    expect((await camadaDoGtag(n.page)).filter((k) => k[0] === "consent"), caminho).toEqual([]);
    await expect(banner(n.page), caminho).toHaveCount(0);
    await expect(preferencias(n.page), caminho).toHaveCount(0);
  }
  await linkComRastreador(n, SEM);
  await n.contexto.close();
});

for (const largura of [320, 390, 1440]) {
  test(`loja nova nasce com o aviso ligado e não cobre o botão da página, em ${largura} px`, async ({ browser }) => {
    const n = await novoNavegador(browser);
    await n.page.setViewportSize({ width: largura, height: 700 });
    const c = caminhos(NOVA);
    for (const caminho of [c.site, c.lp, c.bio]) {
      await abrir(n, caminho);
      await expect(banner(n.page), caminho).toBeVisible();
      await conferirNegado(n.page, caminho);
      // Sem política cadastrada, o aviso aparece sem o link.
      await expect(banner(n.page).getByRole("link"), caminho).toHaveCount(0);
      const sobra = await n.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sobra, caminho).toBeLessThanOrEqual(0);
    }
    for (const caminho of [c.site, c.lp]) {
      await abrir(n, caminho);
      const botao = n.page.locator("main button[type=submit], form button[type=submit]").first();
      await botao.scrollIntoViewIfNeeded();
      await botao.click({ trial: true });
    }
    await n.contexto.close();
  });
}

test("loja nova: 'só medir' não manda nada aos anúncios, e 'Pode' manda", async ({ browser }) => {
  const c = caminhos(NOVA);
  const recusa = await novoNavegador(browser);
  await abrir(recusa, c.lp);
  await recusa.page.getByRole("button", { name: "Só medir a visita" }).click();
  await conferirNegado(recusa.page, c.lp);
  await linkSemRastreador(recusa, NOVA);
  await recusa.contexto.close();

  const aceita = await novoNavegador(browser);
  await abrir(aceita, c.lp);
  await aceita.page.getByRole("button", { name: "Pode", exact: true }).click();
  await expect.poll(async () => ultimaPermissao(await filaDoPixel(aceita.page))).toEqual(["consent", "grant"]);
  await linkComRastreador(aceita, NOVA);
  await aceita.contexto.close();
});
