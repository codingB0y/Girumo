import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { gerarChave } from "../src/lib/integracoes/chave-do-site";
import { modeloGrupoVip } from "../src/lib/modelos/grupo-vip";
import {
  abrir, abrirBanco, ARTIGO_DA_A, cabecalho, chaveDaLoja, GENTE, LINKS_DA_A, SITE_DA_A, SITE_PENDENTE, semearDominios, TEM_BANCO, type Resposta,
} from "./dominio-cenario";
import { ESTADO_LOGADO, exigeCredenciais } from "./sessao-helpers";

/**
 * O site da loja na frente das páginas da Girumo (Jornada, F15), com banco e pelo servidor inteiro: este teste faz o papel do
 * site, que busca a página em `www.girumo.com.br/s/_raiz/…` com a chave da loja e a entrega no domínio dela. As recusas e a
 * troca de endereços estão em `lib/modelos/frente.test.ts`.
 */
test.use({ storageState: { cookies: [], origins: [] } });
test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");

const GIRUMO = "www.girumo.com.br";
/** Reservado para documentação (RFC 5737): nunca é de ninguém. */
const IP = "203.0.113.7";
const CHAVE = gerarChave();
/** O código que muda junto com as páginas: é por ele que o site da loja sabe se a cópia que guardou ainda vale. */
const VERSAO = expect.stringMatching(/^[\w-]{16}$/);

let banco: SupabaseClient;
let a = "";
test.beforeAll(async () => {
  banco = abrirBanco();
  ({ a } = await semearDominios(banco));
  const link = await banco.from("tracked_links").select("id").eq("tenant_id", a).eq("slug", "e2e-dom-vip").single();
  const gravada = await banco.from("site_integrations")
    .upsert({ tenant_id: a, key_hash: CHAVE.hash, key_last4: CHAVE.last4, tracked_link_id: link.data?.id }, { onConflict: "tenant_id" });
  if (gravada.error) throw new Error(gravada.error.message);
});
test.afterAll(async () => {
  await banco.from("site_integrations").delete().eq("tenant_id", a);
});

const daFrente = (caminho: string, o: { metodo?: string; cabecalhos?: Record<string, string>; corpo?: string } = {}): Promise<Resposta> =>
  abrir(GIRUMO, caminho, { ...o, ua: GENTE, cabecalhos: { authorization: `Bearer ${CHAVE.chave}`, "x-girumo-ip": IP, ...o.cabecalhos } });
const nonceDe = (r: Resposta): string => {
  const csps = cabecalho(r, "content-security-policy");
  expect(csps, "uma CSP só").toHaveLength(1);
  return /'nonce-([^']+)'/.exec(csps[0])?.[1] ?? "";
};
const semNonce = (r: Resposta): string => r.corpo.replaceAll(nonceDe(r), "NONCE");

test("a página que o site busca é a mesma do domínio da loja, com os arquivos e o link do grupo no endereço certo", async () => {
  for (const caminho of ["", "/vip", "/vip?utm_source=x&fbclid=1"]) {
    const [buscada, noDominio] = [await daFrente(`/s/_raiz${caminho}`), await abrir(SITE_DA_A, caminho || "/", { ua: GENTE })];
    expect([buscada.status, noDominio.status], caminho).toEqual([200, 200]);
    expect(semNonce(buscada), caminho).toBe(
      semNonce(noDominio)
        .replaceAll('url("/fonts/', `url("https://${GIRUMO}/fonts/`)
        .replaceAll('"/r/e2e-dom-vip"', `"https://${LINKS_DA_A}/e2e-dom-vip"`),
    );
    expect(buscada.corpo).toContain(`<link rel="canonical" href="https://${SITE_DA_A}${caminho.split("?")[0] || "/"}">`);
    expect(buscada.corpo).toContain(`url("https://${GIRUMO}/fonts/`);
    expect([cabecalho(buscada, "x-robots-tag"), cabecalho(buscada, "x-girumo-copia"), cabecalho(buscada, "cache-control")]).toEqual([[], ["60"], ["private, no-store"]]);
  }
  expect(nonceDe(await daFrente("/s/_raiz/vip"))).not.toBe(nonceDe(await daFrente("/s/_raiz/vip")));
  expect((await daFrente("/s/_raiz/vip", { metodo: "HEAD" })).corpo).toBe("");
});

test("robots, mapa, feed do blog, chave dos avisos, endereço antigo e 404 são os da loja; e o que a página busca não muda com o cookie de quem visita", async () => {
  expect((await daFrente("/s/_raiz/robots.txt")).corpo).toContain(`Sitemap: https://${SITE_DA_A}/sitemap.xml`);
  expect((await daFrente("/s/_raiz/sitemap.xml")).corpo).toContain(`<loc>https://${SITE_DA_A}/vip</loc>`);
  const feed = await daFrente("/s/_raiz/blog/feed.xml");
  expect([feed.status, cabecalho(feed, "content-type")]).toEqual([200, ["application/atom+xml; charset=utf-8"]]);
  expect(feed.corpo).toContain(`<id>https://${SITE_DA_A}${ARTIGO_DA_A}</id>`);
  expect(feed.corpo).toBe((await abrir(SITE_DA_A, "/blog/feed.xml")).corpo);
  const chave = await daFrente(`/s/_raiz${chaveDaLoja(a).arquivo}`);
  expect([chave.status, chave.corpo]).toEqual([200, chaveDaLoja(a).texto]);
  const antigo = await daFrente("/s/_raiz/index.php?a=1");
  expect([antigo.status, cabecalho(antigo, "location")]).toEqual([301, ["/?a=1"]]);
  const nada = await daFrente("/s/_raiz/nada/mais.html");
  expect([nada.status, cabecalho(nada, "x-girumo-copia")]).toEqual([404, []]);
  expect(nada.corpo).toContain("Loja Exemplo A");
  const comCookie = await daFrente("/s/_raiz/vip", { cabecalhos: { cookie: "_gj=1; _fbp=fb.1.1.1; _gjc=2.1.x" } });
  expect(semNonce(comCookie)).toBe(semNonce(await daFrente("/s/_raiz/vip")));
});

test("sem a chave, com chave trocada ou com o domínio não verificado, nenhuma página sai", async () => {
  const recusa = async (caminho: string, cabecalhos: Record<string, string>) => {
    const r = await abrir(GIRUMO, caminho, { cabecalhos });
    return [r.status, r.corpo];
  };
  expect(await recusa("/s/_raiz/vip", {})).toEqual([404, "Página não encontrada."]);
  expect(await recusa("/s/_raiz/vip", { authorization: `Bearer ${CHAVE.chave}` })).toEqual([404, "Página não encontrada."]);
  expect(await recusa("/s/_raiz/vip", { "x-girumo-ip": IP })).toEqual([401, '{"error":"chave"}']);
  expect(await recusa("/s/_raiz/vip", { authorization: `Bearer ${gerarChave().chave}`, "x-girumo-ip": IP })).toEqual([401, '{"error":"chave"}']);
  expect(await recusa("/s/_raiz/vip", { authorization: `Bearer ${CHAVE.chave}`, "x-girumo-ip": "x" })).toEqual([400, '{"error":"ip"}']);

  await banco.from("custom_domains").update({ status: "pending", hostname: SITE_PENDENTE, alias_hostname: `www.${SITE_PENDENTE}` }).eq("tenant_id", a).eq("purpose", "site");
  const pendente = await daFrente("/s/_raiz/vip");
  await semearDominios(banco);
  expect([pendente.status, pendente.corpo]).toEqual([409, '{"error":"dominio"}']);
});

test("a lista do que o site busca é o que a loja escolheu e está no ar, e cada endereço dela abre", async () => {
  const lista = async (chave = CHAVE.chave) => {
    const r = await abrir(GIRUMO, "/api/p/site/frente", { cabecalhos: { authorization: `Bearer ${chave}` } });
    return [r.status, cabecalho(r, "cache-control"), JSON.parse(r.corpo)];
  };
  const escolher = async (front_paths: string[] | null) => {
    const r = await banco.from("custom_domains").update({ front_paths }).eq("tenant_id", a).eq("purpose", "site");
    if (r.error) throw new Error(r.error.message);
  };
  const com = (paginas: string[], outras: string[]) => [200, ["no-store"], { paginas, outras, versao: VERSAO }];
  try {
    await escolher(null);
    // Sem endereço escolhido não há página para guardar, nem versão.
    expect(await lista()).toEqual([200, ["no-store"], { paginas: [], outras: [] }]);
    // `/antiga` leva a `/vip`, e `/so-da-b` é de outra loja.
    await escolher(["/vip", "/antiga", "/so-da-b", "/e2e-dom-dobrado/*"]);
    expect(await lista()).toEqual(com(["/antiga", "/vip"], ["/e2e-dom-dobrado/"]));
    await escolher(["/*"]);
    const [, , tudo] = await lista();
    // `/e2e-dom-direto` também é link de campanha, que vence o endereço antigo.
    const levam: Record<string, unknown[]> = {
      "/antiga": [301, ["/vip"]], "/index.php": [301, ["/"]], "/produtos/Grupo%20VIP": [301, ["/vip"]],
      "/e2e-dom-direto": [302, [expect.stringMatching(/^https:\/\/chat\.whatsapp\.com\//)]],
    };
    expect(tudo).toEqual({ paginas: ["/", "/blog", ARTIGO_DA_A, "/e2e-dom-dobrado", "/escondida", "/vip", ...Object.keys(levam)].sort(), outras: ["/"], versao: VERSAO });
    for (const caminho of tudo.paginas) {
      const r = await daFrente(`/s/_raiz${caminho === "/" ? "" : caminho}`);
      expect([r.status, cabecalho(r, "location")], caminho).toEqual(levam[caminho] ?? [200, []]);
    }
    expect(await lista(gerarChave().chave)).toEqual([401, ["no-store"], { error: "chave" }]);
  } finally {
    await escolher(null);
  }
});

test("o cadastro e a sacola chegam pelo site da loja como se tivessem chegado no domínio dela", async () => {
  const whatsapp = `119${String(randomInt(100_000_000)).padStart(8, "0")}`;
  const origem = { "content-type": "application/json", origin: `https://${SITE_DA_A}`, referer: `https://${SITE_DA_A}/vip` };
  const enviar = (cabecalhos: Record<string, string>) =>
    daFrente("/api/p/site/cadastro", {
      metodo: "POST", cabecalhos,
      corpo: JSON.stringify({ whatsapp, page_url: `https://${SITE_DA_A}/vip?utm_source=x`, referrer: "", site: "", event_id: `e2e-frente-${whatsapp}` }),
    });
  const r = await enviar(origem);
  const gravado = await banco.from("site_captures").select("page_url").eq("tenant_id", a).eq("whatsapp", `+55${whatsapp}`);
  const deOutroSite = await enviar({ ...origem, origin: "https://outro.test" });
  await banco.from("site_captures").delete().eq("tenant_id", a).eq("whatsapp", `+55${whatsapp}`);
  expect(r.status, r.corpo).toBe(200);
  expect(JSON.parse(r.corpo).redirect).toMatch(new RegExp(`^https://${LINKS_DA_A.replaceAll(".", "\\.")}/e2e-dom-vip\\?cid=`));
  expect(gravado.data).toEqual([{ page_url: `https://${SITE_DA_A}/vip?utm_source=x` }]);
  expect(deOutroSite.status, "a origem é conferida contra o domínio da loja").toBe(403);

  // A loja do cenário não vende: a recusa é a da própria rota, e não a da frente.
  const [pelaFrente, noDominio] = await Promise.all([GIRUMO, SITE_DA_A].map((host) =>
    abrir(host, "/api/p/site/sacola", {
      metodo: "POST", ua: GENTE, corpo: JSON.stringify({ pagina: "/vip", itens: [{ sku: "101", quantidade: 1 }] }),
      cabecalhos: { ...origem, ...(host === GIRUMO ? { authorization: `Bearer ${CHAVE.chave}`, "x-girumo-ip": IP } : {}) },
    }),
  ));
  expect([pelaFrente.status, pelaFrente.corpo]).toEqual([noDominio.status, noDominio.corpo]);
});

test("no navegador, a página entregue pelo site da loja pinta com a letra e as fotos da Girumo, sem nada barrado", async ({ page }) => {
  const barrados: string[] = [];
  const buscados: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") barrados.push(m.text());
  });
  // O navegador só fala com este teste: o domínio da loja é o papel do site dela, e o da Girumo vem do servidor daqui.
  await page.route("**/*", async (rota) => {
    const url = new URL(rota.request().url());
    if (url.hostname === SITE_DA_A) {
      const r = await daFrente(`/s/_raiz${url.pathname}${url.search}`);
      return rota.fulfill({ status: r.status, headers: Object.fromEntries(r.headers.filter(([n]) => ["content-type", "content-security-policy"].includes(n))), body: r.corpo });
    }
    if (url.hostname !== GIRUMO) return rota.abort();
    buscados.push(url.pathname);
    if (!url.pathname.startsWith("/fonts/")) return rota.fulfill({ status: 200, contentType: "application/javascript", body: "" });
    const letra = await abrir(GIRUMO, url.pathname);
    expect([cabecalho(letra, "access-control-allow-origin"), cabecalho(letra, "cache-control")]).toEqual([["*"], ["public, max-age=2592000"]]);
    return rota.fulfill({ status: 200, contentType: "font/woff2", headers: { "access-control-allow-origin": "*" }, body: readFileSync(path.join(process.cwd(), "public", url.pathname)) });
  });
  await page.goto(`https://${SITE_DA_A}/vip`);
  await expect(page.getByText("Página VIP da loja A").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => [...document.fonts].map((f) => f.status))).toContain("loaded");
  expect(buscados.some((c) => c.startsWith("/fonts/"))).toBe(true);
  expect(barrados).toEqual([]);
});

// Mudar o endereço é pelo painel, então esta parte usa a loja do usuário de teste.
test("a página publicada muda de endereço e o site continua buscando o antigo e o novo", async ({ playwright }, info) => {
  exigeCredenciais();
  const sorte = randomInt(1_000_000);
  const [de, para] = [`/e2e-frente-de-${sorte}`, `/e2e-frente-para-${sorte}`];
  const slug = `e2e-frente-${sorte}`;
  const chave = gerarChave();
  const ok = <T>(r: { data: T; error: { message: string } | null }): NonNullable<T> => {
    if (r.error) throw new Error(r.error.message);
    return r.data as NonNullable<T>;
  };
  const api = await playwright.request.newContext({ baseURL: info.project.use.baseURL, storageState: ESTADO_LOGADO });
  const { tenantId: loja } = (await (await api.get("/api/auth/me")).json()) as { tenantId: string };
  const uma = async (tabela: string) => ok(await banco.from(tabela).select("*").eq("tenant_id", loja)) as Record<string, unknown>[];
  const [antes, dominiosAntes, chaveAntes, enderecoAntes] = await Promise.all(["tenant_settings", "custom_domains", "site_integrations", "site_settings"].map(uma));
  let pagina = "";
  try {
    ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
    ok(await banco.from("site_settings").upsert({ tenant_id: loja, slug }, { onConflict: "tenant_id", ignoreDuplicates: true }).select("tenant_id"));
    ok(await banco.from("custom_domains").upsert(
      { tenant_id: loja, purpose: "site", hostname: "e2e-frente-endereco.test", alias_hostname: "www.e2e-frente-endereco.test", status: "active", verification_token: "e2e-frente", front_paths: [de] },
      { onConflict: "tenant_id,purpose" },
    ).select("id"));
    const link = ok(await banco.from("tracked_links").insert({ tenant_id: loja, slug, target_url: "https://chat.whatsapp.com/E2ELojaExemplo0010" }).select("id").single()) as { id: string };
    ok(await banco.from("site_integrations").upsert({ tenant_id: loja, key_hash: chave.hash, key_last4: chave.last4, tracked_link_id: link.id }, { onConflict: "tenant_id" }).select("tenant_id"));
    const criada = ok(await banco.from("site_pages")
      .insert({ tenant_id: loja, path: de, name: "Grupo VIP", model: "grupo-vip", model_version: 1, draft: modeloGrupoVip.exemplo })
      .select("id, rev").single()) as { id: string; rev: number };
    pagina = criada.id;
    ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: pagina, p_rev: criada.rev, p_por: null }));
    // A semente vai direto no banco: religar pelo painel avisa o cache do mapa, que outro spec da mesma loja pode ter enchido.
    const semeada = ok(await banco.from("site_pages").select("rev").eq("id", pagina).single()) as { rev: number };
    const religada = await api.post(`/api/site/paginas/${pagina}/situacao`, { data: { rev: semeada.rev, situacao: "no_ar" } });
    expect(religada.status(), await religada.text()).toBe(200);

    const lista = async () => JSON.parse((await abrir(GIRUMO, "/api/p/site/frente", { cabecalhos: { authorization: `Bearer ${chave.chave}` } })).corpo);
    const antesDaMudanca = await lista();
    expect(antesDaMudanca).toEqual({ paginas: [de], outras: [], versao: VERSAO });
    expect(await lista(), "nada mudou, a versão também não").toEqual(antesDaMudanca);

    const { rev } = ok(await banco.from("site_pages").select("rev").eq("id", pagina).single()) as { rev: number };
    const r = await api.put(`/api/site/paginas/${pagina}/endereco`, { data: { rev, caminho: para } });
    expect(r.status(), await r.text()).toBe(200);
    expect(await r.json()).toMatchObject({ caminho: para, url: `https://e2e-frente-endereco.test${para}`, dominioDoSite: "e2e-frente-endereco.test" });
    // A gravação compara a lista lida com a do banco: aqui, contra o PostgREST de verdade.
    expect(ok(await banco.from("custom_domains").select("front_paths").eq("tenant_id", loja).eq("purpose", "site").single())).toEqual({ front_paths: [de, para] });
    const depois = await lista();
    expect(depois).toEqual({ paginas: [de, para].sort(), outras: [], versao: VERSAO });
    expect(depois.versao, "a página mudou, a versão também").not.toBe(antesDaMudanca.versao);
  } finally {
    await api.dispose();
    if (pagina) await banco.from("site_pages").delete().eq("tenant_id", loja).eq("id", pagina);
    await banco.from("site_redirects").delete().eq("tenant_id", loja).eq("from_path", de);
    await banco.from("journey_pages").delete().eq("tenant_id", loja).like("path", "%e2e-frente-%");
    await banco.from("site_integrations").delete().eq("tenant_id", loja);
    await banco.from("tracked_links").delete().eq("tenant_id", loja).eq("slug", slug);
    await banco.from("custom_domains").delete().eq("tenant_id", loja).eq("purpose", "site");
    // Devolve o que a loja do usuário de teste já tinha.
    if (chaveAntes.length) await banco.from("site_integrations").insert(chaveAntes);
    const doSite = dominiosAntes.filter((d) => d.purpose === "site");
    if (doSite.length) await banco.from("custom_domains").insert(doSite);
    if (!enderecoAntes.length) await banco.from("site_settings").delete().eq("tenant_id", loja);
    if (!antes[0]?.site_enabled) await banco.from("tenant_settings").update({ site_enabled: false }).eq("tenant_id", loja);
  }
});
