import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { PUBLIC_SITE_HOST } from "@/lib/domain-redirects";
import { buildCsp, cspDoChat, generateNonce, nonceAttribute, surfaceForPath } from "./csp";

/**
 * Cópia do regex que o Next usa pra extrair o nonce do header da request
 * (next/dist/server/app-render/get-script-nonce-from-header.js, 15.5.19).
 * Se o nosso nonce sair fora dele, o Next ignora em silêncio, os scripts saem
 * sem nonce e a página inteira quebra. Este teste é o alarme.
 */
const NEXT_NONCE_SOURCE_REGEX = /^'nonce-([A-Za-z0-9+/_-]+={0,2})'$/;

function nonceSeenByNext(csp: string): string | undefined {
  const directive =
    csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src")) ??
    csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("default-src"));
  if (!directive) return undefined;
  for (const source of directive.split(/\s+/).slice(1)) {
    const match = source.trim().match(NEXT_NONCE_SOURCE_REGEX);
    if (match) return match[1];
  }
}

test("nonce surfaces are the routes that render per request", () => {
  assert.equal(surfaceForPath("/p/loja-teste"), "public-lp");
  assert.equal(surfaceForPath("/r/abc123"), "click-redirect");
  assert.equal(surfaceForPath("/c/abc123"), "click-redirect");
});

test("pre-rendered routes get no nonce", () => {
  // Estas viram .html no build — nonce por-request nunca bateria (ver csp.ts).
  for (const path of ["/", "/login", "/lp", "/home-v2", "/painel/campanhas", "/admin"]) {
    assert.equal(surfaceForPath(path), null, `${path} não pode receber nonce`);
  }
});

test("paths that merely start with the same letters are not matched", () => {
  assert.equal(surfaceForPath("/painel"), null);
  assert.equal(surfaceForPath("/posts/og"), null);
  assert.equal(surfaceForPath("/reset-password"), null);
  assert.equal(surfaceForPath("/confirm-email"), null);
  assert.equal(surfaceForPath("/accept-invite"), null);
  assert.equal(surfaceForPath("/api/p/lead"), null);
});

test("nonce is unique per call and readable by Next", () => {
  const first = generateNonce();
  const second = generateNonce();
  assert.notEqual(first, second);
  assert.equal(nonceSeenByNext(buildCsp("public-lp", first, false)), first);
  assert.equal(nonceSeenByNext(buildCsp("click-redirect", first, false)), first);
});

test("production script-src drops unsafe-inline and unsafe-eval", () => {
  for (const surface of ["public-lp", "click-redirect", "bio", "rastreio"] as const) {
    const scriptSrc = buildCsp(surface, generateNonce(), false)
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith("script-src"))!;
    assert.ok(!scriptSrc.includes("'unsafe-inline'"), `${surface} ainda tem unsafe-inline`);
    assert.ok(!scriptSrc.includes("'unsafe-eval'"), `${surface} ainda tem unsafe-eval`);
  }
});

test("unsafe-eval comes back only in dev, where Turbopack needs it", () => {
  for (const surface of ["public-lp", "click-redirect", "bio", "rastreio"] as const) {
    const dev = buildCsp(surface, generateNonce(), true);
    assert.ok(dev.includes("'unsafe-eval'"), `${surface} sem unsafe-eval em dev`);
    assert.ok(!dev.includes("'unsafe-inline' 'nonce-"), `${surface} com unsafe-inline junto do nonce`);
  }
});

test("public LP keeps the vendors the tracking session injects", () => {
  const csp = buildCsp("public-lp", generateNonce(), false);
  assert.ok(csp.includes("https://connect.facebook.net/en_US/fbevents.js"));
  assert.ok(csp.includes("https://www.googletagmanager.com/gtag/"));
  // A foto do lojista vem de URL https arbitrária.
  assert.ok(csp.includes("img-src 'self' data: https:"));
  // O destino nunca é embutido: frame só dos provedores de vídeo do depoimento.
  assert.ok(csp.includes("frame-src https://www.youtube-nocookie.com https://player.vimeo.com"));
});

test("script-src não libera host inteiro da Meta nem do Google (gtm.js de terceiro entraria sem nonce)", () => {
  for (const surface of ["public-lp", "click-redirect", "bio"] as const) {
    const sources = (buildCsp(surface, generateNonce(), false)
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith("script-src")) ?? "")
      .split(" ");
    const dosRastreadores = sources.filter(
      (s) => s.startsWith("https://connect.facebook.net") || s.startsWith("https://www.googletagmanager.com"),
    );
    assert.equal(dosRastreadores.length, 3, `${surface}: ${dosRastreadores.join(" ")}`);
    for (const source of dosRastreadores) {
      assert.ok(new URL(source).pathname.length > 1, `${surface} libera o host solto ${source}`);
    }
  }
});

test("'strict-dynamic' fecha /bio, /r/, /c/ e /p/: o gtag/js?id=GTM- serve o contêiner inteiro e passaria pelo caminho", () => {
  const scriptSrc = (surface: "public-lp" | "click-redirect" | "bio", isDev = false) =>
    buildCsp(surface, "AAAAAAAAAAAAAAAAAAAAAA==", isDev)
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith("script-src"))!;
  for (const surface of ["bio", "click-redirect", "public-lp"] as const) {
    for (const isDev of [false, true]) {
      assert.ok(
        scriptSrc(surface, isDev).startsWith("script-src 'self' 'nonce-AAAAAAAAAAAAAAAAAAAAAA==' 'strict-dynamic' "),
        `${surface} (dev=${isDev}) sem 'strict-dynamic' logo depois do nonce`,
      );
    }
  }
});

test("nonce attribute renders only for a well-formed nonce", () => {
  const nonce = generateNonce();
  assert.equal(nonceAttribute(nonce), ` nonce="${nonce}"`);
  assert.equal(nonceAttribute(null), "");
  assert.equal(nonceAttribute(""), "");
});

test("nonce attribute refuses anything that could break out of the attribute", () => {
  // O valor só deveria vir do middleware, mas quem monta HTML concatenando não
  // pode depender disso: nada com aspas, espaço ou tag pode virar atributo.
  for (const forged of [
    'abc" onload="alert(1)',
    "abc><script>alert(1)</script>",
    "abc def",
    "abc'",
    "curto",
    "tem_underscore_invalido_pra_base64",
  ]) {
    assert.equal(nonceAttribute(forged), "", `deixou passar: ${forged}`);
  }
});

test("click interstitial stays closed to everything but the ad tags", () => {
  const csp = buildCsp("click-redirect", generateNonce(), false);
  assert.ok(csp.includes("frame-src 'none'"));
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("connect-src https://www.facebook.com"));
  assert.ok(csp.includes("base-uri 'self'"));
  assert.ok(csp.includes("form-action 'self'"));
  // A allowlist de script é FECHADA: só os arquivos de tag que carregamos entram.
  // Source novo aqui tem de ser uma decisão consciente, não um efeito colateral.
  const hostsDeScript = (csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src")) ?? "")
    .split(" ")
    .filter((t) => t.startsWith("https://"));
  assert.deepEqual(hostsDeScript.sort(), [
    "https://connect.facebook.net/en_US/fbevents.js",
    "https://connect.facebook.net/signals/",
    "https://www.googletagmanager.com/gtag/",
  ]);
});

test("click-redirect libera o gtag: script, img e connect do Google", () => {
  const csp = buildCsp("click-redirect", generateNonce(), false);
  const dir = (nome: string) => csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(nome)) ?? "";
  assert.match(dir("script-src"), /https:\/\/www\.googletagmanager\.com\/gtag\//);
  assert.match(dir("connect-src"), /https:\/\/\*\.google-analytics\.com/);
  assert.match(dir("connect-src"), /https:\/\/\*\.analytics\.google\.com/);
  // A conversão do Google Ads chega como PIXEL (img), não como fetch.
  assert.match(dir("img-src"), /https:\/\/www\.google\.com/);
  assert.match(dir("img-src"), /https:\/\/googleads\.g\.doubleclick\.net/);
});

test("click-redirect continua sem 'unsafe-inline' e sem 'unsafe-eval' em produção", () => {
  const scriptSrc = buildCsp("click-redirect", generateNonce(), false)
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith("script-src"))!;
  assert.equal(scriptSrc.includes("'unsafe-inline'"), false);
  assert.equal(scriptSrc.includes("'unsafe-eval'"), false);
});

test("o link da bio é superfície com nonce própria; prefixo parecido não entra", () => {
  assert.equal(surfaceForPath("/bio/loja-teste"), "bio");
  assert.equal(surfaceForPath("/bio"), "bio");
  for (const path of ["/biografia", "/bio-loja", "/api/p/bio/toque"]) {
    assert.equal(surfaceForPath(path), null, path);
  }
});

test("CSP do link da bio: o nonce só os hosts da Meta e do GA, fixos, e os dois players de vídeo (spec link-da-bio §6, PR 7)", () => {
  const nonce = generateNonce();
  const csp = buildCsp("bio", nonce, false);
  assert.deepEqual(csp.split("; "), [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://connect.facebook.net/en_US/fbevents.js https://connect.facebook.net/signals/ https://www.googletagmanager.com/gtag/`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data: https://www.facebook.com https://*.google-analytics.com https://*.googletagmanager.com",
    "font-src 'self'",
    "media-src https:",
    "frame-src https://www.youtube-nocookie.com https://player.vimeo.com",
    "connect-src 'self' https://www.facebook.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ]);
  assert.equal(nonceSeenByNext(csp), nonce);
});

const NEXT_CONFIG = readFileSync(new URL("../../../next.config.ts", import.meta.url), "utf8");
const MIDDLEWARE = readFileSync(new URL("../../middleware.ts", import.meta.url), "utf8");

/**
 * A regra que entrega a CSP ESTÁTICA a tudo que não tem nonce, lida do next.config
 * (que importa @sentry/nextjs e não roda sob tsx) e casada com o matcher do próprio Next.
 */
function regraGlobal(): (caminho: string) => boolean {
  const fonte = NEXT_CONFIG.match(/source:\s*"([^"]+)",\s*headers:\s*securityHeaders/)?.[1];
  assert.ok(fonte, "regra global de headers não encontrada no next.config.ts");
  const casa = getPathMatch(fonte, { strict: true, removeUnnamedParams: true });
  return (caminho) => casa(caminho) !== false;
}

test("a CSP estática do next.config não casa o link da bio (na Vercel sairiam duas CSP)", () => {
  const casa = regraGlobal();
  for (const caminho of ["/bio", "/bio/loja-teste", "/p/x", "/r/x", "/c/x"]) {
    assert.equal(casa(caminho), false, `${caminho} sairia com duas CSP`);
  }
  for (const caminho of ["/painel", "/termos", "/biografia", "/login"]) {
    assert.equal(casa(caminho), true, `${caminho} ficou sem a CSP estática`);
  }
  assert.match(NEXT_CONFIG, /source:\s*"\/bio\/:path\*",\s*headers:\s*headersWithoutCsp/);
});

test("a raiz se divide pelo host: CSP estática no Girumo, a do middleware no domínio do lojista", () => {
  assert.equal(regraGlobal()("/"), false, "a raiz casou a regra global: no domínio do lojista sairiam duas CSP");
  assert.match(NEXT_CONFIG, /source:\s*"\/",\s*has:\s*\[\{\s*type:\s*"host",\s*value:\s*FIRST_PARTY_HOST_PATTERN\s*\}\],\s*headers:\s*securityHeaders/);
  assert.match(NEXT_CONFIG, /source:\s*"\/",\s*missing:\s*\[\{\s*type:\s*"host",\s*value:\s*FIRST_PARTY_HOST_PATTERN\s*\}\],\s*headers:\s*headersWithoutCsp/);
});

test("o middleware roda em toda /bio/* (entrada própria no matcher, como /p/ /r/ /c/)", () => {
  assert.match(MIDDLEWARE, /"\/bio\/:path\*"/);
});

test("as fontes têm cache de 30 dias, sem immutable (o nome não tem versão), e abrem de outra origem", () => {
  const bloco = /source:\s*"\/fonts\/:path\+",\s*headers:\s*\[([\s\S]*?)\],\s*\}/.exec(NEXT_CONFIG)?.[1] ?? "";
  assert.match(bloco, /key:\s*"Cache-Control",\s*value:\s*"public, max-age=2592000"\s*\}/);
  // A prévia (iframe srcdoc sandbox="") tem origem opaca, e a página pode ser entregue pelo site da loja (Jornada, F15).
  assert.match(bloco, /key:\s*"Access-Control-Allow-Origin",\s*value:\s*"\*"\s*\}/);
  assert.doesNotMatch(bloco, /immutable/);
});

const CAMINHOS = ["/rastreio", "/rastreio/loja-exemplo", "/rastreio/loja-exemplo/0123456789abcdef0123456789abcdef/parar"];

test("rastreio: superfície com nonce própria; prefixo parecido não entra", () => {
  for (const p of CAMINHOS) assert.equal(surfaceForPath(p), "rastreio", p);
  for (const p of ["/rastreios", "/rastreio-x", "/api/rastreio/config"]) assert.equal(surfaceForPath(p), null, p);
});

test("CSP do rastreio: só o nonce, nenhum terceiro, formulário só para a mesma origem", () => {
  const nonce = generateNonce();
  const csp = buildCsp("rastreio", nonce, false);
  assert.deepEqual(csp.split("; "), [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data:",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ]);
  assert.equal(nonceSeenByNext(csp), nonce);
});

test("o rastreio sai da CSP estática, roda no middleware e fica só no www", () => {
  const casa = regraGlobal();
  for (const p of CAMINHOS) assert.equal(casa(p), false, `${p} sairia com duas CSP`);
  assert.equal(casa("/rastreios"), true);
  assert.match(NEXT_CONFIG, /source:\s*"\/rastreio\/:path\*",\s*headers:\s*headersWithoutCsp/);
  assert.match(NEXT_CONFIG, /\.\.\.rastreioDomainRedirects\(\)/);
  assert.match(MIDDLEWARE, /"\/rastreio\/:path\*"/);
});

const SITE = ["/s", "/s/loja-exemplo", "/s/loja-exemplo/grupo/vip", "/s/loja-exemplo/antigo.html"];

test("páginas da loja: superfície com nonce própria; prefixo parecido não entra", () => {
  for (const p of SITE) assert.equal(surfaceForPath(p), "site", p);
  for (const p of ["/signup", "/sitemap", "/site", "/api/s/x", "/S/x"]) assert.equal(surfaceForPath(p), null, p);
});

test("CSP das páginas da loja (contrato M2)", () => {
  const nonce = generateNonce();
  const csp = buildCsp("site", nonce, false);
  assert.deepEqual(csp.split("; "), [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://connect.facebook.net/en_US/fbevents.js https://connect.facebook.net/signals/ https://www.googletagmanager.com/gtag/`,
    `style-src 'nonce-${nonce}'`,
    "img-src 'self' data: https:",
    "media-src https:",
    `font-src 'self' https://${PUBLIC_SITE_HOST}`,
    `connect-src 'self' https://${PUBLIC_SITE_HOST} https://www.facebook.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com`,
    // 'self': o chat encaixado numa página no próprio www (ou num preview, onde a origem é outra).
    `frame-src 'self' https://${PUBLIC_SITE_HOST} https://www.youtube-nocookie.com https://player.vimeo.com`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ]);
  assert.equal(nonceSeenByNext(csp), nonce);
  assert.ok(buildCsp("site", nonce, true).includes("'unsafe-eval'"));
});

test("as páginas da loja saem da CSP estática, rodam no middleware e ficam só no www", () => {
  const casa = regraGlobal();
  for (const p of SITE) assert.equal(casa(p), false, `${p} sairia com duas CSP`);
  for (const p of ["/signup", "/sitemap", "/site"]) assert.equal(casa(p), true, `${p} ficou sem a CSP estática`);
  assert.match(NEXT_CONFIG, /source:\s*"\/s\/:path\*",\s*headers:\s*headersWithoutCsp/);
  assert.match(NEXT_CONFIG, /\.\.\.siteDomainRedirects\(\)/);
  assert.match(MIDDLEWARE, /"\/s\/:path\*"/);
  assert.match(MIDDLEWARE, /route === "site"\) return siteResponse\(req\)/);
  // `/s/_raiz/…` pedido na Girumo pelo site da loja (F15): a CSP é da rota, e sai antes da daqui.
  assert.match(MIDDLEWARE, /if \(firstParty && ehDaRaiz\(pathname\)\) return NextResponse\.next\(\);\s*const nonceSurface/);
});

const diretiva = (csp: string, nome: string): string => csp.split("; ").find((d) => d.startsWith(`${nome} `)) ?? "";

test("CSP do chat do site: sem nonce, sem inline, sem terceiros, e quem embute são os sites do chat", () => {
  const csp = cspDoChat({ ancestrais: ["https://loja-exemplo.com.br", "https://www.loja-exemplo.com.br"] });
  assert.deepEqual(csp.split("; "), [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data: https://*.supabase.co",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors https://loja-exemplo.com.br https://www.loja-exemplo.com.br",
    "base-uri 'none'",
    "form-action 'none'",
  ]);
  for (const proibido of ["'unsafe-inline'", "'unsafe-eval'", "nonce-", "strict-dynamic", "*.com", "http:"]) {
    assert.equal(csp.includes(proibido), false, proibido);
  }
});

test("chat sem site autorizado: frame-ancestors 'none' (só abre direto)", () => {
  assert.equal(diretiva(cspDoChat({ ancestrais: [] }), "frame-ancestors"), "frame-ancestors 'none'");
});

test("conversa de teste: o próprio site e o painel; origem repetida sai uma vez", () => {
  const csp = cspDoChat({ ancestrais: ["'self'", "https://app.girumo.com.br", "https://app.girumo.com.br"] });
  assert.equal(diretiva(csp, "frame-ancestors"), "frame-ancestors 'self' https://app.girumo.com.br");
});

test("ancestral fora do formato nunca chega ao header (a lista vem do banco)", () => {
  const tortos = [
    "https://loja-exemplo.com.br; script-src *",
    "https://loja-exemplo.com.br https://outro-site.test",
    "https://loja-exemplo.com.br\nx-injetado: 1",
    "*",
    "https://*.loja-exemplo.com.br",
    "http://loja-exemplo.com.br",
    "https://loja-exemplo.com.br:8443",
    "https://loja-exemplo.com.br/",
    "https://loja-exemplo.com.br/pagina",
    "https://LOJA-EXEMPLO.com.br",
    "https://localhost",
    "https://-loja.com.br",
    "loja-exemplo.com.br",
    "'none'",
    "'unsafe-inline'",
    "data:",
    "",
  ];
  assert.equal(diretiva(cspDoChat({ ancestrais: tortos }), "frame-ancestors"), "frame-ancestors 'none'");
  const misto = cspDoChat({ ancestrais: [...tortos, "https://xn--loja-exemplo-9db.com.br"] });
  assert.equal(diretiva(misto, "frame-ancestors"), "frame-ancestors https://xn--loja-exemplo-9db.com.br");
  // Nada do que foi recusado aparece em lugar nenhum da política.
  assert.equal(misto.split("; ").length, 9);
  assert.equal(misto.includes("script-src *"), false);
});

test("/chat não é superfície de nonce: o middleware não põe CSP no documento do chat", () => {
  for (const p of ["/chat", "/chat/gw_0123456789abcdef", "/chat/w.js", "/api/chat/sessao", "/painel/chat-do-site"]) {
    assert.equal(surfaceForPath(p), null, p);
  }
});

/** Uma `source` do next.config como função de casar caminho, com o matcher do próprio Next. */
function regra(fonte: string): (caminho: string) => boolean {
  const casa = getPathMatch(fonte, { strict: true, removeUnnamedParams: true });
  return (caminho) => casa(caminho) !== false;
}

const DO_CHAT = ["/chat/gw_0123456789abcdef", "/chat/x", "/chat/w.js", "/chat/c.js", "/chat/c.css"];

test("o chat do site sai sem X-Frame-Options e sem a CSP estática; o resto do app continua com DENY", () => {
  const global = regraGlobal();
  for (const p of DO_CHAT) assert.equal(global(p), false, `${p} sairia com X-Frame-Options: DENY e com duas CSP`);
  // `/chat` puro não é o chat (no domínio do lojista é slug de campanha): nada muda para ele.
  for (const p of ["/chat", "/chats", "/chat-do-site", "/painel/chat-do-site", "/api/chat/sessao", "/painel", "/login", "/termos"]) {
    assert.equal(global(p), true, `${p} ficou sem o DENY e sem a CSP estática`);
  }
  // A regra do chat: os headers de segurança, menos os dois que o documento decide por chat.
  assert.match(NEXT_CONFIG, /source:\s*"\/chat\/:path\*",\s*headers:\s*headersDoChat/);
  assert.match(
    NEXT_CONFIG,
    /const headersDoChat = securityHeaders\.filter\(\s*\(h\) => h\.key !== "X-Frame-Options" && h\.key !== "Content-Security-Policy",\s*\);/,
  );
  const doChat = regra("/chat/:path*");
  for (const p of DO_CHAT) assert.equal(doChat(p), true, `${p} ficou sem nosniff, Referrer-Policy e HSTS`);
  for (const p of ["/chats", "/chat-do-site", "/painel/chat/x", "/api/chat/sessao"]) assert.equal(doChat(p), false, p);
  // `X-Frame-Options` só existe em dois lugares: a lista geral (DENY) e a prévia do editor (SAMEORIGIN).
  assert.equal(NEXT_CONFIG.match(/key:\s*"X-Frame-Options"/g)?.length, 2);
});

test("o middleware não põe CSP no chat, e o next.config manda o chat para o www", () => {
  // A CSP do documento sai do handler; uma entrada de /chat no matcher não teria o que fazer.
  assert.equal(MIDDLEWARE.includes('"/chat/:path*"'), false);
  assert.match(NEXT_CONFIG, /\.\.\.chatDomainRedirects\(\)/);
});

test("cache dos arquivos do widget: carregador 10 min, conversa um ano, cada um na sua regra", () => {
  assert.match(NEXT_CONFIG, /\{ source: "\/chat\/w\.js", headers: cacheDoCarregador \}/);
  assert.match(NEXT_CONFIG, /\{ source: "\/chat\/c\.js", headers: cacheDaConversa \}/);
  assert.match(NEXT_CONFIG, /\{ source: "\/chat\/c\.css", headers: cacheDaConversa \}/);
  assert.match(NEXT_CONFIG, /const cacheDoCarregador = \[\{ key: "Cache-Control", value: "public, max-age=600, stale-while-revalidate=86400" \}\];/);
  assert.match(NEXT_CONFIG, /const cacheDaConversa = \[\{ key: "Cache-Control", value: "public, max-age=31536000, immutable" \}\];/);
  // Cada regra casa só o seu arquivo (o ponto é literal, não "qualquer caractere").
  assert.match(NEXT_CONFIG, /\{ source: "\/j\/t\.js", headers: cacheDoCarregador \}/);
  assert.match(NEXT_CONFIG, /\{ source: "\/j\/a\.js", headers: cacheDoCarregador \}/);
  assert.match(NEXT_CONFIG, /\{ source: "\/j\/p\.js", headers: cacheDoCarregador \}/);
  const arquivos = ["/chat/w.js", "/j/t.js", "/j/a.js", "/j/p.js", "/j/f.js", "/chat/c.js", "/chat/c.css"];
  for (const arquivo of arquivos) {
    const casa = regra(arquivo);
    for (const p of [...arquivos, "/chat/wxjs", "/chat/cxjs", "/chat/gw_0123456789abcdef", `${arquivo}/x`]) {
      assert.equal(casa(p), p === arquivo, `${arquivo} x ${p}`);
    }
  }
});

test("a CSP estática do painel deixa embutir o www (prévia do Chat do site) e não muda o resto", () => {
  // A primeira CSP do arquivo é a de `securityHeaders` (painel e resto do app).
  const csp = /key:\s*"Content-Security-Policy",\s*value:\s*\[([\s\S]*?)\]\.join/.exec(NEXT_CONFIG)?.[1] ?? "";
  assert.match(csp, /`frame-src 'self' https:\/\/\$\{PUBLIC_SITE_HOST\} https:\/\/js\.stripe\.com https:\/\/hooks\.stripe\.com https:\/\/player\.vimeo\.com`/);
  assert.match(NEXT_CONFIG, /import \{[^}]*\bPUBLIC_SITE_HOST\b[^}]*\} from "\.\/src\/lib\/domain-redirects"/);
  assert.equal(PUBLIC_SITE_HOST, "www.girumo.com.br");
  assert.match(NEXT_CONFIG, /\{ key: "X-Frame-Options", value: "DENY" \}/);
});

// --- Fotos dos produtos (Jornada M8) ---

test("a CSP do painel deixa a foto da Yampi entrar, e só aquele host dela", () => {
  const lista = NEXT_CONFIG.match(/`img-src 'self' data: blob: [^`]*\$\{CDN_DOS_ANEXOS\}[^`]*`/)?.[0];
  assert.ok(lista, "img-src da CSP do painel não encontrada no next.config.ts");
  assert.match(lista, /\shttps:\/\/images\.yampi\.me(\s|`)/);
  assert.doesNotMatch(lista, /\shttps:(\s|`)|\*\.yampi/);
});
