import { randomInt } from "node:crypto";

import { expect, test } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  abrir, abrirBanco, ARTIGO_DA_A, cabecalho, chaveDaLoja, GENTE, LINKS_DA_A, SITE_DA_A, SITE_DA_B, SITE_PENDENTE, semearDominios, TEM_BANCO, type Resposta,
} from "./dominio-cenario";

/**
 * O domínio principal da loja, com banco e pelo servidor inteiro: middleware, next.config e rota (Jornada, M14b). A ordem das
 * respostas e os casos de borda estão em `lib/modelos/rota-do-dominio.test.ts`.
 */
test.use({ storageState: { cookies: [], origins: [] } });
test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");

let banco: SupabaseClient;
let a = "";
test.beforeAll(async () => {
  banco = abrirBanco();
  ({ a } = await semearDominios(banco));
});

function umaCsp(r: Resposta): string {
  const csps = cabecalho(r, "content-security-policy");
  expect(csps).toHaveLength(1);
  return csps[0];
}

test("a raiz e o caminho são as páginas da loja, na busca, com uma CSP e HSTS sem os subdomínios", async () => {
  for (const [caminho, texto] of [["/", "Início da loja A"], ["/vip?utm_source=x", "Página VIP da loja A"], ["/e2e-dom-dobrado", "Página dobrada"]]) {
    const r = await abrir(SITE_DA_A, caminho);
    expect(r.status, caminho).toBe(200);
    expect(r.corpo).toContain(texto);
    expect(r.corpo).toContain(`<link rel="canonical" href="https://${SITE_DA_A}${caminho.split("?")[0]}">`);
    expect(r.corpo).not.toContain("noindex");
    expect(cabecalho(r, "x-robots-tag")).toEqual([]);
    const nonce = /'nonce-([^']+)'/.exec(umaCsp(r))?.[1];
    expect(r.corpo).toContain(`<style nonce="${nonce}">`);
    expect(cabecalho(r, "strict-transport-security")).toEqual(["max-age=31536000"]);
  }
  const head = await abrir(SITE_DA_A, "/vip", { metodo: "HEAD" });
  expect([head.status, head.corpo]).toEqual([200, ""]);
  expect((await abrir(SITE_DA_A, "/escondida")).corpo).toContain('content="noindex"');
  expect((await abrir(LINKS_DA_A, "/s/vip")).corpo).toContain('content="noindex"');
});

test("link de campanha com pixel: a mesma tela do /r, com a CSP dela e o nonce nos scripts", async () => {
  for (const caminho of ["/e2e-dom-pixel?fbclid=x", "/r/e2e-dom-pixel"]) {
    const r = await abrir(SITE_DA_A, caminho, { ua: GENTE });
    expect(r.status, caminho).toBe(200);
    expect(r.corpo).toContain("fbevents.js");
    const nonce = /'nonce-([^']+)'/.exec(umaCsp(r))?.[1];
    expect(umaCsp(r)).toContain("https://connect.facebook.net/en_US/fbevents.js");
    expect(r.corpo).toContain(`nonce="${nonce}"`);
  }
  const direto = await abrir(SITE_DA_A, "/e2e-dom-direto", { ua: GENTE });
  expect([direto.status, cabecalho(direto, "location")]).toEqual([302, ["https://chat.whatsapp.com/E2ELojaExemplo0009"]]);
});

test("endereço antigo com 301, inclusive .php e com espaço; arquivo nosso continua arquivo", async () => {
  for (const [de, para] of [["/index.php?a=1", "/?a=1"], ["/produtos/Grupo%20VIP", "/vip"], ["/antiga", "/vip"]]) {
    const r = await abrir(SITE_DA_A, de);
    expect([r.status, cabecalho(r, "location")], de).toEqual([301, [para]]);
    umaCsp(r);
  }
  for (const caminho of ["/nada", "/nada.php", "/nada/mais/fundo", "/painel/x", "/painel/campanhas/x.y", "/admin/tenants/x.y", "/api/links/x.y", "/chat/sobre.html", "/produtos/grupo%20vip"]) {
    const r = await abrir(SITE_DA_A, caminho);
    expect(r.status, caminho).toBe(404);
    expect(r.corpo, caminho).toContain("Loja Exemplo A");
    umaCsp(r);
  }
  for (const arquivo of ["/chat/w.js", "/chat/c.css", "/j/t.js"]) expect((await abrir(SITE_DA_A, arquivo)).status, arquivo).toBe(200);
  for (const caminho of ["/api/links", "/s/vip", "/rastreio"]) expect((await abrir(SITE_DA_A, caminho)).status, caminho).toBe(404);
});

test("o ícone da Girumo não sai no domínio da loja: sem imagem, é o 404 dela", async () => {
  for (const arquivo of ["/favicon.ico", "/apple-touch-icon.png"]) {
    const r = await abrir(SITE_DA_A, arquivo);
    expect(r.status, arquivo).toBe(404);
    expect(r.corpo, arquivo).toContain("Loja Exemplo A");
  }
  for (const host of ["www.girumo.com.br", LINKS_DA_A]) expect(cabecalho(await abrir(host, "/favicon.ico"), "content-type"), host).toEqual(["image/x-icon"]);
});

test("robots e mapa por host: os da loja só no domínio dela; Girumo e links como sempre", async () => {
  expect((await abrir(SITE_DA_A, "/robots.txt")).corpo).toContain(`Sitemap: https://${SITE_DA_A}/sitemap.xml`);
  const mapa = await abrir(SITE_DA_A, "/sitemap.xml");
  expect([...mapa.corpo.matchAll(/<loc>([^<]+)/g)].map((m) => m[1])).toEqual(["/", "/blog", ARTIGO_DA_A, "/e2e-dom-dobrado", "/vip"].map((c) => `https://${SITE_DA_A}${c}`));
  expect(mapa.corpo, "o dia do artigo é o que ele diz de si").toContain(`${ARTIGO_DA_A}</loc><lastmod>2026-03-05T15:00:00.000Z</lastmod>`);
  for (const host of ["www.girumo.com.br", "girumo.com.br", LINKS_DA_A]) {
    expect((await abrir(host, "/robots.txt")).corpo, host).toContain("Sitemap: https://www.girumo.com.br/sitemap.xml");
    expect((await abrir(host, "/sitemap.xml")).corpo, host).toContain("https://www.girumo.com.br/termos");
  }
});

test("o blog diz onde está o feed, e o navegador lê nele cada artigo no ar; sem blog, ou fora do domínio do site, não há feed", async ({ page }) => {
  for (const caminho of ["/blog", ARTIGO_DA_A]) {
    expect((await abrir(SITE_DA_A, caminho)).corpo, caminho).toContain('<link rel="alternate" type="application/atom+xml" href="/blog/feed.xml">');
  }
  const feed = await abrir(SITE_DA_A, "/blog/feed.xml");
  expect([feed.status, cabecalho(feed, "content-type"), cabecalho(feed, "x-robots-tag")]).toEqual([200, ["application/atom+xml; charset=utf-8"], []]);
  const lido = await page.evaluate((xml) => {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const texto = (dentro: ParentNode, tag: string) => dentro.querySelector(tag)?.textContent;
    return {
      erro: doc.querySelector("parsererror")?.textContent, titulo: texto(doc, "feed > title"), resumo: texto(doc, "feed > subtitle"), proprio: doc.querySelector('link[rel="self"]')?.getAttribute("href"),
      hub: doc.querySelector('link[rel="hub"]')?.getAttribute("href"),
      artigos: [...doc.querySelectorAll("entry")].map((e) => [texto(e, "title"), e.querySelector("link")?.getAttribute("href"), texto(e, "published"), texto(e, "summary")]),
    };
  }, feed.corpo);
  expect(lido).toEqual({
    erro: undefined, titulo: "Dicas da Loja Exemplo A", resumo: "Guias da loja A", proprio: `https://${SITE_DA_A}/blog/feed.xml`, hub: "https://pubsubhubbub.appspot.com/",
    artigos: [["Peças & medidas", `https://${SITE_DA_A}${ARTIGO_DA_A}`, "2026-03-05T15:00:00.000Z", "Resumo do artigo"]],
  });
  for (const [host, caminho] of [[SITE_DA_B, "/blog/feed.xml"], [SITE_DA_A, "/vip/feed.xml"], [LINKS_DA_A, "/s/blog/feed.xml"], [LINKS_DA_A, "/blog/feed.xml"], ["www.girumo.com.br", "/s/e2e-dominio-a/blog/feed.xml"]]) {
    expect((await abrir(host, caminho)).status, `${host}${caminho}`).toBe(404);
  }
  expect((await abrir("www.girumo.com.br", "/s/e2e-dominio-a/blog")).corpo).not.toContain("atom+xml");
});

test("a chave dos avisos aos buscadores abre no domínio do site da loja, e só nele", async () => {
  const { arquivo, texto } = chaveDaLoja(a);
  const r = await abrir(SITE_DA_A, arquivo);
  expect([r.status, cabecalho(r, "content-type"), r.corpo]).toEqual([200, ["text/plain; charset=utf-8"], texto]);
  for (const host of [SITE_DA_B, LINKS_DA_A, "www.girumo.com.br"]) expect((await abrir(host, arquivo)).status, host).toBe(404);
});

test("a loja B não aparece no domínio da A; par, host sem dono, pendente e site desligado", async () => {
  for (const caminho of ["/so-da-b", "/e2e-dom-da-b", "/r/e2e-dom-da-b"]) expect((await abrir(SITE_DA_A, caminho)).status, caminho).toBe(404);
  expect((await abrir(SITE_DA_B, "/so-da-b")).status).toBe(200);
  expect((await abrir(SITE_DA_B, "/vip")).status).toBe(404);

  const par = await abrir(`www.${SITE_DA_A}`, "/vip?a=1");
  expect([par.status, cabecalho(par, "location")]).toEqual([308, [`https://${SITE_DA_A}/vip?a=1`]]);

  const seco = async (host: string, caminho: string) => {
    const r = await abrir(host, caminho);
    expect([r.status, r.corpo], `${host}${caminho}`).toEqual([404, "Link não encontrado."]);
  };
  await seco("ninguem.test", "/");
  await banco.from("custom_domains").update({ status: "pending", hostname: SITE_PENDENTE, alias_hostname: `www.${SITE_PENDENTE}` }).eq("tenant_id", a).eq("purpose", "site");
  await seco(SITE_PENDENTE, "/vip");
  await semearDominios(banco);
});

test("o cadastro da página funciona no domínio do site", async () => {
  const whatsapp = `119${String(randomInt(100_000_000)).padStart(8, "0")}`;
  const r = await abrir(SITE_DA_A, "/api/p/site/cadastro", {
    metodo: "POST",
    ua: GENTE,
    cabecalhos: { "content-type": "application/json", origin: `http://${SITE_DA_A}` },
    corpo: JSON.stringify({ whatsapp, page_url: `http://${SITE_DA_A}/vip`, referrer: "", site: "", event_id: `e2e-dominio-${whatsapp}` }),
  });
  await banco.from("site_captures").delete().eq("tenant_id", a).eq("whatsapp", `+55${whatsapp}`);
  expect(r.status, r.corpo).toBe(200);
  expect(JSON.parse(r.corpo).redirect).toMatch(/^\/r\/e2e-dom-vip\?cid=/);
});
