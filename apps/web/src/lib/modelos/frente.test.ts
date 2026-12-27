import assert from "node:assert/strict";
import { test } from "node:test";

import { gerarChave } from "@/lib/integracoes/chave-do-site";
import type { CustomDomain, DomainPurpose } from "@/lib/stores/custom-domains";

import { caminhoValido } from "./caminho";
import { montarContexto } from "./contexto";
import { pelaFrente, type DepsDaFrente, type Frente } from "./frente";
import { lerMarca } from "./marca";
import { MODELOS_PRONTOS } from "./registro";
import { renderPagina } from "./render";
import { MODELOS, type IdDoModelo, type ProdutoNaPagina } from "./tipos";

/** O site da loja na frente das páginas da Girumo. Lojas inventadas. */

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SITE = "loja-exemplo.com.br";
const CHAVE_A = gerarChave();
const CHAVE_B = gerarChave();
const IP = "203.0.113.7";

type Cadastro = Partial<Pick<CustomDomain, "status" | "hostname">> | null;

function mundo(o: { site?: Cadastro; links?: Cadastro; quebra?: "chave" | "dominio" } = {}) {
  const lidos: string[] = [];
  const recebidos: Request[] = [];
  const ditos: (Frente | undefined)[] = [];
  const linha = (tenantId: string, purpose: DomainPurpose, hostname: string, c: Cadastro | undefined): CustomDomain | null =>
    c === null
      ? null
      : {
          id: purpose, tenantId, purpose, hostname, verificationToken: "t", status: "active", lastError: null, checkedAt: null, verifiedAt: null, frontPaths: null,
          aliasHostname: purpose === "site" ? `www.${hostname}` : null, ...c,
        };
  const deps: DepsDaFrente = {
    integracao: async (hash) => {
      lidos.push(`chave:${hash}`);
      if (o.quebra === "chave") throw new Error(`banco fora ${CHAVE_A.chave}`);
      const tenantId = hash === CHAVE_A.hash ? A : hash === CHAVE_B.hash ? B : null;
      return tenantId ? { tenantId, keyLast4: "", trackedLinkId: "", createdAt: "", rotatedAt: null, lastUsedAt: null } : null;
    },
    dominio: async (tenantId, uso) => {
      lidos.push(`dominio:${uso}`);
      if (o.quebra === "dominio") throw new Error("banco fora");
      if (tenantId === B) return uso === "site" ? linha(B, "site", "outra-loja.com.br", {}) : null;
      return uso === "site" ? linha(A, "site", SITE, o.site) : linha(A, "links", `links.${SITE}`, o.links);
    },
  };
  return {
    lidos,
    recebidos,
    ditos,
    pedir: (req: Request, resposta: Response | (() => Response) = new Response("ok")) =>
      pelaFrente(
        req,
        async (r, frente) => {
          recebidos.push(r);
          ditos.push(frente);
          return typeof resposta === "function" ? resposta() : resposta;
        },
        deps,
      ),
  };
}

const pedido = (caminho: string, o: { chave?: string | null; ip?: string | null; metodo?: string; corpo?: string; cabecalhos?: Record<string, string> } = {}) => {
  const { chave = CHAVE_A.chave, ip = IP } = o;
  return new Request(`http://localhost:3000${caminho}`, {
    method: o.metodo ?? "GET",
    body: o.corpo,
    headers: {
      host: "www.girumo.com.br", "x-forwarded-for": "198.51.100.1", ...o.cabecalhos,
      ...(chave === null ? {} : { authorization: `Bearer ${chave}` }), ...(ip === null ? {} : { "x-girumo-ip": ip }),
    },
  });
};
const html = (corpo: string, o: ResponseInit = {}) => new Response(corpo, { ...o, headers: { "content-type": "text/html; charset=utf-8", ...o.headers } });
const erro = async (r: Response) => [r.status, ((await r.json()) as { error: string }).error];

test("sem o cabeçalho da frente, o pedido e a resposta são os mesmos objetos, e o banco não é lido", async () => {
  const m = mundo();
  const req = pedido("/s/_raiz/comprar", { ip: null });
  const resposta = html('<a href="/r/vip">x</a>');
  assert.equal(await m.pedir(req, resposta), resposta);
  assert.equal(m.recebidos[0], req);
  assert.deepEqual(m.lidos, []);
});

test("no domínio de uma loja o cabeçalho não quer dizer nada: a chave da outra não abre o endereço dela", async () => {
  const m = mundo();
  for (const host of ["outra-loja.com.br", "links.outra-loja.com.br", `${SITE}:443`, "www.girumo.com.br.outra-loja.com.br"]) {
    const req = pedido("/favicon.ico", { cabecalhos: { host } });
    const resposta = new Response("x");
    assert.equal(await m.pedir(req, resposta), resposta, host);
    assert.equal(m.recebidos.at(-1), req, host);
  }
  assert.deepEqual(m.lidos, []);
});

test("sem chave, com chave torta ou desconhecida: 401, e quem responde a página nem é chamado", async () => {
  const m = mundo();
  for (const chave of [null, "x", "gk_live_curta", `${CHAVE_A.chave}x`]) assert.deepEqual(await erro(await m.pedir(pedido("/s/_raiz/", { chave }))), [401, "chave"], String(chave));
  assert.deepEqual(m.lidos, [], "chave torta não vai ao banco");
  assert.deepEqual(await erro(await m.pedir(pedido("/s/_raiz/", { chave: gerarChave().chave }))), [401, "chave"]);
  assert.deepEqual(m.recebidos, []);
});

test("ip que não é ip: 400; e o que veio não aparece na resposta", async () => {
  const m = mundo();
  for (const ip of ["", "x", "1.2.3", "203.0.113.7, 10.0.0.1", "203.0.113.7:80"]) assert.deepEqual(await erro(await m.pedir(pedido("/s/_raiz/", { ip }))), [400, "ip"], ip);
  assert.deepEqual(m.recebidos, []);
  assert.equal((await m.pedir(pedido("/s/_raiz/", { ip: "2001:db8::7" }))).status, 200);
});

test("domínio do site que não existe ou não foi verificado: 409", async () => {
  for (const site of [null, { status: "pending" as const }]) {
    const m = mundo({ site });
    assert.deepEqual(await erro(await m.pedir(pedido("/s/_raiz/"))), [409, "dominio"]);
    assert.deepEqual(m.recebidos, []);
  }
});

test("quem responde vê o pedido como se ele tivesse chegado no domínio da loja, com o ip da visita", async () => {
  const m = mundo();
  await m.pedir(pedido("/s/_raiz/comprar?utm_source=x&a=%2F", {
    cabecalhos: { cookie: "_gj=1; b=2", "user-agent": "Celular", origin: `https://${SITE}`, "sec-gpc": "1", "x-real-ip": "198.51.100.1", "x-vercel-ip-city": "Ashburn", "x-vercel-ip-country-region": "VA" },
  }));
  const [r] = m.recebidos;
  assert.equal(r.url, `https://${SITE}/s/_raiz/comprar?utm_source=x&a=%2F`);
  assert.equal(r.headers.get("host"), SITE);
  assert.equal(r.headers.get("x-forwarded-for"), IP);
  for (const nome of ["authorization", "x-girumo-ip", "x-real-ip", "x-vercel-ip-city", "x-vercel-ip-country-region"]) assert.equal(r.headers.get(nome), null, nome);
  for (const [nome, valor] of [["cookie", "_gj=1; b=2"], ["user-agent", "Celular"], ["origin", `https://${SITE}`], ["sec-gpc", "1"]]) assert.equal(r.headers.get(nome), valor, nome);
});

test("o site da frente diz que o Lead é dele; sem a chave o mesmo cabeçalho não quer dizer nada", async () => {
  const m = mundo();
  for (const cabecalhos of [{ "x-girumo-lead": "site" }, { "x-girumo-lead": "sim" }, {}]) await m.pedir(pedido("/api/p/site/cadastro", { cabecalhos: cabecalhos as Record<string, string> }));
  await m.pedir(pedido("/api/p/site/cadastro", { ip: null, cabecalhos: { "x-girumo-lead": "site" } }));
  assert.deepEqual(m.ditos, [{ leadDoSite: true }, { leadDoSite: false }, { leadDoSite: false }, undefined]);
  assert.equal(m.recebidos[0].headers.get("x-girumo-lead"), null);
});

test("o corpo de um envio chega inteiro", async () => {
  const m = mundo();
  await m.pedir(pedido("/api/p/site/sacola", { metodo: "POST", corpo: '{"itens":[]}', cabecalhos: { "content-type": "application/json" } }));
  assert.equal(m.recebidos[0].method, "POST");
  assert.equal(m.recebidos[0].headers.get("content-type"), "application/json");
  assert.equal(await m.recebidos[0].text(), '{"itens":[]}');
});

test("a chave de uma loja só fala pelo domínio dela", async () => {
  const m = mundo();
  await m.pedir(pedido("/s/_raiz/comprar", { chave: CHAVE_B.chave, cabecalhos: { origin: `https://${SITE}` } }));
  assert.equal(m.recebidos[0].headers.get("host"), "outra-loja.com.br");
});

test("banco fora: 503 sem dizer o motivo, e a chave não vai para o log", async () => {
  const ditos: string[] = [];
  const original = console.error;
  console.error = (...a: unknown[]) => void ditos.push(a.map(String).join(" "));
  try {
    for (const quebra of ["chave", "dominio"] as const) assert.deepEqual(await erro(await mundo({ quebra }).pedir(pedido("/s/_raiz/"))), [503, "erro"], quebra);
  } finally {
    console.error = original;
  }
  assert.equal(ditos.length, 2);
  assert.ok(!ditos.some((d) => d.includes("gk_live_")));
});

test("o que mora na Girumo sai com o endereço dela, relativo ou no domínio da loja; o resto não muda", async () => {
  const G = "https://www.girumo.com.br";
  const casos: [string, string][] = [
    ['<img src="/_next/image?url=%2Fapi%2Fp%2Fmedia%2Fabc&amp;w=640">', `<img src="${G}/_next/image?url=%2Fapi%2Fp%2Fmedia%2Fabc&amp;w=640">`],
    ['srcset="/_next/image?url=a 640w, /_next/image?url=b 750w"', `srcset="${G}/_next/image?url=a 640w, ${G}/_next/image?url=b 750w"`],
    ['url("/fonts/lexend/a.woff2") url(/fonts/b.woff2)', `url("${G}/fonts/lexend/a.woff2") url(${G}/fonts/b.woff2)`],
    ['src="/api/p/media/abc"', `src="${G}/api/p/media/abc"`],
    [`content="https://${SITE}/_next/image?url=a"`, `content="${G}/_next/image?url=a"`],
    // De outro lugar, já absoluto ou só parecido.
    [`src="${G}/_next/image?url=a"`, `src="${G}/_next/image?url=a"`],
    ['src="https://cdn.exemplo.com/fonts/a.woff2"', 'src="https://cdn.exemplo.com/fonts/a.woff2"'],
    ['href="/comprar/fonts/x" action="/api/p/site/cadastro" href="/fontes" href="/_next/static/x"', 'href="/comprar/fonts/x" action="/api/p/site/cadastro" href="/fontes" href="/_next/static/x"'],
    ['href="/comprar#p-1" src="https://www.girumo.com.br/j/t.js"', 'href="/comprar#p-1" src="https://www.girumo.com.br/j/t.js"'],
  ];
  for (const [de, para] of casos) assert.equal(await (await mundo().pedir(pedido("/s/_raiz/"), html(de))).text(), para, de);
});

test("o link do grupo vai para o domínio de links da loja; sem ele ativo, para a Girumo", async () => {
  const corpo = `<a href="/r/grupo-vip">x</a> {"redirect":"/r/vip?cid=1"} <a href="https://seguro.${SITE}/r/abc123:1">x</a> var p="/r/";`;
  const com = (raiz: string) => `<a href="${raiz}grupo-vip">x</a> {"redirect":"${raiz}vip?cid=1"} <a href="https://seguro.${SITE}/r/abc123:1">x</a> var p="/r/";`;
  for (const [links, raiz] of [[undefined, `https://links.${SITE}/`], [null, "https://www.girumo.com.br/r/"], [{ status: "pending" as const }, "https://www.girumo.com.br/r/"]] as const) {
    assert.equal(await (await mundo({ links }).pedir(pedido("/s/_raiz/"), html(corpo))).text(), com(raiz));
  }
});

test("json também; texto, imagem e corpo vazio passam como vieram", async () => {
  const json = await mundo().pedir(pedido("/api/p/site/cadastro", { metodo: "POST", corpo: "{}" }), Response.json({ redirect: "/r/vip?cid=1" }));
  assert.deepEqual(await json.json(), { redirect: `https://links.${SITE}/vip?cid=1` });
  const texto = await mundo().pedir(pedido("/s/_raiz/robots.txt"), new Response("/fonts/a", { headers: { "content-type": "text/plain" } }));
  assert.equal(await texto.text(), "/fonts/a");
  const bytes = new Uint8Array([0, 255, 254, 1]);
  const imagem = await mundo().pedir(pedido("/s/_raiz/favicon.ico"), new Response(bytes, { headers: { "content-type": "image/png" } }));
  assert.deepEqual(new Uint8Array(await imagem.arrayBuffer()), bytes);
  assert.equal((await mundo().pedir(pedido("/s/_raiz/"), new Response(null, { status: 204 }))).status, 204);
});

test("situação, cabeçalhos e cada cookie continuam; redirecionamento da loja fica relativo, e o do grupo não", async () => {
  const resposta = () => {
    const r = html("<p>x</p>", { status: 404, headers: { "content-security-policy": "default-src 'none'", "x-robots-tag": "noindex" } });
    r.headers.append("set-cookie", "a=1; Path=/");
    r.headers.append("set-cookie", "b=2; Path=/");
    return r;
  };
  const r = await mundo().pedir(pedido("/s/_raiz/nada"), resposta);
  assert.deepEqual([r.status, r.headers.get("content-security-policy"), r.headers.get("x-robots-tag"), r.headers.getSetCookie()], [404, "default-src 'none'", "noindex", ["a=1; Path=/", "b=2; Path=/"]]);
  for (const [de, para] of [["/comprar?a=1", "/comprar?a=1"], ["/r/vip", `https://links.${SITE}/vip`]]) {
    const ida = await mundo().pedir(pedido("/s/_raiz/x"), new Response(null, { status: 302, headers: { location: de } }));
    assert.deepEqual([ida.status, ida.headers.get("location")], [302, para]);
  }
});

test("nada do que sai para o site da loja pode ficar num cache comum: a URL na Girumo é a mesma para todas as lojas", async () => {
  for (const [de, para] of [
    ["public, max-age=3600, s-maxage=3600", "private, max-age=3600"], ["public, max-age=0, must-revalidate", "private, max-age=0, must-revalidate"], ["private, no-store", "private, no-store"], ["no-store", "no-store"],
  ]) {
    assert.equal((await mundo().pedir(pedido("/s/_raiz/favicon.ico"), new Response("x", { headers: { "cache-control": de } }))).headers.get("cache-control"), para);
  }
});

// --- Nenhum modelo cita um arquivo da Girumo que o site da frente não saberia responder ---------------------

const CAMPANHA = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
const PRODUTO: ProdutoNaPagina = {
  sku: "101", produto: "101", nome: "Peça", slug: "peca", preco: 100, precoPromocional: null, temEstoque: true,
  fotos: [{ url: "https://images.yampi.me/1.jpg", alt: "" }], categoria: null,
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
};

/** Todo botão do exemplo que leva a algum lugar passa a levar ao grupo: é o destino que muda de endereço na frente. */
function comGrupo(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(comGrupo);
  if (typeof v !== "object" || v === null) return v;
  if ((v as { tipo?: unknown }).tipo === "whatsapp") return { tipo: "grupo", campanha: CAMPANHA };
  return Object.fromEntries(Object.entries(v).map(([k, i]) => [k, comGrupo(i)]));
}

function desenhar(id: IdDoModelo): string {
  const { modelo } = MODELOS_PRONTOS[id]!;
  const url = `https://${SITE}/pagina`;
  const contexto = montarContexto({
    modelo, modo: "publica", conteudo: comGrupo(modelo.exemplo), escondidas: [], produtos: [PRODUTO], filho: "peca", url,
    marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001", logo: "logo1", logoClaro: "logo2", icone: "icone1" }),
    lugar: { uso: "principal", loja: "loja-exemplo" }, grupos: { [CAMPANHA]: "grupo-vip" },
    ...(modelo.moldura ? { moldura: { conteudo: modelo.moldura.exemplo, escondidas: [] } } : {}),
  });
  return renderPagina(
    { modelo, contexto, busca: { titulo: "x", descricao: "", imagem: `https://${SITE}/_next/image?url=a&w=1200`, indexar: true, canonica: url }, medidor: { chave: `gs_${"a".repeat(16)}` }, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
}

/** Todo endereço que começa em `/`: atributo, `srcset`, `url()` do css e texto de script. */
function daRaiz(pagina: string): string[] {
  const achados = [
    ...pagina.matchAll(/\s(?:href|src|action|poster|content|data-[a-z-]+)="(\/[^"]*)"/g), ...pagina.matchAll(/url\(["']?(\/[^"')]*)/g), ...pagina.matchAll(/["'](\/[a-z_][^"'\s<>]*)["']/gi),
  ].map((m) => m[1]);
  const deSrcset = [...pagina.matchAll(/\ssrcset="([^"]*)"/g)].flatMap((m) => m[1].split(/,\s+/).map((p) => p.trim())).filter((p) => p.startsWith("/"));
  return [...new Set([...achados, ...deSrcset])];
}
/** O que o site da loja responde: uma página, o que ele repassa e o ícone dele. */
const daFrente = (endereco: string): boolean =>
  caminhoValido(endereco.split(/[?#]/, 1)[0]) || endereco.startsWith("/api/p/site/") || ["/favicon.ico", "/apple-touch-icon.png"].includes(endereco);

test("nenhum modelo sai com arquivo ou link que só a Girumo responde", async () => {
  let antes = 0;
  for (const id of MODELOS) {
    const cru = desenhar(id);
    const daGirumo = daRaiz(cru).filter((e) => !daFrente(e));
    antes += daGirumo.length;
    assert.ok(cru.includes("/fonts/"), `${id}: a letra ainda é um arquivo da Girumo`);
    const servido = await (await mundo().pedir(pedido("/s/_raiz/pagina"), html(cru))).text();
    assert.deepEqual(daRaiz(servido).filter((e) => !daFrente(e)), [], id);
    assert.ok(!servido.includes(`https://${SITE}/_next/`), id);
    assert.ok(servido.includes(`<link rel="canonical" href="https://${SITE}/pagina">`), `${id}: a canônica é da loja`);
  }
  assert.ok(antes > 30, `o teste olhou pouco: ${antes}`);
});
