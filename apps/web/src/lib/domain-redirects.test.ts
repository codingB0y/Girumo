import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { APEX_HOST, APP_HOST, APP_ONLY_PATHS, PUBLIC_SITE_HOST, appDomainRedirects, bioDomainRedirects, chatDomainRedirects, rastreioDomainRedirects, retiredHomeRedirects, siteDomainRedirects } from "./domain-redirects";
import { isFirstPartyHost } from "./custom-domains/host";

test("manda para o app só quem chega pelo host público", () => {
  const redirects = appDomainRedirects();

  assert.ok(redirects.length > 0, "sem regra nenhuma o split de domínio não existe");

  for (const rule of redirects) {
    // Sem o `has` de host a regra casaria no próprio app.girumo.com.br —
    // redirect infinito — e também nos previews *.vercel.app.
    assert.deepEqual(
      rule.has,
      [{ type: "host", value: PUBLIC_SITE_HOST }],
      `${rule.source} sem trava de host`,
    );
    assert.equal(rule.destination, `https://${APP_HOST}${rule.source}`);
    // 308 preserva método e querystring: é o que mantém vivo o `?next=` que o
    // gate de auth põe na URL.
    assert.equal(rule.permanent, true, `${rule.source} precisa ser 308, não 307`);
  }
});

test("cobre toda superfície que lê ou cria sessão", () => {
  const sources = appDomainRedirects().map((r) => r.source);

  // /painel e /admin com :path*, que casa zero segmentos e portanto cobre o
  // path puro também.
  assert.ok(sources.includes("/painel/:path*"));
  assert.ok(sources.includes("/admin/:path*"));
  assert.ok(sources.includes("/login"), "logar em www cria sessão que app não enxerga");
  assert.ok(sources.includes("/signup"), "criar conta em www nasce logado no host errado");
  assert.ok(
    sources.includes("/auth/callback"),
    "o login com Google é client-side: callback em www faz a sessão nascer em www",
  );
});

test("página do site público chama a tela do app com <a>, nunca com <Link>", () => {
  // O <Link> busca a tela antes do toque. Em www ela responde 308 para o app, e a
  // CSP barra o pedido entre os dois hosts: erro no console de toda visita, e um
  // toque que só anda depois de falhar. Em desenvolvimento o host é um só e nada
  // disso aparece.
  const doApp = APP_ONLY_PATHS.map((rota) => rota.replace("/:path*", "")).join("|");
  const linkParaOApp = new RegExp(`<Link\\b[^>]*?href=(?:"|\\{"|\\{\`)(?:${doApp})\\b`);
  assert.match('<Link\n className={x}\n href={`/signup?plano=${letra}`}', linkParaOApp);
  assert.doesNotMatch('<Link href="/termos">', linkParaOApp);

  const componentes = path.join(process.cwd(), "src", "components");
  const pastas = readdirSync(componentes).filter((nome) => /^(home|lp|legal)/.test(nome));
  assert.ok(pastas.includes("home"), "a página principal mudou de pasta e este teste não olha mais nada");
  const achados = pastas.flatMap((pasta) =>
    readdirSync(path.join(componentes, pasta), { recursive: true, encoding: "utf8" })
      .filter((arquivo) => arquivo.endsWith(".tsx"))
      .filter((arquivo) => linkParaOApp.test(readFileSync(path.join(componentes, pasta, arquivo), "utf8")))
      .map((arquivo) => `${pasta}/${arquivo}`),
  );
  assert.deepEqual(achados, []);
});

test("nunca redireciona /api — webhook não segue 308", () => {
  // A Stripe trata 3xx no endpoint de webhook como falha de entrega, e a
  // Evolution idem. Se um deles estiver apontado para www, uma regra em /api
  // pararia de entregar evento em silêncio.
  for (const source of APP_ONLY_PATHS) {
    assert.ok(!source.startsWith("/api"), `${source} quebraria entrega de webhook`);
  }
});

test("deixa o site público onde ele está", () => {
  const sources: readonly string[] = APP_ONLY_PATHS;

  // Estas são o ativo de SEO e vivem em www: a home é a canônica, /p/, /r/ e
  // /c/ são as superfícies públicas dos lojistas.
  for (const publicPath of ["/", "/p/:path*", "/r/:path*", "/c/:path*", "/termos", "/privacidade", "/bio/:path*", "/rastreio/:path*"]) {
    assert.ok(!sources.includes(publicPath), `${publicPath} não pode sair de www`);
  }
});

test("o link da bio sai de app. e do apex para o www, com 308 (spec link-da-bio §2)", () => {
  const regras = bioDomainRedirects();
  // Nunca com host www: casaria no próprio destino (laço).
  assert.deepEqual(regras.map((r) => r.has[0].value).sort(), [APEX_HOST, APP_HOST].sort());
  for (const r of regras) {
    assert.equal(r.has.length, 1);
    assert.equal(r.source, "/bio/:path*");
    assert.equal(r.destination, `https://${PUBLIC_SITE_HOST}/bio/:path*`);
    assert.equal(r.permanent, true, "308 preserva a query (utm do anúncio)");
  }
  assert.equal(APEX_HOST, "girumo.com.br");
});

test("o rastreio sai de app. e do apex para o www com 308 (spec rastreio §3.5)", () => {
  const regras = rastreioDomainRedirects();
  assert.deepEqual(regras.map((r) => r.has[0].value).sort(), [APEX_HOST, APP_HOST].sort());
  for (const r of regras) {
    assert.equal(r.has.length, 1);
    assert.equal(r.source, "/rastreio/:path*");
    assert.equal(r.destination, `https://${PUBLIC_SITE_HOST}/rastreio/:path*`);
    assert.equal(r.permanent, true, "308 mantém o POST da busca");
  }
});

test("as páginas da loja saem de app. e do apex para o www com 308; /signup e os outros ficam", () => {
  const regras = siteDomainRedirects();
  assert.deepEqual(regras.map((r) => r.has[0].value).sort(), [APEX_HOST, APP_HOST].sort());
  for (const r of regras) {
    assert.equal(r.has.length, 1);
    assert.equal(r.destination, `https://${PUBLIC_SITE_HOST}/s/:path*`);
    assert.equal(r.permanent, true, "308 mantém a query (utm do anúncio)");
    const casa = getPathMatch(r.source, { strict: true });
    assert.deepEqual(casa("/s/loja-exemplo/vip"), { path: ["loja-exemplo", "vip"] });
    // `/s` puro não é página: com `:path*`, quem está logado em app. iria para o www e de lá para um 404.
    for (const p of ["/s", "/signup", "/sitemap.xml", "/api/s/x"]) assert.equal(casa(p), false, p);
  }
});

test("o chat do site sai de app. e do apex para o www com 308; /chat puro fica onde está", () => {
  const regras = chatDomainRedirects();
  assert.deepEqual(regras.map((r) => r.has[0].value).sort(), [APEX_HOST, APP_HOST].sort());
  for (const r of regras) {
    assert.equal(r.has.length, 1);
    assert.equal(r.source, "/chat/:path+");
    assert.equal(r.destination, `https://${PUBLIC_SITE_HOST}/chat/:path*`);
    assert.equal(r.permanent, true, "308 mantém a query (?teste=<token>)");
    // Casado com o matcher do próprio Next: documento e arquivos do widget vão, `/chat` puro não.
    const casa = getPathMatch(r.source, { strict: true });
    assert.deepEqual(casa("/chat/gw_0123456789abcdef"), { path: ["gw_0123456789abcdef"] });
    for (const caminho of ["/chat/w.js", "/chat/c.js", "/chat/c.css"]) assert.notEqual(casa(caminho), false, caminho);
    // Com `:path*` aqui, quem está logado em app. e digita /chat entraria num laço www → login → app.
    for (const caminho of ["/chat", "/chats", "/chat-do-site", "/painel/chat/x", "/api/chat/sessao"]) assert.equal(casa(caminho), false, caminho);
  }
  // O bio e o rastreio continuam com `:path*` (a raiz deles é página).
  assert.equal(bioDomainRedirects()[0].source, "/bio/:path*");
  assert.equal(rastreioDomainRedirects()[0].source, "/rastreio/:path*");
});

test("as páginas aposentadas vão para / só em host do Girumo, e a prévia da nova vai para /lp2", () => {
  const regras = retiredHomeRedirects();
  assert.deepEqual(regras.map((r) => [r.source, r.destination]), [
    ["/lp", "/"], ["/lp3", "/"], ["/lp4", "/"], ["/page2", "/"], ["/home-v2", "/"], ["/home-nova", "/lp2"],
  ]);
  for (const r of regras) {
    // O redirect do Next repassa a query quando o destino não traz a própria: o utm_* do anúncio antigo chega na página.
    assert.equal(r.permanent, true);
    assert.equal(r.has.length, 1);
    assert.equal(r.has[0].type, "host");
    const hostCasa = new RegExp(`^${r.has[0].value}$`);
    for (const h of [PUBLIC_SITE_HOST, APP_HOST, APEX_HOST, "localhost"]) assert.equal(hostCasa.test(h), true, h);
    // No domínio de loja, /lp3 pode ser link de campanha ou página do site: não se mexe.
    for (const h of ["links.loja-exemplo.com.br", "loja-exemplo.com.br", "www.loja-exemplo.com.br"]) {
      assert.equal(hostCasa.test(h), false, h);
      assert.equal(isFirstPartyHost(h), false, h);
    }
    const casa = getPathMatch(r.source, { strict: true });
    assert.notEqual(casa(r.source), false);
    // Só o caminho exato: as fotos de /lp/saldao, a prévia de modelos e os vizinhos ficam.
    for (const p of ["/lp-preview", "/lp30", "/page20", "/lp/saldao/loja-cheia.webp", `${r.source}/grupos-goiania.webp`]) assert.equal(casa(p), false, p);
  }
});
