import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BIO_DOMINIO,
  FIRST_MATCHER_SKIPPED,
  FIRST_PARTY_HOST_PATTERN,
  campaignLinkPath,
  customHostRoute,
  ehDaRaiz,
  hostnameFromHostHeader,
  isFirstPartyHost,
  LINK_NAO_ENCONTRADO,
  podeSerDoSite,
  slugDaRaiz,
  vaiParaARaiz,
  RASTREIO_DOMINIO,
  SITE_DOMINIO,
  skipsFirstPartyMiddleware,
} from "./host";
import { normalizeSiteHostname } from "./hostname";

const MIDDLEWARE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "middleware.ts");

test("hosts do Girumo, previews e dev local são first-party", () => {
  for (const host of [
    "girumo.com.br",
    "app.girumo.com.br",
    "www.girumo.com.br",
    "app.hubflow.com.br",
    "girumo-git-main-time.vercel.app",
    "localhost",
    "127.0.0.1",
    "192.168.0.10",
    "APP.GIRUMO.COM.BR",
  ]) {
    assert.equal(isFirstPartyHost(host), true, host);
  }
});

test("domínio de lojista e imitações não são first-party", () => {
  for (const host of [
    "links.sualoja.com.br",
    "evilgirumo.com.br",
    "girumo.com.br.evil.com",
    "app.girumo.com.br.sualoja.com",
    "vercel.app.evil.com",
    "",
  ]) {
    assert.equal(isFirstPartyHost(host), false, host);
  }
});

test("Host com porta e caixa vira o hostname que o Next compara", () => {
  assert.equal(hostnameFromHostHeader("Links.SuaLoja.com.br:443"), "links.sualoja.com.br");
  assert.equal(hostnameFromHostHeader("localhost:3000"), "localhost");
  assert.equal(hostnameFromHostHeader(null), "");
});

test("domínio de lojista serve só links, páginas e as APIs públicas delas", () => {
  assert.equal(customHostRoute("/r/vip"), "surface");
  assert.equal(customHostRoute("/c/comunidade"), "surface");
  assert.equal(customHostRoute("/p/minha-loja"), "surface");
  assert.equal(customHostRoute("/api/p/lead"), "public-api");
  assert.equal(customHostRoute("/api/p/media/123"), "public-api");
  for (const path of ["/painel/campanhas", "/api/dominio", "/api/auth/login", "/r", "/c", "/p", "/api", "/rr/x", "/favicon.ico", "/robots.txt", "/Varejo", "/a--b", "/-x", "/bio/loja-x", "/bio/_dominio"]) {
    assert.equal(customHostRoute(path), "not-found", path);
  }
});

test("no domínio do lojista, a raiz é o link da bio da loja", () => {
  assert.equal(customHostRoute("/"), "bio-root");
  // `/bio/_dominio` é caminho interno do rewrite: digitado lá, não existe.
  assert.equal(customHostRoute(`/bio/${BIO_DOMINIO}`), "not-found");
  // A raiz sem página responde o mesmo texto do 404 do middleware (spec §6).
  assert.equal(LINK_NAO_ENCONTRADO, "Link não encontrado.");
});

test("no domínio do lojista, /rastreio é a página de rastreio da loja dona do host", () => {
  const t = "0123456789abcdef0123456789abcdef";
  for (const p of ["/rastreio", `/rastreio/${t}`, `/rastreio/${t}/parar`]) assert.equal(customHostRoute(p), "rastreio", p);
  for (const p of [`/rastreio/${t}/outra`, "/rastreio/a/b/parar"]) assert.equal(customHostRoute(p), "not-found", p);
  assert.equal(customHostRoute("/rastreios"), "root-link"); // slug de campanha, como antes
  assert.equal(RASTREIO_DOMINIO, "_dominio");
});

test("no domínio do lojista, /s/<caminho> é página da loja dona do host; /s sozinho segue link de campanha", () => {
  for (const p of ["/s/vip", "/s/grupo/vip", "/s/Antigo.html", "/s/loja-b/vip"]) assert.equal(customHostRoute(p), "site", p);
  // `/api/links` aceita slug de uma letra: a campanha "s" já abre em /s, e nada do que funciona pode mudar.
  assert.equal(customHostRoute("/s"), "root-link");
  assert.equal(customHostRoute("/s/"), "not-found");
  for (const p of ["/sacola", "/site", "/s-vip"]) assert.equal(customHostRoute(p), "root-link", p);
  assert.equal(SITE_DOMINIO, "_dominio");
});

test("no domínio do lojista, /<slug> é o link da campanha (vira /r/<slug>)", () => {
  for (const path of ["/gruposvarejo", "/moda-sul-varejo", "/vip2"]) {
    assert.equal(customHostRoute(path), "root-link", path);
  }
  // Painel e login não existem lá: um segmento solto é só um slug — que, sem
  // link com esse nome, cai no "Link não encontrado" do /r/.
  assert.equal(customHostRoute("/login"), "root-link");
});

test("link da campanha: raiz no domínio do lojista, /r/ no host do Girumo", () => {
  assert.equal(campaignLinkPath("https://links.modakidsdosul.com.br", "gruposvarejo"), "/gruposvarejo");
  assert.equal(campaignLinkPath("https://app.girumo.com.br", "gruposvarejo"), "/r/gruposvarejo");
  assert.equal(campaignLinkPath("http://localhost:3000", "gruposvarejo"), "/r/gruposvarejo");
  assert.equal(campaignLinkPath("", "gruposvarejo"), "/r/gruposvarejo");
});

test("o matcher do middleware usa o mesmo padrão de host, no `missing`", () => {
  const fonte = readFileSync(MIDDLEWARE, "utf8");
  assert.ok(
    fonte.includes(`value: ${JSON.stringify(FIRST_PARTY_HOST_PATTERN)}`),
    "o literal do matcher saiu de sincronia com FIRST_PARTY_HOST_PATTERN",
  );
  assert.match(fonte, /missing:\s*\[\s*\{\s*type:\s*"host"/);
});

test("em host do Girumo, os caminhos que a primeira entrada do matcher exclui passam direto", () => {
  for (const path of ["/login", "/signup", "/forgot-password", "/reset-password/x", "/confirm-email", "/accept-invite", "/auth/callback", "/api/p/lead", "/lp", "/lp3"]) {
    assert.equal(skipsFirstPartyMiddleware(path), true, path);
  }
  for (const path of ["/", "/painel", "/p/x", "/r/x", "/c/x", "/api/dominio", "/termos"]) {
    assert.equal(skipsFirstPartyMiddleware(path), false, path);
  }
});

test("a primeira entrada do matcher usa a mesma lista de exclusões", () => {
  const fonte = readFileSync(MIDDLEWARE, "utf8");
  assert.ok(
    fonte.includes(`(?!${FIRST_MATCHER_SKIPPED}|`),
    "a lista de exclusões da primeira entrada do matcher saiu de sincronia com FIRST_MATCHER_SKIPPED",
  );
});

test("no domínio do lojista não existe chat do site: /chat/<id> é 404 e /chat é slug de campanha", () => {
  for (const p of ["/chat/gw_0123456789abcdef", "/chat/gw_0123456789abcdef/x", "/api/chat/sessao", "/api/chat/passo"]) {
    assert.equal(customHostRoute(p), "not-found", p);
  }
  // Um segmento solto continua sendo link de campanha, como qualquer outro slug.
  assert.equal(customHostRoute("/chat"), "root-link");
});

test("só host com formato de site vai para a rota que decide; o de links de verdade nunca", () => {
  for (const h of ["loja-exemplo.com.br", "www.loja-exemplo.com.br", "loja.com", "www.loja.com", "loja.ind.br", "loja.shop"]) {
    const site = normalizeSiteHostname(h);
    assert.ok(site.ok, h);
    // O que o cadastro aceita, e o par dele, tem que caber no formato: senão o site da loja nunca abriria.
    for (const host of [site.hostname, site.aliasHostname]) assert.equal(podeSerDoSite(host), true, host);
  }
  for (const h of ["links.loja-exemplo.com.br", "links.loja.com", "vip.loja.shop", "a.b.loja.com.br", "girumo.com.br", "www.girumo.com.br", "hubflow.com.br", "x.vercel.app", "localhost", "127.0.0.1", ""]) {
    assert.equal(podeSerDoSite(h), false, h);
    for (const p of ["/", "/vip", "/a/b", "/Maiuscula"]) assert.equal(vaiParaARaiz(h, p), false, `${h}${p}`);
  }
});

test("no formato de site, a rota decide a raiz, o slug e o que o domínio de links não tem", () => {
  const site = "loja-exemplo.com.br";
  for (const p of ["/", "/vip", "/a/b", "/Maiuscula", "/painel/x", "/bio/x", "/produto/kit-1"]) assert.equal(vaiParaARaiz(site, p), true, p);
  // Superfície, API pública e páginas de sempre seguem a CSP do middleware; API logada não existe em domínio de lojista.
  for (const p of ["/r/vip", "/c/vip", "/p/x", "/api/p/site/cadastro", "/api", "/api/links", "/rastreio", "/s/vip"]) assert.equal(vaiParaARaiz(site, p), false, p);
  assert.equal(slugDaRaiz("/vip"), "vip");
  for (const p of ["/", "/a/b", "/r", "/Vip", "/robots.txt"]) assert.equal(slugDaRaiz(p), null, p);
});

test("`/s/_raiz` e o que vem depois dele; endereço de loja parecido não entra", () => {
  for (const p of ["/s/_raiz", "/s/_raiz/", "/s/_raiz/vip", "/s/_raiz/a/b.html"]) assert.equal(ehDaRaiz(p), true, p);
  for (const p of ["/", "/s", "/s/", "/s/_raizes", "/s/_dominio/_raiz", "/s/loja/_raiz", "/_raiz", "/S/_raiz"]) assert.equal(ehDaRaiz(p), false, p);
});
