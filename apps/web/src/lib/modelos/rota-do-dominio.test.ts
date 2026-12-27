import assert from "node:assert/strict";
import { test } from "node:test";

import type { ActiveDomain } from "@/lib/stores/custom-domains";

import { modeloArtigo } from "./blog/artigo";
import { modeloBlog } from "./blog/lista";
import { chaveDosAvisos } from "./buscadores";
import { modeloCatalogo } from "./catalogo";
import type { PaginaLida } from "./leitura";
import { responderNoDominio, type DepsDoDominio } from "./rota-do-dominio";
import { problemasDoHtml } from "./teste/conferir";
import { modeloDeTeste } from "./teste/modelo-de-teste";
import type { ArtigoNaLista, ProdutoNaPagina } from "./tipos";

/** Quem decide no domínio do site (`/s/_raiz/…`). Duas lojas inventadas: A em `loja-a.test`, B em `www.loja-b.test`. */

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const DOMINIOS: ActiveDomain[] = [
  { tenantId: A, purpose: "site", hostname: "loja-a.test", aliasHostname: "www.loja-a.test" },
  { tenantId: B, purpose: "site", hostname: "www.loja-b.test", aliasHostname: "loja-b.test" },
  { tenantId: B, purpose: "links", hostname: "www.links-b.test", aliasHostname: null },
];
const pagina = (titulo: string, modelo = "grupo-vip", busca: Record<string, unknown> = {}): PaginaLida => ({
  id: "aaaaaaaa-0000-4000-8000-000000000001", modelo, busca, grupos: {},
  publicada: { conteudo: { titulo }, escondidas: [], versaoDoModelo: 1 },
});
const PAGINAS: Record<string, Record<string, PaginaLida>> = {
  [A]: { "/": pagina("Início A"), "/vip": pagina("Página VIP A"), "/fora": pagina("Fora", "grupo-vip", { indexar: false }), "/produto": pagina("Produto", "produto") },
  [B]: { "/so-da-b": pagina("Só da B") },
};
const LINKS: Record<string, string> = { vip: A, promo: A, pausada: A, "da-b": B };

const KIT: ProdutoNaPagina = {
  sku: "101", produto: "p1", nome: "Kit Lua", slug: "kit-1", preco: 100, precoPromocional: null, temEstoque: false, fotos: [], categoria: null,
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
};

/** Os três do catálogo: o esgotado, um à venda e outro da mesma categoria. */
const KITS: ProdutoNaPagina[] = [
  KIT,
  { ...KIT, sku: "102", produto: "p2", nome: "Kit Sol", slug: "kit-2", temEstoque: true, categoria: "Kits" },
  { ...KIT, sku: "103", produto: "p3", nome: "Kit Mar", slug: "kit-3", temEstoque: true, categoria: "Kits" },
];

const foraDoAr = (): never => {
  throw new Error("banco fora");
};

const artigo = (caminho: string, mudou: string): ArtigoNaLista => ({
  caminho, titulo: `Artigo ${caminho}`, texto: "Resumo", categoria: "Dicas", autor: "", capa: null, publicadoEm: "2026-10-31T12:00:00-03:00", atualizadoEm: mudou, minutos: 2,
});
/** A loja A com blog: `/blog/oculto` a loja tirou da busca. */
const BLOG = {
  paginas: {
    "/blog": { ...pagina("Dicas da {loja}", "blog", { titulo: "Blog da vitrine", descricao: "Guias de {loja}" }), publicadaEm: "2026-11-01T10:00:00Z" },
    ...Object.fromEntries(["/blog/dois", "/blog/oculto", "/blog/um"].map((c) => [c, pagina(`Artigo ${c}`, "artigo")])),
  } as Record<string, PaginaLida>,
  artigos: [artigo("/blog/dois", "2026-11-20T09:00:00Z"), artigo("/blog/oculto", "2026-11-25T09:00:00Z"), artigo("/blog/um", "2026-10-31T12:00:00-03:00")],
  naBusca: { "/blog": "2026-11-01T10:00:00+00:00", "/blog/dois": "2026-11-20T09:00:00+00:00", "/blog/um": "2026-11-22T09:00:00+00:00" } as Record<string, string>,
};

type Mundo = {
  desligada?: boolean; quebra?: boolean; pelaUrlInterna?: boolean; saiu?: boolean; semCatalogo?: boolean; busca?: string[]; aviso?: boolean; teste?: PaginaLida["teste"]; mantidos?: Record<string, string>;
  avisoPerdido?: boolean; semLer?: "medidor" | "itens";
  blog?: "no_ar" | "pausada"; semBlog?: boolean;
  /** O conteúdo do catálogo da loja A, em `/catalogo`, e uma página dela que mora embaixo dele. */
  catalogo?: Record<string, unknown>; debaixo?: string; semProdutos?: boolean; semAPagina?: boolean;
};

function mundo(o: Mundo = {}) {
  const abertos: { que: string; url: string; nonce: string }[] = [];
  const abrir = (que: string) => async (req: Request) => {
    abertos.push({ que, url: req.url, nonce: req.headers.get("x-nonce") ?? "" });
    const r = new Response(null, { status: 302, headers: { location: "https://chat.whatsapp.com/x" } });
    r.headers.append("set-cookie", "a=1; Path=/");
    r.headers.append("set-cookie", "b=2; Path=/");
    return r;
  };
  const doCatalogo = o.catalogo && { "/catalogo": { ...pagina("Catálogo", "catalogo"), publicada: { conteudo: o.catalogo, escondidas: [], versaoDoModelo: 1 } } };
  const paginas = (t: string): Record<string, PaginaLida> => ({
    ...PAGINAS[t], ...(o.blog && t === A ? BLOG.paginas : {}), ...(t === A ? doCatalogo : {}), ...(o.debaixo && t === A ? { [o.debaixo]: pagina("Dela") } : {}),
  });
  const deps: DepsDoDominio = {
    blog: async () => (o.semBlog ? foraDoAr() : { artigos: o.blog ? BLOG.artigos : [], moldura: o.blog ? { conteudo: BLOG.paginas["/blog"].publicada.conteudo, escondidas: [] } : null, grupos: {} }),
    loja: async () => null,
    dominios: async (h) => {
      if (o.quebra) throw new Error("banco fora");
      const raiz = (x: string) => x.replace(/^www\./, "");
      return DOMINIOS.filter((d) => raiz(d.hostname) === raiz(h));
    },
    ajustes: async (t) => (o.desligada ? null : { endereco: t === A ? "loja-a" : "loja-b", marca: t === A ? { nome: "Loja A", icone: "icone_a" } : { nome: "Loja B" }, rastreio: { pixel: "123456789012345", ga4: "G-ABC123DEF4" } }),
    mapa: async (t) => ({
      paginas: { ...Object.fromEntries(Object.keys(paginas(t)).map((c) => [c, "no_ar" as const])), "/pausada": "pausada", "/so-pausada": "pausada", ...(o.blog === "pausada" && t === A ? { "/blog": "pausada" as const } : {}) },
      modelos: Object.fromEntries(Object.entries(paginas(t)).map(([c, p]) => [c, p.modelo])),
      redirecionamentos: (t === A ? { "/index.php": "/vip", "/promo": "/vip", "/Velha%20Loja": "/", "/vip": "/produto", "/torto": "//evil.test", "/cole%C3%A7%C3%A3o": "/vip", "/so-pausada": "/vip" } : {}) as Record<string, string>,
      ...(t === A && o.mantidos ? { mantidos: o.mantidos } : {}),
    }),
    pagina: async (t, c) => (o.semAPagina ? foraDoAr() : paginas(t)[c] ? { ...paginas(t)[c], teste: o.teste } : null),
    medidor: async () => (o.semLer === "medidor" ? foraDoAr() : null),
    produtos: async () => [],
    itens: async () => (o.semLer === "itens" ? foraDoAr() : []),
    hostsDaLoja: async () => [],
    brinde: async () => null,
    aviso: async () => (o.avisoPerdido ? undefined : o.aviso ? { versao: 2 } : null),
    chats: async () => [],
    lojaDoEndereco: async () => null,
    donoDoHost: async () => null,
    catalogo: async (t) => (o.semProdutos ? foraDoAr() : { produtos: t === A && o.catalogo ? KITS : [], categorias: [] }),
    produtoPorSlug: async (t, slug) => (t === A && slug === "kit-1" ? { skus: [KIT], saiuDoCatalogo: Boolean(o.saiu) } : null),
    parecidos: async () => [],
    produtosDaBusca: async (t) => {
      if (o.semCatalogo) throw new Error("banco fora");
      return t === A ? [{ slug: "kit-1", atualizadoEm: "2026-12-20T10:00:00+00:00" }, { slug: "kit-2", atualizadoEm: "2026-12-21T10:00:00+00:00" }] : [];
    },
    modelo: (id) => ({ modelo: { produto: { ...modeloDeTeste, filhos: "produto" as const }, blog: modeloBlog, artigo: modeloArtigo, catalogo: modeloCatalogo }[id] ?? modeloDeTeste }),
    paraABusca: async (t) => (t === A ? [{ caminho: "/", publicadaEm: "2026-12-24T12:00:00Z" }, ...(o.busca ?? ["/vip"]).map((caminho) => ({ caminho, publicadaEm: caminho === "/catalogo" ? "2026-12-23T08:00:00Z" : (BLOG.naBusca[caminho] ?? null) }))] : []),
    donoDoLink: async (slug) => LINKS[slug] ?? null,
    // Um ponto de 1 × 1.
    imagem: async () => ({ buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"), contentType: "image/png" }),
    abrirLink: async (req, slug) => abrir(`link:${slug}`)(req),
    abrirBio: abrir("bio"),
  };
  return {
    abertos,
    abrir: (host: string, caminho: string, cabecalhos: Record<string, string> = {}) => {
      const url = new URL(caminho, "https://interno.test");
      const pedacos = url.pathname === "/" ? [] : url.pathname.slice(1).split("/").map(decodeURIComponent);
      if (o.pelaUrlInterna) url.pathname = `/s/_raiz${url.pathname === "/" ? "" : url.pathname}`;
      return responderNoDominio(new Request(url, { headers: { host, "x-nonce": "bm9uY2UtZGUtcXVlbS1wZWRl", ...cabecalhos } }), pedacos, deps);
    },
  };
}

const csp = (r: Response) => r.headers.get("content-security-policy") ?? "";
async function seco(r: Response, nome: string) {
  assert.equal(r.status, 404, nome);
  assert.equal(await r.text(), "Link não encontrado.", nome);
}

for (const pelaUrlInterna of [false, true]) {
  test(`a página abre na raiz do domínio, indexável e com canônica, com uma CSP e o nonce daqui (url interna: ${pelaUrlInterna})`, async () => {
    const m = mundo({ pelaUrlInterna });
    const inicio = await m.abrir("loja-a.test", "/");
    assert.equal(inicio.status, 200);
    assert.match(await inicio.text(), /Início A/);
    const r = await m.abrir("loja-a.test", "/vip?utm_source=x");
    const html = await r.text();
    assert.match(html, /Página VIP A/);
    assert.match(html, /<link rel="canonical" href="https:\/\/loja-a\.test\/vip">/);
    assert.doesNotMatch(html, /noindex/);
    assert.equal(r.headers.get("x-robots-tag"), null);
    const nonce = /'nonce-([^']+)'/.exec(csp(r))?.[1] ?? "";
    assert.notEqual(nonce, "bm9uY2UtZGUtcXVlbS1wZWRl", "o nonce de quem pede não vale");
    assert.ok(html.includes(`<style nonce="${nonce}">`));
    assert.deepEqual(problemasDoHtml(html), []);
  });

  test(`página ganha do link, o link ganha do endereço antigo, e o antigo leva com 301 (url interna: ${pelaUrlInterna})`, async () => {
    const m = mundo({ pelaUrlInterna });
    assert.equal((await m.abrir("loja-a.test", "/vip")).status, 200);
    assert.equal(m.abertos.length, 0);
    const link = await m.abrir("loja-a.test", "/promo?fbclid=1");
    assert.equal(link.status, 302);
    assert.deepEqual(link.headers.getSetCookie(), ["a=1; Path=/", "b=2; Path=/"]);
    assert.match(csp(link), /frame-src 'none'/, "a CSP do link, não a da página");
    assert.equal(m.abertos[0].que, "link:promo");
    assert.equal(new URL(m.abertos[0].url).pathname + new URL(m.abertos[0].url).search, "/promo?fbclid=1");
    assert.ok(csp(link).includes(`'nonce-${m.abertos[0].nonce}'`));
    for (const [de, para] of [["/index.php?a=1", "/vip?a=1"], ["/Velha%20Loja", "/"], ["/cole%c3%a7%c3%a3o", "/vip"]]) {
      const r = await m.abrir("loja-a.test", de);
      assert.equal(r.status, 301, de);
      assert.equal(r.headers.get("location"), para);
      assert.equal(r.headers.get("x-robots-tag"), null);
    }
    assert.equal((await m.abrir("loja-a.test", "/velha%20loja")).status, 404, "letra por letra");
  });

  test(`domínio de links com formato de site: bio na raiz, link em /<slug>, o resto 404 (url interna: ${pelaUrlInterna})`, async () => {
    const m = mundo({ pelaUrlInterna });
    assert.match(csp(await m.abrir("www.links-b.test", "/")), /form-action 'none'/);
    assert.match(csp(await m.abrir("www.links-b.test", "/da-b?gv=1")), /frame-src 'none'/);
    const urls = m.abertos.map((a) => `${a.que} ${new URL(a.url).pathname}`);
    assert.deepEqual(urls, pelaUrlInterna ? ["bio /bio/_dominio", "link:da-b /r/da-b"] : ["bio /", "link:da-b /da-b"]);
    for (const c of ["/a/b", "/robots.txt", "/sitemap.xml", "/x.php"]) await seco(await m.abrir("www.links-b.test", c), c);
    await seco(await m.abrir("links-b.test", "/"), "sem www é outro endereço");
  });
}

test("404 com a cara da loja, sem indexar; destino torto no banco não vira redirecionamento", async () => {
  const m = mundo();
  for (const c of ["/nada", "/nada/fundo", "/torto", "/painel/x", "/pausada/kit-1"]) {
    const r = await m.abrir("loja-a.test", c);
    assert.equal(r.status, 404, c);
    assert.equal(r.headers.get("x-robots-tag"), "noindex");
    assert.match(await r.text(), /Loja A[\s\S]*<a href="\/">/);
  }
  assert.equal((await m.abrir("loja-a.test", `/${"a".repeat(400)}`)).status, 404);
});

test("página pausada não abre: vale o link de mesmo nome, ou o endereço antigo", async () => {
  const m = mundo();
  assert.equal((await m.abrir("loja-a.test", "/pausada")).status, 302);
  assert.equal((await m.abrir("loja-a.test", "/so-pausada")).headers.get("location"), "/vip");
});

test("fora da busca: página que a loja tirou; a de cima atende os filhos com a canônica deles", async () => {
  const m = mundo();
  const fora = await m.abrir("loja-a.test", "/fora");
  assert.equal(fora.headers.get("x-robots-tag"), "noindex");
  const html = await fora.text();
  assert.match(html, /content="noindex"/);
  assert.doesNotMatch(html, /canonical/);
  assert.match(await (await m.abrir("loja-a.test", "/produto/kit-1")).text(), /canonical" href="https:\/\/loja-a\.test\/produto\/kit-1"/);
});

test("a loja B nunca aparece no domínio da A, nem página, nem link", async () => {
  const m = mundo();
  for (const c of ["/so-da-b", "/da-b"]) {
    const r = await m.abrir("loja-a.test", c);
    assert.equal(r.status, 404, c);
    assert.doesNotMatch(await r.text(), /da B|Loja B/);
  }
  assert.equal(m.abertos.length, 0);
});

test("o par é o mesmo endereço: 308 para o principal, com caminho e query", async () => {
  const r = await mundo().abrir("www.loja-a.test", "/Velha%20Loja?a=1");
  assert.equal(r.status, 308);
  assert.equal(r.headers.get("location"), "https://loja-a.test/Velha%20Loja?a=1");
});

test("404 seco: host sem dono, páginas prontas desligadas (robots e mapa também) e o caminho interno na Girumo", async () => {
  await seco(await mundo().abrir("ninguem.test", "/"), "sem dono");
  for (const c of ["/", "/vip", "/promo", "/robots.txt", "/sitemap.xml"]) await seco(await mundo({ desligada: true }).abrir("loja-a.test", c), c);
  assert.equal((await mundo().abrir("www.girumo.com.br", "/vip")).status, 404);
});

test("robots e mapa são os da loja", async () => {
  const m = mundo();
  assert.match(await (await m.abrir("loja-a.test", "/robots.txt")).text(), /^User-Agent: \*\nAllow: \/\n[\s\S]*Sitemap: https:\/\/loja-a\.test\/sitemap\.xml\n$/);
  const mapa = await m.abrir("loja-a.test", "/sitemap.xml");
  assert.match(mapa.headers.get("content-type") ?? "", /^application\/xml/);
  assert.deepEqual([...(await mapa.text()).matchAll(/<loc>([^<]+)/g)].map((x) => x[1]), ["https://loja-a.test/", "https://loja-a.test/vip"]);
});

test("o ícone é o da loja; quem não tem imagem fica com o 404 dela, nunca com o da Girumo", async () => {
  const m = mundo();
  for (const c of ["/favicon.ico", "/apple-touch-icon.png"]) {
    const r = await m.abrir("loja-a.test", c);
    assert.deepEqual([r.status, r.headers.get("content-type")], [200, "image/png"], c);
    const semImagem = await m.abrir("www.loja-b.test", c);
    assert.equal(semImagem.status, 404, c);
    assert.match(await semImagem.text(), /Página não encontrada[\s\S]*Loja B/, c);
  }
  assert.match(await (await m.abrir("loja-a.test", "/vip")).text(), /<link rel="icon" href="\/favicon\.ico"><link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/);
});

test("banco fora: 503 que não fica guardado, sem o endereço no log", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const r = await mundo({ quebra: true }).abrir("loja-a.test", "/fulana@exemplo.com");
  assert.equal(r.status, 503);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /fulana/);
});

const enderecos = async (r: Response) => [...(await r.text()).matchAll(/<loc>([^<]+)(?:<\/loc>)(?:<lastmod>([^<]+))?/g)].map((x) => [x[1], x[2]]);

test("mapa: com a página de produto na busca, sai um endereço por produto, com a data, no lugar do caminho dela", async () => {
  const mapa = await mundo({ busca: ["/produto", "/vip"] }).abrir("loja-a.test", "/sitemap.xml");
  assert.deepEqual(await enderecos(mapa), [
    ["https://loja-a.test/", "2026-12-24T12:00:00.000Z"],
    ["https://loja-a.test/vip", undefined],
    ["https://loja-a.test/produto/kit-1", "2026-12-20T10:00:00.000Z"],
    ["https://loja-a.test/produto/kit-2", "2026-12-21T10:00:00.000Z"],
  ]);
});

test("mapa: página de produto fora da busca não lista produto; catálogo fora, só as páginas", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const o of [{ busca: ["/vip"] }, { busca: ["/produto", "/vip"], semCatalogo: true }]) {
    const r = await mundo(o).abrir("loja-a.test", "/sitemap.xml");
    assert.equal(r.status, 200);
    assert.deepEqual((await enderecos(r)).map(([u]) => u), ["https://loja-a.test/", "https://loja-a.test/vip"]);
  }
});

const AQUI = { cartao_abre: "aqui", mostrar_preco: true };
const doMapa = async (o: Mundo) => (await enderecos(await mundo(o).abrir("loja-a.test", "/sitemap.xml"))).map(([u, d]) => [u.replace("https://loja-a.test", ""), d]);

test("mapa: o catálogo com página por produto lista a dele e a de cada produto, com o dia da publicação", async () => {
  const dia = "2026-12-23T08:00:00.000Z";
  const catalogo = (conteudo: Record<string, unknown>, o: Mundo = {}) => doMapa({ busca: ["/catalogo"], catalogo: { ...AQUI, ...conteudo }, ...o });
  const raiz = ["/", "2026-12-24T12:00:00.000Z"];
  assert.deepEqual(await catalogo({}), [raiz, ["/catalogo", dia], ["/catalogo/kit-1", dia], ["/catalogo/kit-2", dia], ["/catalogo/kit-3", dia]]);
  // O que vai para a página de compra e o esgotado que a loja esconde não têm página aqui.
  assert.deepEqual(await catalogo({ na_compra: ["103"], sem_estoque: "esconder" }), [raiz, ["/catalogo", dia], ["/catalogo/kit-2", dia]]);
  for (const conteudo of [{ cartao_abre: "" }, { mostrar_preco: false }]) assert.deepEqual(await catalogo(conteudo), [raiz, ["/catalogo", dia]], JSON.stringify(conteudo));
  assert.deepEqual(await catalogo({}, { busca: ["/vip"] }), [raiz, ["/vip", undefined]], "o catálogo fora da busca leva os dele");
  // O conteúdo é lido como na página: grupo com produto torto não é grupo, e não toma o endereço do kit.
  assert.equal((await catalogo({ grupos: [{ titulo: "Kit 2", produtos: [7] }] })).length, 5);
  assert.equal((await catalogo({ grupos: [{ titulo: "Kit 2", produtos: ["103"] }] })).length, 4);
});

test("mapa: a página do produto sai no endereço mantido; o que tem página própria ali não sai de novo", async () => {
  const o: Mundo = { busca: ["/catalogo"], catalogo: AQUI, mantidos: { "/catalogo/lua": "/catalogo/kit-1", "/sol": "/catalogo/kit-2" }, debaixo: "/catalogo/kit-3" };
  const mapa = (await doMapa(o)).map(([c]) => c!);
  assert.deepEqual(mapa, ["/", "/catalogo", "/catalogo/lua", "/sol"]);
  // Tudo o que o mapa lista abre ali mesmo e pede para aparecer com aquele endereço.
  for (const caminho of mapa) {
    const r = await mundo(o).abrir("loja-a.test", caminho);
    assert.deepEqual([r.status, r.headers.get("x-robots-tag")], [200, null], caminho);
    assert.match(await r.text(), new RegExp(`canonical" href="https://loja-a\\.test${caminho}"`), caminho);
  }
});

test("mapa: sem os produtos ou sem a página do catálogo, só as páginas, e o motivo no log", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  for (const falta of [{ semProdutos: true }, { semAPagina: true }]) {
    assert.deepEqual((await doMapa({ busca: ["/catalogo"], catalogo: AQUI, ...falta })).map(([c]) => c), ["/", "/catalogo"], JSON.stringify(falta));
  }
  // Sem catálogo na busca, os produtos nem são lidos.
  assert.deepEqual((await doMapa({ busca: ["/vip"], semProdutos: true })).map(([c]) => c), ["/", "/vip"]);
  assert.deepEqual(log.mock.calls.map((c) => c.arguments[0]), Array(2).fill("[site] páginas de produto do sitemap não lidas"));
});

const COM_BLOG: Mundo = { blog: "no_ar", busca: ["/blog", "/blog/dois", "/blog/um", "/vip"] };

test("feed do blog: os artigos da busca, com o endereço inteiro, e o blog como ele se apresenta nela", async () => {
  const r = await mundo(COM_BLOG).abrir("loja-a.test", "/blog/feed.xml?utm_source=x");
  assert.deepEqual([r.status, r.headers.get("content-type"), r.headers.get("x-robots-tag")], [200, "application/atom+xml; charset=utf-8", null]);
  const xml = await r.text();
  assert.match(xml, /<title>Blog da vitrine<\/title>\n<subtitle>Guias de Loja A<\/subtitle>\n<link rel="self" href="https:\/\/loja-a\.test\/blog\/feed\.xml"\/>/);
  assert.deepEqual([...xml.matchAll(/<id>([^<]+)/g)].map((m) => m[1]), ["https://loja-a.test/blog", "https://loja-a.test/blog/dois", "https://loja-a.test/blog/um"]);
  assert.match(xml, /<\/id>\n<updated>2026-11-20T09:00:00\.000Z<\/updated>\n<author>/, "o que está fora da busca não conta");
});

test("feed do blog: só o da página que está no ar; banco fora é 503, e não um feed vazio", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const [o, caminho] of [[{}, "/blog/feed.xml"], [{ blog: "pausada" }, "/blog/feed.xml"], [COM_BLOG, "/feed.xml"], [COM_BLOG, "/vip/feed.xml"], [COM_BLOG, "/blog/um/feed.xml"]] as [Mundo, string][]) {
    const r = await mundo(o).abrir("loja-a.test", caminho);
    assert.equal(r.status, 404, caminho);
    assert.match(await r.text(), /Página não encontrada[\s\S]*Loja A/, caminho);
  }
  assert.equal((await mundo({ ...COM_BLOG, semBlog: true }).abrir("loja-a.test", "/blog/feed.xml")).status, 503);
});

test("a chave dos avisos abre no domínio da loja dona dela, sem mais nada no texto; a de outra loja, em lugar nenhum", async () => {
  const m = mundo();
  const doA = await m.abrir("loja-a.test", `/${chaveDosAvisos(A)}.txt`);
  assert.deepEqual([doA.status, doA.headers.get("content-type"), await doA.text()], [200, "text/plain; charset=utf-8", chaveDosAvisos(A)]);
  assert.equal(await (await m.abrir("www.loja-b.test", `/${chaveDosAvisos(B)}.txt`)).text(), chaveDosAvisos(B));
  const daB = await m.abrir("loja-a.test", `/${chaveDosAvisos(B)}.txt`);
  assert.equal(daB.status, 404);
  assert.match(await daB.text(), /Página não encontrada[\s\S]*Loja A/);
  await seco(await m.abrir("www.links-b.test", `/${chaveDosAvisos(B)}.txt`), "domínio de links");
  await seco(await mundo({ desligada: true }).abrir("loja-a.test", `/${chaveDosAvisos(A)}.txt`), "páginas prontas desligadas");
  assert.equal((await m.abrir("www.girumo.com.br", `/${chaveDosAvisos(A)}.txt`)).status, 404);
});

test("o topo da lista e de cada artigo diz onde está o feed; o das outras páginas não", async () => {
  const m = mundo(COM_BLOG);
  const link = async (caminho: string) => /<link rel="alternate"[^>]*>/.exec(await (await m.abrir("loja-a.test", caminho)).text())?.[0];
  for (const caminho of ["/blog", "/blog/um"]) assert.equal(await link(caminho), '<link rel="alternate" type="application/atom+xml" href="/blog/feed.xml">', caminho);
  for (const caminho of ["/", "/vip"]) assert.equal(await link(caminho), undefined, caminho);
  assert.doesNotMatch(await (await mundo({ blog: "pausada" }).abrir("loja-a.test", "/blog/um")).text(), /rel="alternate"/, "sem o blog no ar não há feed");
});

test("mapa: o artigo leva o dia em que o texto mudou, e a lista, o da última publicação do blog; sem os artigos, os da publicação", async (t) => {
  t.mock.method(console, "error", () => {});
  const dias = async (o: Mundo) => Object.fromEntries((await enderecos(await mundo(o).abrir("loja-a.test", "/sitemap.xml"))).map(([u, d]) => [u.replace("https://loja-a.test", ""), d]));
  assert.deepEqual(await dias(COM_BLOG), {
    "/": "2026-12-24T12:00:00.000Z", "/blog": "2026-11-22T09:00:00.000Z", "/blog/dois": "2026-11-20T09:00:00.000Z", "/blog/um": "2026-10-31T15:00:00.000Z", "/vip": undefined,
  });
  assert.equal((await dias({ ...COM_BLOG, semBlog: true }))["/blog/um"], "2026-11-22T09:00:00.000Z");
});

test("produto no domínio do site: indexável com a canônica dele; fora do catálogo, noindex", async () => {
  const r = await mundo().abrir("loja-a.test", "/produto/kit-1");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-robots-tag"), null, "esgotado continua na busca");
  assert.match(await r.text(), /canonical" href="https:\/\/loja-a\.test\/produto\/kit-1"/);
  const saiu = await mundo({ saiu: true }).abrir("loja-a.test", "/produto/kit-1");
  assert.equal(saiu.headers.get("x-robots-tag"), "noindex");
  assert.match(await saiu.text(), /content="noindex"/);
});

test("a página que o site da frente pode guardar é a mesma para qualquer visita, menos o nonce", async () => {
  const semNonce = async (r: Response) => (await r.text()).replaceAll(/'nonce-([^']+)'/.exec(csp(r))![1], "N");
  const m = mundo();
  for (const caminho of ["/vip", "/produto/kit-1"]) {
    const primeira = await m.abrir("loja-a.test", caminho);
    assert.equal(primeira.headers.get("x-girumo-copia"), "60", caminho);
    const html = await semNonce(primeira);
    assert.match(html, /123456789012345/, "o Pixel está na página");
    for (const [query, cabecalhos] of [
      ["?utm_source=x&fbclid=1", {}], ["?gsem=1&gv=1", { cookie: "_gj=1; _gjc=2.1; _fbp=fb.1.1.1" }], ["", { "user-agent": "Googlebot/2.1", "sec-gpc": "1", "x-forwarded-for": "203.0.113.7" }],
    ] as [string, Record<string, string>][]) {
      assert.equal(await semNonce(await m.abrir("loja-a.test", `${caminho}${query}`, cabecalhos)), html, `${caminho}${query}`);
    }
  }
  const mantida = await mundo({ mantidos: { "/comprar/kit-exemplo": "/produto/kit-1" } }).abrir("loja-a.test", "/comprar/kit-exemplo");
  assert.equal(mantida.headers.get("x-girumo-copia"), "60", "a do endereço mantido também");
});

test("com aviso de cookies ou teste A/B a página muda com a visita: sem cópia; nem a de 404, de link, de produto que não existe ou de endereço antigo", async () => {
  const copia = async (o: Mundo, caminho: string) => (await mundo(o).abrir("loja-a.test", caminho)).headers.get("x-girumo-copia");
  assert.equal(await copia({ aviso: true }, "/vip"), null);
  assert.equal(await copia({ avisoPerdido: true }, "/vip"), null, "sem saber se há aviso, a página de um não é a de todos");
  assert.equal(await copia({ teste: { id: "aaaaaaaa-0000-4000-8000-000000000002", field: "titulo", options: ["Um", "Outro"] } }, "/vip"), null);
  for (const caminho of ["/nada", "/pausada", "/promo", "/index.php", "/produto/kit-9", "/produto", "/robots.txt", "/favicon.ico"]) assert.equal(await copia({}, caminho), null, caminho);
});

test("leitura que falhou: a página abre e diz que saiu pela metade, sem virar cópia", async (t) => {
  t.mock.method(console, "error", () => undefined);
  for (const [caminho, semLer] of [["/vip", "medidor"], ["/produto/kit-1", "itens"], ["/produto/kit-1", "medidor"]] as const) {
    const r = await mundo({ semLer }).abrir("loja-a.test", caminho);
    assert.deepEqual([r.status, r.headers.get("x-girumo-incompleta"), r.headers.get("x-girumo-copia")], [200, "1", null], `${caminho} sem ${semLer}`);
  }
  for (const o of [{}, { avisoPerdido: true }, { aviso: true }]) assert.equal((await mundo(o).abrir("loja-a.test", "/produto/kit-1")).headers.get("x-girumo-incompleta"), null);
});

test("endereço mantido no domínio do site: 200 e indexável com a canônica dele, no mapa, e o de dentro leva a ele", async () => {
  const m = mundo({ busca: ["/produto"], mantidos: { "/comprar/kit-exemplo": "/produto/kit-1" } });
  const r = await m.abrir("loja-a.test", "/comprar/kit-exemplo?utm_source=x");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-robots-tag"), null);
  assert.match(await r.text(), /canonical" href="https:\/\/loja-a\.test\/comprar\/kit-exemplo"/);
  const de = await m.abrir("loja-a.test", "/produto/kit-1?a=1");
  assert.deepEqual([de.status, de.headers.get("location"), de.headers.get("x-robots-tag")], [301, "/comprar/kit-exemplo?a=1", null]);
  assert.deepEqual((await enderecos(await m.abrir("loja-a.test", "/sitemap.xml"))).map(([u]) => u), [
    "https://loja-a.test/", "https://loja-a.test/comprar/kit-exemplo", "https://loja-a.test/produto/kit-2",
  ]);
});

test("mantido de um pedaço só vence o link de campanha de mesmo nome; sem produto por trás, o mapa não o repete", async () => {
  const m = mundo({ mantidos: { "/pausada-nao": "/produto/kit-2", "/da-loja": "/produto/kit-1" } });
  LINKS["da-loja"] = A;
  assert.equal((await m.abrir("loja-a.test", "/da-loja")).status, 200);
  assert.deepEqual(m.abertos, []);
  assert.equal((await mundo().abrir("loja-a.test", "/da-loja")).status, 302, "sem o mantido é a campanha");
  delete LINKS["da-loja"];

  const troca = await mundo({ busca: ["/produto"], mantidos: { "/produto/kit-2": "/produto/kit-1" } }).abrir("loja-a.test", "/sitemap.xml");
  assert.deepEqual((await enderecos(troca)).map(([u]) => u), ["https://loja-a.test/", "https://loja-a.test/produto/kit-2"]);
});
