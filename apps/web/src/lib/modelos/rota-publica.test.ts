import assert from "node:assert/strict";
import { test } from "node:test";

import type { PaginaLida } from "./leitura";
import { modeloInicio } from "./inicio";
import { slugDaCategoria } from "./caminho";
import { responderSite, type DepsDoSite } from "./rota-publica";
import { lerVitrine } from "@/lib/stores/store-products";
import { marcaDaLoja } from "@/lib/stores/jornada-sites";
import { problemasDoHtml } from "./teste/conferir";
import { modeloAtendimento } from "./atendimento";
import { modeloArtigo } from "./blog/artigo";
import { modeloBlog } from "./blog/lista";
import { modeloCatalogo } from "./catalogo";
import { modeloDaSacola } from "./teste/modelo-da-sacola";
import { modeloDeTeste } from "./teste/modelo-de-teste";
import { modeloProduto } from "./produto";
import type { ArtigoNaLista, Conteudo, LojaNoAr, Modelo, ProdutoNaPagina } from "./tipos";

const CATEGORIAS: Modelo = {
  ...modeloDeTeste,
  filhos: "categoria",
  resolverFilho: (c, conhecidas) =>
    !conhecidas.includes(c.filho!) ? "nao_existe"
      : c.produtos.some((p) => slugDaCategoria(p.categoria ?? "") === c.filho) ? { titulo: "Conjuntos", descricao: "Conjuntos no atacado" }
        : "vazio",
  corpo: (c) => `<main data-caminho="${c.caminho}">${c.produtos.map((p) => `<b>${p.nome}</b>`).join("")}</main>`,
};

/** Vende pela sacola e ainda lê o catálogo inteiro, como o Início. */
const INTEIRO: Modelo = {
  ...modeloDaSacola,
  catalogoInteiro: true,
  corpo: (c) => c.produtos.map((p) => `<i>${p.nome}</i>`).join(""),
};

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const NONCE = "bm9uY2UtZG8tdGVzdGUtMTIz";
const CAMPANHA = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";

function pagina(modelo = "grupo-vip", titulo = "Moda na {loja}"): PaginaLida {
  return {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    modelo,
    publicada: { conteudo: { titulo, botao: { tipo: "grupo", campanha: CAMPANHA } }, escondidas: [], versaoDoModelo: 1 },
    busca: { titulo: "Atacado", descricao: "Peças", imagem: "abc", indexar: true },
    grupos: { [CAMPANHA]: "vip-da-loja" },
  };
}

const CUSTO = 41.37;
const PRODUTOS = ["101", "102"].map((sku) => ({
  sku, produto: "1", nome: `Produto ${sku}`, slug: `p-${sku}`, preco: 100, precoPromocional: null, temEstoque: sku === "101", fotos: [], categoria: null, vitrine: lerVitrine({}), custo: CUSTO,
}));
const ITENS = PRODUTOS.map((p) => ({
  sku: p.sku, nome: p.nome, foto: null, preco: 100, precoPromocional: null, estoque: p.temEstoque ? 3 : 0, checkoutHost: "pagar.loja-exemplo.com.br", checkoutToken: `TOKEN00${p.sku}`,
  peso: null, altura: null, largura: null, comprimento: null, custo: CUSTO,
}));

type Cenario = {
  paginas?: Record<string, PaginaLida>; pausadas?: string[]; redirecionamentos?: Record<string, string>; mantidos?: Record<string, string>;
  desligada?: boolean; quebra?: keyof DepsDoSite; catalogo?: ProdutoNaPagina[]; chatsNoAr?: Record<string, string[]>;
  aviso?: number; rastreio?: { pixel: string | null; ga4: string | null };
  /** O catálogo por slug (página de produto). */
  porSlug?: Record<string, { skus: ProdutoNaPagina[]; saiuDoCatalogo: boolean }>;
  parecidos?: ProdutoNaPagina[]; modeloDeProduto?: Modelo; artigos?: ArtigoNaLista[]; loja?: LojaNoAr;
};

/** Loja A: `/s/loja-a` e links.loja-a.test. Loja B: `/s/loja-b` e links.loja-b.test, sem página nenhuma. */
function cenario(o: Cenario = {}) {
  const pedidos: string[] = [];
  const paginas = o.paginas ?? { "/vip": pagina(), "/produto": pagina("produto") };
  const com = <T>(nome: keyof DepsDoSite, f: (...a: string[]) => T) => async (...a: string[]): Promise<T> => {
    pedidos.push(`${nome}:${a.join(":")}`);
    if (o.quebra === nome) throw new Error("banco fora");
    return f(...a);
  };
  const deps: DepsDoSite = {
    lojaDoEndereco: com("lojaDoEndereco", (e) => ({ "loja-a": A, "loja-b": B, "endereco-velho": A })[e] ?? null),
    donoDoHost: (host) => com("donoDoHost", (h) => ({ "links.loja-a.test": A, "links.loja-b.test": B })[h] ?? null)(host),
    ajustes: com("ajustes", (t) =>
      o.desligada ? null : { endereco: t === A ? "loja-a" : "loja-b", marca: { nome: t === A ? "Loja A" : "Loja B" }, rastreio: o.rastreio ?? { pixel: null, ga4: null } }),
    pagina: com("pagina", (t, c) => (t === A ? (paginas[c] ?? null) : null)),
    mapa: com("mapa", (t) => ({
      paginas: t === A ? Object.fromEntries([...Object.keys(paginas).map((c) => [c, "no_ar"]), ...(o.pausadas ?? []).map((c) => [c, "pausada"])]) : {},
      redirecionamentos: t === A ? (o.redirecionamentos ?? {}) : {},
      ...(t === A && o.mantidos ? { mantidos: o.mantidos } : {}),
      modelos: t === A ? Object.fromEntries(Object.entries(paginas).map(([c, p]) => [c, p.modelo])) : {},
    })),
    medidor: com("medidor", () => ({ chave: "gs_0123456789abcdef" })),
    blog: com("blog", (t) => ({
      artigos: t === A ? (o.artigos ?? []) : [],
      moldura: t === A ? { conteudo: { barra_titulo: "Barra da {loja}", barra_botao: "Falar", contato: { tipo: "grupo", campanha: CAMPANHA } }, escondidas: [] } : null,
      grupos: { [CAMPANHA]: "vip-do-blog" },
    })),
    aviso: async () => (o.aviso ? { versao: o.aviso } : null),
    loja: com("loja", (t) => (t === A ? (o.loja ?? null) : null)),
    chats: async (tenantId, ids) => {
      pedidos.push(`chats:${tenantId}:${ids.join(",")}`);
      if (o.quebra === "chats") throw new Error("falhou");
      return ids.filter((id) => o.chatsNoAr?.[tenantId]?.includes(id));
    },
    produtos: async (tenantId, skus) => {
      pedidos.push(`produtos:${tenantId}:${skus.join(",")}`);
      if (o.quebra === "produtos") throw new Error("falhou o sku-1");
      return o.catalogo ?? PRODUTOS.filter((p) => tenantId === A && skus.includes(p.sku));
    },
    catalogo: async (tenantId) => {
      pedidos.push(`catalogo:${tenantId}`);
      if (o.quebra === "catalogo") throw new Error("falhou o sku-1");
      return tenantId === A ? { produtos: o.catalogo ?? [], categorias: ["conjuntos", "vazia"] } : { produtos: [], categorias: [] };
    },
    itens: async (tenantId, skus) => {
      pedidos.push(`itens:${tenantId}:${skus.join(",")}`);
      return ITENS.filter((i) => tenantId === A && skus.includes(i.sku));
    },
    produtoPorSlug: async (tenantId, slug) => {
      pedidos.push(`produtoPorSlug:${tenantId}:${slug}`);
      if (o.quebra === "produtoPorSlug") throw new Error("falhou");
      const porSlug: Record<string, { skus: ProdutoNaPagina[]; saiuDoCatalogo: boolean }> = o.porSlug ?? { "kit-1": { skus: PRODUTOS.map((p) => ({ ...p, slug: "kit-1" })), saiuDoCatalogo: false } };
      return tenantId === A && Object.hasOwn(porSlug, slug) ? porSlug[slug] : null;
    },
    parecidos: async (tenantId, categoria, slug) => {
      pedidos.push(`parecidos:${tenantId}:${categoria}:${slug}`);
      if (o.quebra === "parecidos") throw new Error("falhou");
      return tenantId === A ? (o.parecidos ?? []) : [];
    },
    hostsDaLoja: async () => [],
    brinde: async () => null,
    modelo: (id) =>
      id === "catalogo" ? { modelo: CATEGORIAS }
      : id === "catalogo-real" ? { modelo: modeloCatalogo }
      : id === "loja" ? { modelo: modeloDaSacola }
      : id === "inicio" ? { modelo: INTEIRO }
      : id === "atendimento" ? { modelo: modeloAtendimento }
      : id === "artigo" ? { modelo: modeloArtigo }
      : id === "blog" ? { modelo: modeloBlog }
      : id === "grupo-vip" ? { modelo: modeloDeTeste }
      : id === "produto" ? { modelo: o.modeloDeProduto ?? { ...modeloDeTeste, filhos: "produto" } }
      : null,
  };
  const abrir = (caminho: string, host = "www.girumo.com.br", cookie?: string) => {
    const url = new URL(caminho, "https://interno.test");
    // Como o Next: `params` chega decodificado, `req.url` não. No domínio de lojista, `req.url` ainda é o que a pessoa digitou.
    const segmentos = url.pathname.split("/").slice(2).map(decodeURIComponent);
    if (segmentos[0] === "_dominio" && host !== "www.girumo.com.br") url.pathname = url.pathname.replace("/_dominio", "");
    return responderSite(new Request(url, { headers: { host, "x-nonce": NONCE, ...(cookie ? { cookie } : {}) } }), segmentos, deps);
  };
  return { abrir, pedidos, deps };
}

async function seco(r: Response, nome = "") {
  assert.equal(r.status, 404, nome);
  assert.equal(await r.text(), "Página não encontrada.", nome);
  assert.match(r.headers.get("content-type") ?? "", /^text\/plain/, nome);
  assert.equal(r.headers.get("x-robots-tag"), "noindex", nome);
  assert.equal(r.headers.get("cache-control"), "private, no-store", nome);
}

test("a página abre no endereço da Girumo, com nonce, noindex e fora de cache compartilhado", async () => {
  const r = await cenario().abrir("/s/loja-a/vip?utm_source=x");
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-robots-tag"), "noindex");
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  assert.equal(r.headers.get("content-security-policy"), null, "a CSP é do middleware: aqui sairiam duas");
  assert.match(html, /Moda na Loja A/);
  assert.match(html, /<title>Atacado<\/title>/);
  // A loja pediu para indexar, mas em girumo.com.br é sempre noindex.
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /href="\/r\/vip-da-loja"/);
  assert.match(html, /data-girumo="gs_0123456789abcdef"/);
  assert.deepEqual(problemasDoHtml(html), []);
});

test("no domínio de links, a página é a da loja dona do host", async () => {
  const { abrir } = cenario();
  const r = await abrir("/s/_dominio/vip", "links.loja-a.test");
  assert.equal(r.status, 200);
  await seco(await abrir("/s/_dominio/vip", "links.ninguem.test"), "host sem dono");
  await seco(await abrir("/s/_dominio/vip"), "caminho interno digitado na Girumo");
  await seco(await abrir("/s/_dominio", "links.loja-a.test"), "sem caminho");
  // B é dona do host dela: a página de A não aparece lá.
  const naB = await abrir("/s/_dominio/vip", "links.loja-b.test");
  assert.equal(naB.status, 404);
  assert.equal((await naB.text()).includes("Loja A"), false);
});

test("a rota chamada direto num domínio de loja, sem passar pelo middleware, não serve outra loja", async () => {
  await seco(await cenario().abrir("/s/loja-b/vip", "links.loja-a.test"));
  await seco(await cenario().abrir("/s/loja-a/vip", "links.loja-a.test"));
});

test("404 seco: loja que não existe, loja desligada, endereço que a loja largou e página pausada", async () => {
  const c = cenario();
  await seco(await c.abrir("/s/loja-que-nao-existe/vip"), "não existe");
  await seco(await c.abrir("/s/Loja_A/vip"), "formato");
  assert.equal(c.pedidos.some((p) => p.includes("Loja_A")), false, "endereço torto não vira chave de cache");
  await seco(await c.abrir("/s/endereco-velho/vip"), "largou");
  await seco(await cenario({ desligada: true }).abrir("/s/loja-a/vip"), "desligada");
  await seco(await cenario({ desligada: true }).abrir("/s/_dominio/vip", "links.loja-a.test"), "desligada no domínio");
  await seco(await cenario({ paginas: {}, pausadas: ["/vip"], redirecionamentos: { "/vip": "/outra" } }).abrir("/s/loja-a/vip"), "pausada");
});

test("loja no ar, caminho que não existe: 404 com a cara da loja, e o botão de início só se houver início", async () => {
  const r = await cenario().abrir("/s/loja-a/nada");
  const html = await r.text();
  assert.equal(r.status, 404);
  assert.match(html, /Loja A/);
  assert.equal(html.includes("<a "), false);
  assert.deepEqual(problemasDoHtml(html), []);
  const comInicio = await cenario({ paginas: { "/": pagina() } }).abrir("/s/loja-a/nada");
  assert.match(await comInicio.text(), /<a href="\/s\/loja-a">/);
});

test("a página inicial é o caminho / da loja", async () => {
  assert.equal((await cenario({ paginas: { "/": pagina() } }).abrir("/s/loja-a")).status, 200);
});

test("página com filhos atende <caminho>/<slug>; sem filhos, não; a do caminho inteiro ganha", async () => {
  assert.equal((await cenario().abrir("/s/loja-a/produto/kit-1")).status, 200);
  assert.equal((await cenario().abrir("/s/loja-a/vip/kit-1")).status, 404);
  assert.equal((await cenario().abrir("/s/loja-a/produto/kit-1/mais")).status, 404);
  const propria = await cenario({ paginas: { "/produto": pagina("produto"), "/produto/kit-1": pagina("grupo-vip", "Só dela") } }).abrir("/s/loja-a/produto/kit-1");
  assert.match(await propria.text(), /Só dela/);
});

test("produto que mudou de slug: o endereço velho leva ao novo, mesmo com a página que atende todos no ar", async () => {
  const porSlug = { novo: { skus: PRODUTOS.map((p) => ({ ...p, slug: "novo" })), saiuDoCatalogo: false } };
  const c = cenario({ redirecionamentos: { "/produto/velho": "/produto/novo" }, porSlug });
  assert.equal((await c.abrir("/s/loja-a/produto/velho")).headers.get("location"), "/s/loja-a/produto/novo");
  assert.equal((await c.abrir("/s/loja-a/produto/novo")).status, 200);
});

test("pausada continua fora do ar mesmo embaixo de uma página com filhos, e a de cima pausada leva os filhos junto", async () => {
  await seco(await cenario({ pausadas: ["/produto/kit-1"] }).abrir("/s/loja-a/produto/kit-1"));
  await seco(await cenario({ paginas: {}, pausadas: ["/produto"] }).abrir("/s/loja-a/produto/kit-1"));
});

test("{loja} também vira o nome no título e na descrição da busca", async () => {
  const p = pagina();
  p.busca = { titulo: "Atacado {loja}", descricao: "Na {loja}" };
  const html = await (await cenario({ paginas: { "/vip": p } }).abrir("/s/loja-a/vip")).text();
  assert.match(html, /<title>Atacado Loja A<\/title>/);
  assert.match(html, /name="description" content="Na Loja A"/);
});

test("sem título e descrição escritos pela loja, a busca sai do conteúdo da página", async () => {
  const p = pagina();
  p.busca = {};
  const html = await (await cenario({ paginas: { "/vip": p } }).abrir("/s/loja-a/vip")).text();
  assert.match(html, /<title>Moda na Loja A<\/title>/);
});

test("endereço antigo: 301 com o prefixo de onde a visita está, e a query junto", async () => {
  const c = cenario({ redirecionamentos: { "/Antigo.html": "/vip", "/promo%C3%A7%C3%A3o": "/vip", "/a%2520b": "/vip", "/ruim": "//exemplo.com", "/ruim2": "https://exemplo.com" } });
  const naGirumo = await c.abrir("/s/loja-a/Antigo.html?utm_source=x");
  assert.equal(naGirumo.status, 301);
  assert.equal(naGirumo.headers.get("location"), "/s/loja-a/vip?utm_source=x");
  assert.equal(naGirumo.headers.get("cache-control"), "no-store");
  assert.equal((await c.abrir("/s/_dominio/Antigo.html", "links.loja-a.test")).headers.get("location"), "/s/vip");
  assert.equal((await c.abrir("/s/loja-a/promo%C3%A7%C3%A3o")).headers.get("location"), "/s/loja-a/vip");
  // Letra por letra, como veio na URL (contrato do M1): nada é decodificado duas vezes.
  assert.equal((await c.abrir("/s/loja-a/a%2520b")).status, 301);
  assert.equal((await c.abrir("/s/loja-a/a%20b")).status, 404);
  for (const ruim of ["/ruim", "/ruim2"]) {
    const r = await c.abrir(`/s/loja-a${ruim}`);
    assert.equal(r.status, 404, ruim);
    assert.equal(r.headers.get("location"), null, ruim);
  }
});

test("caminho torto: 404, sem ir para lugar nenhum; comprido demais nem consulta o banco", async () => {
  for (const ruim of ["/s/loja-a/%2F%2Fexemplo.com", "/s/loja-a/a%5Cb", "/s/loja-a/%00", "/s/loja-a/vip%2Fx"]) {
    const c = cenario();
    const r = await c.abrir(ruim);
    assert.equal(r.status, 404, ruim);
    assert.equal(r.headers.get("location"), null, ruim);
    assert.deepEqual(c.pedidos.filter((p) => p.startsWith("pagina:") && !p.endsWith(":/")), [], ruim);
  }
  const c = cenario();
  await seco(await c.abrir(`/s/loja-a/${"a".repeat(301)}`));
  assert.deepEqual(c.pedidos, []);
});

test("caminho inventado não vira leitura nem chave de cache: só o mapa da loja decide", async () => {
  const c = cenario();
  for (const p of ["/inv/abc", "/fulano%40mail.com", "/constructor", "/__proto__"]) assert.equal((await c.abrir(`/s/loja-a${p}`)).status, 404, p);
  assert.deepEqual([...new Set(c.pedidos)], ["lojaDoEndereco:loja-a", `ajustes:${A}`, `mapa:${A}`]);
});

test("banco fora: 503 sem cache e sem detalhe; medidor fora não derruba a página", async () => {
  const erro = console.error;
  const logs: string[] = [];
  console.error = (...a: unknown[]) => void logs.push(a.join(" "));
  try {
    for (const quebra of ["lojaDoEndereco", "ajustes", "mapa", "pagina"] as const) {
      const r = await cenario({ quebra }).abrir("/s/loja-a/vip?tel=5511900000000");
      assert.equal(r.status, 503, quebra);
      assert.equal(r.headers.get("cache-control"), "no-store", quebra);
      assert.equal((await r.text()).includes("banco"), false);
    }
    const r = await cenario({ quebra: "medidor" }).abrir("/s/loja-a/vip");
    assert.equal(r.status, 200);
    assert.equal((await r.text()).includes("t.js"), false);
  } finally {
    console.error = erro;
  }
  assert.equal(logs.join().includes("5511900000000"), false);
});

test("modelo que este código não conhece: 503, e não um 404 que tiraria a página da busca", async () => {
  const erro = console.error;
  console.error = () => {};
  try {
    assert.equal((await cenario({ paginas: { "/vip": pagina("quiz") } }).abrir("/s/loja-a/vip")).status, 503);
  } finally {
    console.error = erro;
  }
});

test("aviso de cookies: sem 'pode' o Pixel e o GA4 nascem negados; com 'pode' desta loja, não", async () => {
  const rastreio = { pixel: "123456789012345", ga4: "G-ABC123DEF4" };
  const abrir = async (aviso: number | undefined, cookie?: string) =>
    (await cenario({ aviso, rastreio }).abrir("/s/loja-a/vip", undefined, cookie)).text();
  const pode = `_gjc_${marcaDaLoja(A)}=1.2.t0abcd`;

  const sem = await abrir(undefined);
  assert.doesNotMatch(sem, /consent|gtag=/);
  assert.equal(await abrir(undefined, pode), sem, "sem aviso, o cookie não muda nada");

  const negada = await abrir(2);
  assert.ok(negada.includes('window.fbq("consent","revoke");window.fbq("set"'));
  assert.ok(negada.includes('gt("consent","default"'));
  assert.ok(negada.includes("/j/t.js"));
  for (const outro of [`_gjc_${marcaDaLoja(B)}=1.2`, `_gjc_${marcaDaLoja(A)}=1.1`]) assert.equal(await abrir(2, outro), negada, outro);

  const dada = await abrir(2, pode);
  assert.doesNotMatch(dada, /"consent"/);
  assert.ok(dada.includes("gt=w.gtag=function"));
});

const PRODUTO: ProdutoNaPagina = {
  sku: "sku-1", produto: "p1", nome: "Vestido Lua", slug: "vestido-lua", preco: 50, precoPromocional: null,
  temEstoque: true, fotos: [], categoria: null,
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
};
const comProdutos = () => {
  const p = pagina();
  p.publicada.conteudo.produtos = ["sku-1", "sku-2", "sku-1"];
  return { "/vip": p };
};

test("os produtos da página vêm do catálogo da loja, pedidos pelos SKUs do conteúdo", async () => {
  const c = cenario({ paginas: comProdutos(), catalogo: [PRODUTO] });
  assert.match(await (await c.abrir("/s/loja-a/vip")).text(), /Vestido Lua/);
  assert.deepEqual(c.pedidos.filter((p) => p.startsWith("produtos:")), [`produtos:${A}:sku-1,sku-2`]);
});

test("página sem produtos não consulta o catálogo", async () => {
  const c = cenario();
  assert.equal((await c.abrir("/s/loja-a/vip")).status, 200);
  assert.equal(c.pedidos.some((p) => p.startsWith("produtos:")), false);
});

test("catálogo fora: a página abre sem produtos e o log não leva SKU nem erro", async (t) => {
  const log: unknown[][] = [];
  t.mock.method(console, "error", (...a: unknown[]) => void log.push(a));
  const r = await cenario({ paginas: comProdutos(), quebra: "produtos" }).abrir("/s/loja-a/vip");
  assert.equal(r.status, 200);
  assert.deepEqual(log, [["[site] produtos da página não lidos"]]);
});

const CHAT = "gw_abcdefgh23456789";
const comChat = () => ({
  "/vip": { ...pagina("atendimento"), publicada: { conteudo: { ...modeloAtendimento.exemplo, chat: CHAT }, escondidas: [], versaoDoModelo: 1 } },
});

test("o chat da página só é desenhado quando está no ar na própria loja", async () => {
  const noAr = cenario({ paginas: comChat(), chatsNoAr: { [A]: [CHAT] } });
  const html = await (await noAr.abrir("/s/loja-a/vip")).text();
  assert.match(html, new RegExp(`data-chat="${CHAT}" data-src="/chat/w\\.js"`));
  assert.deepEqual(noAr.pedidos.filter((p) => p.startsWith("chats:")), [`chats:${A}:${CHAT}`]);
  // O mesmo id no ar, mas em outra loja: não desenha.
  const deOutra = await (await cenario({ paginas: comChat(), chatsNoAr: { [B]: [CHAT] } }).abrir("/s/loja-a/vip")).text();
  assert.equal(deOutra.includes(CHAT), false);
});

test("leitura do chat falhou: a página abre com o botão de WhatsApp, sem o chat", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const r = await cenario({ paginas: comChat(), quebra: "chats" }).abrir("/s/loja-a/vip");
  assert.equal(r.status, 200);
  assert.equal((await r.text()).includes(CHAT), false);
});

test("página sem campo de chat não consulta chat nenhum", async () => {
  const c = cenario();
  await c.abrir("/s/loja-a/vip");
  assert.equal(c.pedidos.some((p) => p.startsWith("chats:")), false);
});

const DO_CATALOGO: Cenario = { paginas: { "/catalogo": pagina("catalogo") }, catalogo: [{ ...PRODUTO, categoria: "Conjuntos" }] };

test("catálogo: a geral e a de categoria saem da mesma linha, cada uma com título, descrição e canônica", async () => {
  const c = cenario(DO_CATALOGO);
  const geral = await (await c.abrir("/s/loja-a/catalogo?utm_source=x")).text();
  assert.match(geral, /<title>Atacado<\/title>/);
  assert.match(geral, /name="description" content="Peças"/);
  assert.match(geral, /rel="canonical" href="https:\/\/www\.girumo\.com\.br\/s\/loja-a\/catalogo"/);
  assert.match(geral, /data-caminho="\/catalogo"/);
  const r = await c.abrir("/s/loja-a/catalogo/conjuntos");
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-robots-tag"), "noindex");
  assert.match(html, /<title>Conjuntos · Atacado<\/title>/);
  assert.match(html, /name="description" content="Conjuntos no atacado"/);
  assert.match(html, /rel="canonical" href="https:\/\/www\.girumo\.com\.br\/s\/loja-a\/catalogo\/conjuntos"/);
  assert.match(html, /data-caminho="\/catalogo"/);
  assert.match(html, /Vestido Lua/);
  assert.equal(c.pedidos.some((p) => p.startsWith("produtos:")), false, "a página de categorias lê o catálogo, não SKUs");
});

test("catálogo no domínio de links: canônica no host da loja", async () => {
  const html = await (await cenario(DO_CATALOGO).abrir("/s/_dominio/catalogo/conjuntos", "links.loja-a.test")).text();
  assert.match(html, /rel="canonical" href="https:\/\/links\.loja-a\.test\/s\/catalogo\/conjuntos"/);
});

test("categoria inventada: 404 da loja; categoria que ficou vazia: leva à geral, com a query", async () => {
  const c = cenario(DO_CATALOGO);
  const inventada = await c.abrir("/s/loja-a/catalogo/nada");
  assert.equal(inventada.status, 404);
  assert.match(await inventada.text(), /Loja A/);
  const vazia = await c.abrir("/s/loja-a/catalogo/vazia?utm_source=x");
  assert.equal(vazia.status, 302);
  assert.equal(vazia.headers.get("location"), "/s/loja-a/catalogo?utm_source=x");
  assert.equal(vazia.headers.get("cache-control"), "no-store");
  assert.equal((await c.abrir("/s/_dominio/catalogo/vazia", "links.loja-a.test")).headers.get("location"), "/s/catalogo");
});

/** O catálogo de verdade, com uma página para cada produto. */
const comPaginaPorProduto = (conteudo: Conteudo = {}, o: Cenario = {}) => {
  const p = pagina("catalogo-real");
  p.publicada = { conteudo: { ...modeloCatalogo.exemplo, cartao_abre: "aqui", ...conteudo }, escondidas: [], versaoDoModelo: modeloCatalogo.versao };
  const catalogo = [{ ...PRODUTO, categoria: "Conjuntos", fotos: [{ url: "https://fotos.loja-exemplo.com.br/lua.jpg", alt: "" }] }, { ...PRODUTO, sku: "sku-2", produto: "p2", nome: "Saia Sol", slug: "saia-sol", temEstoque: false }];
  return cenario({ paginas: { "/catalogo": p }, catalogo, ...o });
};

test("produto com página no catálogo: o título dele inteiro, a foto dele, a canônica dele; e a página geral não muda", async () => {
  const c = comPaginaPorProduto();
  const r = await c.abrir("/s/loja-a/catalogo/vestido-lua?utm_source=x");
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.match(html, /<title>Vestido Lua · Loja A<\/title>/);
  assert.match(html, /name="description" content="Vestido Lua: fotos, preço e como comprar na Loja A\."/);
  assert.match(html, /property="og:image" content="https:\/\/fotos\.loja-exemplo\.com\.br\/lua\.jpg"/);
  assert.match(html, /rel="canonical" href="https:\/\/www\.girumo\.com\.br\/s\/loja-a\/catalogo\/vestido-lua"/);
  assert.match(html, /<h1>Vestido Lua<\/h1>/);
  assert.deepEqual(problemasDoHtml(html), []);
  const geral = await (await c.abrir("/s/loja-a/catalogo")).text();
  assert.match(geral, /<title>Atacado<\/title>/);
  assert.match(geral, /href="\/s\/loja-a\/catalogo\/vestido-lua"/);
  // A categoria segue com o nome dela antes do título da página, e com a imagem da página.
  const categoria = await (await c.abrir("/s/loja-a/catalogo/conjuntos")).text();
  assert.match(categoria, /<title>Conjuntos · Atacado<\/title>/);
  assert.match(categoria, /property="og:image" content="[^"]*media%2Fabc/);
});

test("produto com página no catálogo: esgotado escondido leva à geral, o que não existe dá 404, e desligada nenhum abre", async () => {
  const c = comPaginaPorProduto({ sem_estoque: "esconder" });
  assert.deepEqual(await levaA(c, "/s/loja-a/catalogo/saia-sol?utm_source=x"), [302, "/s/loja-a/catalogo?utm_source=x"]);
  assert.equal((await c.abrir("/s/loja-a/catalogo/nada")).status, 404);
  assert.equal((await comPaginaPorProduto().abrir("/s/loja-a/catalogo/saia-sol")).status, 200);
  assert.equal((await comPaginaPorProduto({ cartao_abre: "compra" }).abrir("/s/loja-a/catalogo/vestido-lua")).status, 404);
  // Sem o catálogo não se sabe o que existe: a geral abre no lugar, e nada vira 404.
  assert.equal((await comPaginaPorProduto({}, { quebra: "catalogo" }).abrir("/s/loja-a/catalogo/vestido-lua")).status, 200);
});

test("produto com página no catálogo num endereço que a loja já usa: abre nele, e o novo leva a ele", async () => {
  const c = comPaginaPorProduto({}, { mantidos: { "/catalogo/lua": "/catalogo/vestido-lua" } });
  const html = await (await c.abrir("/s/loja-a/catalogo/lua")).text();
  assert.match(html, /<h1>Vestido Lua<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/www\.girumo\.com\.br\/s\/loja-a\/catalogo\/lua"/);
  assert.deepEqual(await levaA(c, "/s/loja-a/catalogo/vestido-lua?a=1"), [301, "/s/loja-a/catalogo/lua?a=1"]);
  assert.match(await (await c.abrir("/s/loja-a/catalogo")).text(), /href="\/s\/loja-a\/catalogo\/lua"/);
});

test("catálogo de outra loja: B não vê a página nem a categoria de A", async () => {
  const c = cenario(DO_CATALOGO);
  for (const caminho of ["/s/loja-b/catalogo", "/s/loja-b/catalogo/conjuntos"]) {
    const r = await c.abrir(caminho);
    assert.equal(r.status, 404, caminho);
    assert.equal((await r.text()).includes("Vestido Lua"), false, caminho);
  }
  assert.equal(c.pedidos.some((p) => p.startsWith("catalogo:")), false);
});

test("catálogo fora: a geral e a categoria abrem sem produtos, sem 404 nem redirecionamento", async (t) => {
  const log: unknown[][] = [];
  t.mock.method(console, "error", (...a: unknown[]) => void log.push(a));
  const c = cenario({ ...DO_CATALOGO, quebra: "catalogo" });
  for (const caminho of ["/s/loja-a/catalogo", "/s/loja-a/catalogo/conjuntos"]) assert.equal((await c.abrir(caminho)).status, 200, caminho);
  assert.deepEqual(log, [["[site] produtos da página não lidos"], ["[site] produtos da página não lidos"]]);
});

const daSacola = (): Cenario => ({ paginas: { "/loja": { ...pagina("loja"), publicada: { conteudo: { produtos: ["101", "102"] }, escondidas: [], versaoDoModelo: 1 } }, "/vip": pagina() } });

test("página com sacola: o Comprar leva ao pagamento com um item, o sem estoque não tem link, e nenhum custo no HTML", async () => {
  const c = cenario(daSacola());
  const html = await (await c.abrir("/s/loja-a/loja?utm_source=x")).text();
  const link = `https://pagar.loja-exemplo.com.br/r/TOKEN00101:1?metadata[pagina]=${encodeURIComponent("https://www.girumo.com.br/s/loja-a/loja")}`;
  assert.ok(html.includes(`href="${link}"`), html);
  assert.equal(html.includes("TOKEN00102"), false);
  assert.ok(html.includes("Acabou"));
  assert.equal(/41[.,]37/.test(html), false);
  assert.ok(html.includes(`data-girumo-sacola="girumo_sacola_${marcaDaLoja(A)}"`));
  assert.deepEqual(problemasDoHtml(html), []);
});

test("no domínio da loja a sacola não leva a marca; página sem produto não lê a tabela nem ganha o script", async () => {
  const c = cenario(daSacola());
  const html = await (await c.abrir("/s/_dominio/loja", "links.loja-a.test")).text();
  assert.ok(html.includes('data-girumo-sacola="girumo_sacola"'));
  assert.ok(html.includes(encodeURIComponent("https://links.loja-a.test/s/loja")));
  c.pedidos.length = 0;
  const vip = await (await c.abrir("/s/loja-a/vip")).text();
  assert.equal(c.pedidos.some((p) => p.startsWith("produtos:")), false);
  assert.equal(vip.includes("site/sacola"), false);
});

test("página de categorias que mudou de endereço leva os endereços das categorias junto", async () => {
  const paginas = { "/catalogo": pagina("catalogo"), "/vip": pagina() };
  const c = cenario({ paginas, redirecionamentos: { "/antigo": "/catalogo", "/velha": "/vip" } });
  const r = await c.abrir("/s/loja-a/antigo/conjuntos?utm_source=x");
  assert.equal(r.status, 301);
  assert.equal(r.headers.get("location"), "/s/loja-a/catalogo/conjuntos?utm_source=x");
  // Página sem filhos não herda endereço nenhum.
  assert.equal((await c.abrir("/s/loja-a/velha/qualquer")).status, 404);
});

test("pausar a página de categorias tira os endereços das categorias junto", async () => {
  await seco(await cenario({ paginas: {}, pausadas: ["/catalogo"] }).abrir("/s/loja-a/catalogo/conjuntos"));
});

test("botão que leva a página pausada ou que ainda não existe não aparece; no ar, aparece", async () => {
  const p = pagina();
  p.publicada.conteudo = { titulo: "Moda", botao: { tipo: "pagina", caminho: "/loja" } };
  const html = async (o: Cenario) => (await cenario({ paginas: { "/vip": p }, ...o }).abrir("/s/loja-a/vip")).text();
  assert.equal((await html({})).includes("mt-botao\""), false);
  assert.equal((await html({ pausadas: ["/loja"] })).includes("mt-botao\""), false);
  assert.match(await html({ paginas: { "/vip": p, "/loja": pagina() } }), /class="mt-botao" href="\/s\/loja-a\/loja"/);
  const mudou = { paginas: { "/vip": p, "/atacado": pagina() }, redirecionamentos: { "/loja": "/atacado" } };
  assert.match(await html(mudou), /class="mt-botao" href="\/s\/loja-a\/atacado"/);
});

test("foto com o id de mídia de verdade sai na página publicada", async () => {
  const id = (nome: string) => Buffer.from(`${A}/media/0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d-${nome}.webp`).toString("base64url");
  const foto = id("f");
  assert.ok(foto.length > 100);
  const p = pagina();
  p.publicada.conteudo = { ...p.publicada.conteudo, foto_capa: { midia: foto, alt: "Peças" } };
  p.busca = {};
  const c = cenario({ paginas: { "/vip": p } });
  const html = await (await c.abrir("/s/loja-a/vip")).text();
  // A imagem da busca, sem a loja escrever nenhuma, é a foto da página.
  assert.match(html, new RegExp(`property="og:image" content="https://www\\.girumo\\.com\\.br/_next/image\\?[^"]*${foto}`));
  // No endereço da loja, a foto também é de lá.
  const naLoja = await (await c.abrir("/s/_dominio/vip", "links.loja-a.test")).text();
  assert.match(naLoja, new RegExp(`property="og:image" content="https://links\\.loja-a\\.test/_next/image\\?[^"]*${foto}`));
});

/* Página de produto (M11): uma linha atende `<caminho>/<slug>` pelo catálogo. */

const doProduto = (sku: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: "p1", nome: `Kit Lua - ${sku}`, slug: "kit-lua", preco: 120, precoPromocional: null, temEstoque: true,
  fotos: [{ url: `https://fotos.loja-exemplo.com.br/${sku}.jpg`, alt: "Kit" }], categoria: "Kits de Verão",
  vitrine: lerVitrine({ resumo: "Três peças de algodão" }), ...o,
});
const vizinho = (sku: string, slug: string, o: Partial<ProdutoNaPagina> = {}) => doProduto(sku, { produto: slug, slug, nome: `Vizinho ${slug}`, ...o });
const paginaDeProduto = (busca: Record<string, unknown> = { titulo: "Título da página", descricao: "Texto da página", indexar: true }): PaginaLida => ({
  ...pagina("produto"), publicada: { conteudo: modeloProduto.exemplo, escondidas: [], versaoDoModelo: 1 }, busca,
});
const LUA = { "kit-lua": { skus: [doProduto("101"), doProduto("102")], saiuDoCatalogo: false } };
const DE_PRODUTO: Cenario = {
  paginas: { "/produto": paginaDeProduto() }, porSlug: LUA, modeloDeProduto: modeloProduto,
  parecidos: [doProduto("101"), vizinho("201", "kit-sol"), vizinho("202", "kit-nuvem", { temEstoque: false })],
};

test("produto: nome, fotos e preço vêm do catálogo; título, descrição, imagem e canônica são do produto", async () => {
  const c = cenario(DE_PRODUTO);
  const r = await c.abrir("/s/loja-a/produto/kit-lua?utm_source=x");
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.match(html, /<h1 id="kit-nome">Kit Lua<\/h1>/);
  assert.match(html, /<title>Kit Lua · Loja A<\/title>/);
  assert.match(html, /name="description" content="Três peças de algodão"/);
  assert.match(html, /property="og:image" content="https:\/\/fotos\.loja-exemplo\.com\.br\/101\.jpg"/);
  assert.match(html, /rel="canonical" href="https:\/\/www\.girumo\.com\.br\/s\/loja-a\/produto\/kit-lua"/);
  assert.doesNotMatch(html, /Título da página|Texto da página/);
  assert.deepEqual(problemasDoHtml(html), []);
  assert.ok(c.pedidos.includes(`produtoPorSlug:${A}:kit-lua`));
  assert.ok(c.pedidos.includes(`itens:${A}:101,102`), "a venda é dos SKUs do produto");
  // Só a categoria exata dele, sem o próprio: o catálogo inteiro não é lido a cada visita.
  assert.ok(c.pedidos.includes(`parecidos:${A}:Kits de Verão:kit-lua`));
  // Os parecidos: da mesma categoria, à venda, e nunca o próprio.
  assert.match(html, /href="\/s\/loja-a\/produto\/kit-sol"/);
  assert.doesNotMatch(html, /produto\/kit-nuvem|produto\/kit-lua"><img/);
});

test("produto: no domínio da loja, canônica e fotos de lá; descrição padrão sem resumo", async () => {
  const skus = [doProduto("101", { vitrine: lerVitrine({}), fotos: [{ url: "/api/p/media/abc", alt: "" }] })];
  const html = await (await cenario({ ...DE_PRODUTO, porSlug: { "kit-lua": { skus, saiuDoCatalogo: false } } }).abrir("/s/_dominio/produto/kit-lua", "links.loja-a.test")).text();
  assert.match(html, /rel="canonical" href="https:\/\/links\.loja-a\.test\/s\/produto\/kit-lua"/);
  assert.match(html, /name="description" content="Kit Lua - 101: fotos, preço e como comprar na Loja A\."/);
  assert.match(html, /property="og:image" content="https:\/\/links\.loja-a\.test\/_next\/image\?url=%2Fapi%2Fp%2Fmedia%2Fabc&amp;w=1200/);
  assert.match(html, /"image":"https:\/\/links\.loja-a\.test\/_next\/image\?url=%2Fapi%2Fp%2Fmedia%2Fabc&w=1200/);
});

test("produto: o link mostra a capa que a loja enviou para ele, e nunca a de outro produto", async () => {
  const imagem = async (extras: object[], o: Partial<ProdutoNaPagina> = {}, busca: Record<string, unknown> = {}) => {
    const p = paginaDeProduto(busca);
    p.publicada.conteudo = { ...modeloProduto.exemplo, extras };
    const porSlug = { "kit-lua": { skus: [doProduto("101", o), doProduto("102", o)], saiuDoCatalogo: false } };
    const html = await (await cenario({ ...DE_PRODUTO, paginas: { "/produto": p }, porSlug }).abrir("/s/loja-a/produto/kit-lua")).text();
    return /property="og:image" content="([^"]*)"/.exec(html)?.[1] ?? null;
  };
  const capa = (sku: string, midia: string) => ({ produto: [sku], capa: { midia, alt: "" } });
  assert.match((await imagem([capa("900", "do_outro"), { produto: ["101"] }, capa("102", "dele")]))!, /^https:\/\/www\.girumo\.com\.br\/_next\/image\?url=%2Fapi%2Fp%2Fmedia%2Fdele&amp;w=1200/);
  assert.equal(await imagem([capa("900", "do_outro")]), "https://fotos.loja-exemplo.com.br/101.jpg");
  assert.equal(await imagem([capa("900", "do_outro")], { fotos: [] }), null);
  assert.match((await imagem([capa("900", "do_outro")], { fotos: [] }, { imagem: "da_pagina" }))!, /media%2Fda_pagina/);
});

test("produto: os SKUs de `extras` não são lidos, nem como produto nem como item", async () => {
  const p = paginaDeProduto();
  p.publicada.conteudo = { ...modeloProduto.exemplo, extras: [{ produto: ["101"], pecas: "10" }, { produto: ["900"], pecas: "10" }] };
  const c = cenario({ ...DE_PRODUTO, paginas: { "/produto": p } });
  assert.equal((await c.abrir("/s/loja-a/produto/kit-lua")).status, 200);
  assert.equal(c.pedidos.some((q) => q.startsWith("produtos:")), false);
  assert.ok(c.pedidos.includes(`itens:${A}:101,102`));
  assert.equal(c.pedidos.some((q) => q.includes("900")), false);
});

test("produto sem categoria não tem parecidos nem lê categoria", async () => {
  const skus = [doProduto("101", { categoria: null })];
  const c = cenario({ ...DE_PRODUTO, porSlug: { "kit-lua": { skus, saiuDoCatalogo: false } } });
  assert.equal((await c.abrir("/s/loja-a/produto/kit-lua")).status, 200);
  assert.equal(c.pedidos.some((p) => p.startsWith("parecidos:")), false);
});

test("produto que não existe, escondido ou de outra loja: 404 de verdade, com a cara da loja", async () => {
  const c = cenario(DE_PRODUTO);
  const r = await c.abrir("/s/loja-a/produto/nada");
  const html = await r.text();
  assert.equal(r.status, 404);
  assert.match(html, /Loja A/);
  assert.equal(c.pedidos.some((p) => p.startsWith("itens:")), false);
  const naB = await c.abrir("/s/loja-b/produto/kit-lua");
  assert.equal(naB.status, 404);
  assert.doesNotMatch(await naB.text(), /Kit Lua/);
});

test("produto: catálogo fora é 503, nunca 404; parecidos fora não derrubam a página", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const r = await cenario({ ...DE_PRODUTO, quebra: "produtoPorSlug" }).abrir("/s/loja-a/produto/kit-lua");
  assert.equal(r.status, 503);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal((await cenario({ ...DE_PRODUTO, quebra: "parecidos" }).abrir("/s/loja-a/produto/kit-lua")).status, 200);
});

test("produto que saiu do catálogo abre com os parecidos e fora da busca; esgotado continua nela", async () => {
  const saiu = { "kit-lua": { skus: [doProduto("101", { temEstoque: false })], saiuDoCatalogo: true } };
  const esgotado = { "kit-lua": { skus: [doProduto("101", { temEstoque: false })], saiuDoCatalogo: false } };
  const html = async (porSlug: Cenario["porSlug"]) => {
    const r = await cenario({ ...DE_PRODUTO, porSlug }).abrir("/s/loja-a/produto/kit-lua");
    assert.equal(r.status, 200);
    return r.text();
  };
  assert.match(await html(saiu), /class="acabou"[\s\S]*produto\/kit-sol/);
  assert.match(await html(esgotado), /class="acabou"/);
  // A indexação de verdade é do domínio do site: ver rota-do-dominio.test.ts.
});

test("o caminho da página de produto sem produto leva à Loja; sem ela, ao Catálogo; sem os dois, 404", async () => {
  const produto = paginaDeProduto();
  const abrir = async (paginas: Record<string, PaginaLida>, host?: string) =>
    cenario({ ...DE_PRODUTO, paginas }).abrir(host ? "/s/_dominio/produto?utm_source=x" : "/s/loja-a/produto?utm_source=x", host);
  const comLoja = await abrir({ "/produto": produto, "/catalogo": pagina("catalogo"), "/atacado": pagina("loja") });
  assert.equal(comLoja.status, 302);
  assert.equal(comLoja.headers.get("location"), "/s/loja-a/atacado?utm_source=x");
  assert.equal(comLoja.headers.get("cache-control"), "no-store");
  const soCatalogo = await abrir({ "/produto": produto, "/catalogo": pagina("catalogo") }, "links.loja-a.test");
  assert.equal(soCatalogo.headers.get("location"), "/s/catalogo?utm_source=x");
  assert.equal((await abrir({ "/produto": produto })).status, 404);
  const pausada = await cenario({ ...DE_PRODUTO, pausadas: ["/loja"] }).abrir("/s/loja-a/produto");
  assert.equal(pausada.status, 404, "página pausada não é destino");
});

test("página de produto que mudou de caminho: o produto vai junto num salto só", async () => {
  const c = cenario({ ...DE_PRODUTO, paginas: { "/peca": paginaDeProduto() }, redirecionamentos: { "/produto": "/peca" } });
  const r = await c.abrir("/s/loja-a/produto/kit-lua?utm_source=x");
  assert.equal(r.status, 301);
  assert.equal(r.headers.get("location"), "/s/loja-a/peca/kit-lua?utm_source=x");
  assert.equal((await c.abrir("/s/loja-a/peca/kit-lua")).status, 200);
});

test("botão para produto só existe quando a página em /produto é do modelo de produto", async () => {
  const p = pagina();
  p.publicada.conteudo = { titulo: "Moda", botao: { tipo: "produto", slug: "kit-lua" } };
  const html = async (o: Cenario) => (await cenario({ modeloDeProduto: modeloProduto, ...o }).abrir("/s/loja-a/vip")).text();
  assert.match(await html({ paginas: { "/vip": p, "/produto": paginaDeProduto() } }), /class="mt-botao" href="\/s\/loja-a\/produto\/kit-lua"/);
  assert.match(
    await html({ paginas: { "/vip": p, "/peca": paginaDeProduto() }, redirecionamentos: { "/produto": "/peca" } }),
    /class="mt-botao" href="\/s\/loja-a\/peca\/kit-lua"/,
  );
  assert.equal((await html({ paginas: { "/vip": p, "/produto": pagina() } })).includes('mt-botao"'), false, "outra página em /produto");
  assert.equal((await html({ paginas: { "/vip": p }, pausadas: ["/produto"] })).includes('mt-botao"'), false);
});

const doArtigo = (): PaginaLida => ({
  id: "aaaaaaaa-0000-4000-8000-000000000002",
  modelo: "artigo",
  publicada: { conteudo: { titulo: "Meu artigo", texto: "Resumo", corpo: [{ tipo: "paragrafo", texto: "oi" }] }, escondidas: [], versaoDoModelo: 1 },
  publicadaEm: "2026-11-05T12:00:00Z",
  busca: { publicado_em: "2026-11-02T12:00:00Z" },
  grupos: {},
});
const naLista = (caminho: string): ArtigoNaLista => ({
  caminho, titulo: `Título ${caminho}`, texto: "r", categoria: "", autor: "", capa: null, publicadoEm: "2026-11-01T12:00:00Z", minutos: 1,
});

test("artigo: moldura do blog, continue lendo, endereço inteiro e as duas datas", async () => {
  const c = cenario({ paginas: { "/blog/meu": doArtigo(), "/blog/outro": doArtigo() }, artigos: [naLista("/blog/meu"), naLista("/blog/outro")] });
  const html = await (await c.abrir("/s/loja-a/blog/meu")).text();
  assert.match(html, /<b>Barra da Loja A<\/b>/);
  assert.match(html, /href="\/r\/vip-do-blog"/);
  assert.match(html, /class="post-card rv" href="\/s\/loja-a\/blog\/outro"/);
  assert.doesNotMatch(html, /href="\/s\/loja-a\/blog\/meu"/);
  assert.match(html, /"url":"[^"]+\/s\/loja-a\/blog\/meu"/);
  assert.match(html, /"datePublished":"2026-11-02T12:00:00Z","dateModified":"2026-11-05T12:00:00Z"/);
  assert.ok(c.pedidos.includes(`blog:${A}`));
  assert.deepEqual(problemasDoHtml(html), []);
});

test("artigo que veio de outro site: as datas de lá valem na estreia", async () => {
  const p = doArtigo();
  p.publicada.conteudo = { ...p.publicada.conteudo, data: "29/10/2026", atualizado: "31/10/2026" };
  p.publicadaEm = "2026-11-02T12:00:03Z";
  const html = await (await cenario({ paginas: { "/blog/meu": p } }).abrir("/s/loja-a/blog/meu")).text();
  assert.match(html, /"datePublished":"2026-10-29T12:00:00-03:00","dateModified":"2026-10-31T12:00:00-03:00"/);
});

test("blog fora do banco: o artigo abre mesmo assim, sem moldura; outra página nem lê o blog", async (t) => {
  t.mock.method(console, "error", () => {});
  const quebrado = cenario({ paginas: { "/blog/meu": doArtigo() }, quebra: "blog" });
  const r = await quebrado.abrir("/s/loja-a/blog/meu");
  assert.equal(r.status, 200);
  assert.doesNotMatch(await r.text(), /class="barra off"/);
  const outra = cenario();
  await outra.abrir("/s/loja-a/vip");
  assert.equal(outra.pedidos.some((p) => p.startsWith("blog:")), false);
});

test("lista do blog: o link mostra a imagem do artigo mais novo até a loja escolher uma", async () => {
  const imagem = async (busca: Record<string, unknown>) => {
    const doBlog: PaginaLida = { ...doArtigo(), modelo: "blog", busca, publicada: { conteudo: { titulo: "Blog" }, escondidas: [], versaoDoModelo: 1 } };
    const artigos = [{ ...naLista("/blog/novo"), imagemDoLink: "do-novo" }, { ...naLista("/blog/velho"), imagemDoLink: "do-velho" }];
    const html = await (await cenario({ paginas: { "/blog": doBlog, "/blog/novo": doArtigo(), "/blog/velho": doArtigo() }, artigos }).abrir("/s/loja-a/blog")).text();
    return /property="og:image" content="[^"]*media%2F([^&"]+)/.exec(html)?.[1];
  };
  assert.equal(await imagem({}), "do-novo");
  assert.equal(await imagem({ imagem: "da-loja" }), "da-loja");
});

test("blog fora do banco: a lista responde 503, e não uma lista vazia", async (t) => {
  t.mock.method(console, "error", () => {});
  const doBlog: PaginaLida = { ...doArtigo(), modelo: "blog", publicada: { conteudo: { titulo: "Blog" }, escondidas: [], versaoDoModelo: 1 } };
  const quebrado = cenario({ paginas: { "/blog": doBlog }, quebra: "blog" });
  assert.equal((await quebrado.abrir("/s/loja-a/blog")).status, 503);
});

const inteiro = () => {
  const p = pagina("inicio");
  p.publicada.conteudo.produtos = ["101", "102"];
  return { "/vip": p };
};
const doCatalogo = (sku: string, nome: string): ProdutoNaPagina => ({ ...PRODUTO, sku, produto: sku, nome });
const nomes = async (r: Response) => [...(await r.text()).matchAll(/<i>([^<]*)<\/i>/g)].map((m) => m[1]);

test("catálogo inteiro: vale a ordem do catálogo, com a leitura direta no lugar de cada escolhido e o que faltou no fim", async () => {
  const c = cenario({ paginas: inteiro(), catalogo: [doCatalogo("999", "Primeiro"), doCatalogo("102", "Velho 102")] });
  // A leitura direta devolve 101 e 102; o catálogo, 999 e 102.
  c.deps.produtos = async () => PRODUTOS;
  assert.deepEqual(await nomes(await c.abrir("/s/loja-a/vip")), ["Primeiro", "Produto 102", "Produto 101"]);
});

test("catálogo inteiro: se a leitura dos escolhidos falha, o catálogo lido fica", async () => {
  const c = cenario({ paginas: inteiro(), catalogo: [doCatalogo("999", "Primeiro")], quebra: "itens" });
  c.deps.itens = async () => {
    throw new Error("banco fora");
  };
  c.deps.produtos = async () => PRODUTOS;
  assert.deepEqual(await nomes(await c.abrir("/s/loja-a/vip")), ["Primeiro"]);
});

const variacao = (id: string): ProdutoNaPagina => ({ ...PRODUTOS[0]!, sku: id, produto: id, slug: `p-${id}`, temEstoque: true, categoria: "Linha um" });
const DUAS_PRATELEIRAS: LojaNoAr = {
  caminho: "/loja",
  escondidas: [],
  conteudo: { destaque_menu: "Mais levados", destaque_produtos: ["101"], prateleiras: [{ titulo: "Frio", produtos: ["102"] }] },
};

function inicioComLoja(o: Cenario = {}) {
  const inicio: PaginaLida = { ...pagina("inicio-de-verdade"), publicada: { conteudo: modeloInicio.exemplo, escondidas: [], versaoDoModelo: 1 } };
  const c = cenario({ paginas: { "/": inicio, "/loja": pagina("loja") }, catalogo: [variacao("101"), variacao("102")], loja: DUAS_PRATELEIRAS, ...o });
  const original = c.deps.modelo;
  c.deps.modelo = (id) => (id === "inicio-de-verdade" ? { modelo: modeloInicio } : original(id));
  return c;
}

test("Início: lê a Loja publicada e leva às prateleiras dela", async () => {
  const c = inicioComLoja();
  const html = await (await c.abrir("/s/loja-a")).text();
  assert.match(html, /href="\/s\/loja-a\/loja#destaque"><b>Mais levados<\/b>/);
  assert.match(html, /href="\/s\/loja-a\/loja#p-1"><b>Frio<\/b>/);
  assert.ok(c.pedidos.includes(`loja:${A}`));
});

test("Início: a leitura da Loja fora não derruba a página, que fica sem as prateleiras", async (t) => {
  t.mock.method(console, "error", () => {});
  const r = await inicioComLoja({ quebra: "loja" }).abrir("/s/loja-a");
  assert.equal(r.status, 200);
  assert.doesNotMatch(await r.text(), /\/loja#/);
});

test("Produto: o menu do celular lista as prateleiras, lidas à parte dos produtos da página", async () => {
  const c = cenario({ ...DE_PRODUTO, paginas: { "/produto": paginaDeProduto(), "/loja": pagina("loja") }, loja: DUAS_PRATELEIRAS });
  const pedidos: (readonly string[])[] = [];
  const original = c.deps.produtos;
  c.deps.produtos = async (t, skus) => {
    pedidos.push(skus);
    return skus.includes("101") ? [variacao("101"), variacao("102")] : original(t, skus);
  };
  const html = await (await c.abrir("/s/loja-a/produto/kit-lua")).text();
  assert.match(html, /<a href="\/s\/loja-a\/loja#destaque">Mais levados<\/a>/);
  assert.match(html, /<a href="\/s\/loja-a\/loja#p-1">Frio<\/a>/);
  assert.ok(pedidos.some((p) => p.join() === "101,102"), "só os SKUs das prateleiras");
});

test("outra página nem lê a Loja", async () => {
  const c = cenario();
  await c.abrir("/s/loja-a/vip");
  assert.equal(c.pedidos.some((p) => p.startsWith("loja:")), false);
});

/* A busca do produto escrita pela loja, com marcas. */

const cabecaDe = async (busca: Record<string, unknown>, o: Record<string, unknown> = {}, skus = LUA["kit-lua"].skus) => {
  const p = paginaDeProduto(busca);
  p.publicada.conteudo = { ...modeloProduto.exemplo, extras: [{ produto: ["101"], pecas: "10", unidade: "a peça", ...o }] };
  const c = cenario({ ...DE_PRODUTO, paginas: { "/produto": p }, porSlug: { "kit-lua": { skus, saiuDoCatalogo: false } } });
  const html = await (await c.abrir("/s/loja-a/produto/kit-lua")).text();
  return { titulo: /<title>([^<]*)<\/title>/.exec(html)![1]!, descricao: /name="description" content="([^"]*)"/.exec(html)![1]! };
};

test("produto: título e descrição com marcas viram o modelo de cada produto", async () => {
  const r = await cabecaDe({ titulo: "{produto}: {preco_peca} {unidade} · {loja}", descricao: "{resumo}, {pecas} {varias} por {preco}." },
    { nome_um: "conjunto", nome_varias: "conjuntos" });
  assert.equal(r.titulo, "Kit Lua: R$ 12 a peça · Loja A");
  assert.equal(r.descricao, "Três peças de algodão, 10 conjuntos por R$ 120.");
});

test("produto: vale o SKU marcado, o primeiro com estoque", async () => {
  const skus = [doProduto("101", { temEstoque: false }), doProduto("102", { preco: 200 })];
  const r = await cabecaDe({ titulo: "{produto} por {preco}" }, {}, skus);
  assert.equal(r.titulo, "Kit Lua por R$ 200");
});

test("produto: marca sem valor faz só aquele texto voltar ao padrão", async () => {
  const r = await cabecaDe({ titulo: "{produto} rende {sobra}", descricao: "Veja {produto}." });
  assert.equal(r.titulo, "Kit Lua · Loja A");
  assert.equal(r.descricao, "Veja Kit Lua.");
  assert.equal((await cabecaDe({ titulo: "{inventada} {produto}" })).titulo, "Kit Lua · Loja A");
});

test("produto: texto sem marca continua ignorado, e o do modelo é cortado e escapado uma vez só", async () => {
  assert.deepEqual(await cabecaDe({ titulo: "Título da página", descricao: "Texto da página" }), { titulo: "Kit Lua · Loja A", descricao: "Três peças de algodão" });
  const skus = [doProduto("101", { vitrine: lerVitrine({ nome: "Kit <b> & Cia" }) })];
  const longo = await cabecaDe({ titulo: `{produto} ${"x ".repeat(200)}`, descricao: `{produto} ${"y ".repeat(400)}` }, {}, skus);
  assert.ok(longo.titulo.startsWith("Kit &lt;b&gt; &amp; Cia x"));
  assert.doesNotMatch(longo.titulo, /&amp;lt;|&amp;amp;/);
  const desescapado = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  assert.ok(desescapado(longo.titulo).length > 115 && desescapado(longo.titulo).length <= 120);
  assert.ok(desescapado(longo.descricao).length > 295 && desescapado(longo.descricao).length <= 300);
});

test("produto: o corte do título e da descrição não deixa preço nem valor de marca pela metade", async () => {
  // "R$ 120" começa no 116 e passa do teto.
  const r = await cabecaDe({ titulo: `${"x ".repeat(58)}{preco}`, descricao: `${"y".repeat(295)} {pecas} por {um}` });
  assert.equal(r.titulo, "x ".repeat(58).trim());
  assert.equal(r.descricao, `${"y".repeat(295)} 10`);
  // Sem espaço antes do valor, ele sai inteiro.
  assert.equal((await cabecaDe({ titulo: `{produto}${"z".repeat(110)}{preco}` })).titulo, `Kit Lua${"z".repeat(110)}`);
  // Nada sobraria: vale a regra de sempre.
  assert.equal((await cabecaDe({ titulo: `{kit}` }, {}, [doProduto("101", { vitrine: lerVitrine({ nome: "Kit Lua", noKit: ["peça ".repeat(8).trim(), "meia ".repeat(8).trim(), "gorro ".repeat(8).trim(), "luva ".repeat(8).trim()] }) })])).titulo, "Kit Lua · Loja A");
});

test("produto: o título só dele vem antes do da página, com ou sem marca; o nome na página não muda", async () => {
  const daPagina = { titulo: "{produto} por {preco}", descricao: "Veja {produto}." };
  const com = (tituloNaBusca: string) => [doProduto("101"), doProduto("102", { vitrine: lerVitrine({ tituloNaBusca }) })];
  const r = await cabecaDe(daPagina, {}, com("Conjunto no atacado, por {preco}"));
  assert.deepEqual(r, { titulo: "Conjunto no atacado, por R$ 120", descricao: "Veja Kit Lua." });
  assert.equal((await cabecaDe(daPagina, {}, com("Conjunto no atacado"))).titulo, "Conjunto no atacado");
  // Marca sem valor neste produto, ou digitada errada: volta o da página.
  for (const titulo of ["Conjunto, sobra {sobra}", "Conjunto por {preço}"]) {
    assert.equal((await cabecaDe(daPagina, {}, com(titulo))).titulo, "Kit Lua por R$ 120", titulo);
  }
});

test("produto: só {loja} ou {cnpj} não vira modelo, senão todo produto teria o mesmo título", async () => {
  const r = await cabecaDe({ titulo: "Atacado {loja}", descricao: "Compre na {loja}, CNPJ {cnpj}." });
  assert.deepEqual(r, { titulo: "Kit Lua · Loja A", descricao: "Três peças de algodão" });
});

test("produto: marca digitada errada ou chave sobrando nunca vai ao ar", async () => {
  for (const titulo of ["{produto} {preço}", "{produto} {Kit}", "{produto} { preco }", "{produto} {}", "{produto} {preco", "{produto} preco}"]) {
    assert.equal((await cabecaDe({ titulo })).titulo, "Kit Lua · Loja A", titulo);
  }
});

/* Endereço mantido (F16): o antigo continua abrindo, e o de dentro leva a ele. */

const MANTIDO = "/comprar/kit-exemplo";
const COM_MANTIDO: Cenario = { ...DE_PRODUTO, mantidos: { [MANTIDO]: "/produto/kit-lua" } };
const LUGARES = [["/s/loja-a", "www.girumo.com.br", "/s/loja-a"], ["/s/_dominio", "links.loja-a.test", "/s"]] as const;
const levaA = async (c: ReturnType<typeof cenario>, caminho: string, host?: string) => {
  const r = await c.abrir(caminho, host);
  return [r.status, r.headers.get("location")];
};

test("mantido: abre com 200 no lugar, com tudo da página no endereço dele, na Girumo e nos links", async () => {
  for (const [entrada, host, prefixo] of LUGARES) {
    const c = cenario(COM_MANTIDO);
    const r = await c.abrir(`${entrada}${MANTIDO}?utm_source=x`, host);
    const html = await r.text();
    assert.equal(r.status, 200, host);
    assert.match(html, /<h1 id="kit-nome">Kit Lua<\/h1>/);
    const base = host === "www.girumo.com.br" ? new URL(/rel="canonical" href="([^"]+)"/.exec(html)![1]).origin : `https://${host}`;
    const url = `${base}${prefixo}${MANTIDO}`;
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), "canônica");
    assert.ok(html.includes(`property="og:url" content="${url}"`), "og:url");
    assert.ok(html.includes(encodeURIComponent(url)), "metadata[pagina]");
    assert.equal(html.includes("/produto/kit-lua"), false, "nada da página diz o caminho de dentro");
    // O vizinho sem mantido continua no dele.
    assert.ok(html.includes(`href="${prefixo}/produto/kit-sol"`));
    assert.deepEqual(await levaA(c, `${entrada}/produto/kit-lua?a=1`, host), [301, `${prefixo}${MANTIDO}?a=1`]);
  }
});

test("mantido: o cartão e o botão de outra página já saem com ele", async () => {
  const p = pagina();
  p.publicada.conteudo = { titulo: "Moda", botao: { tipo: "produto", slug: "kit-lua" } };
  const html = await (await cenario({ ...COM_MANTIDO, paginas: { ...COM_MANTIDO.paginas, "/vip": p } }).abrir("/s/loja-a/vip")).text();
  assert.match(html, /class="mt-botao" href="\/s\/loja-a\/comprar\/kit-exemplo"/);
});

test("mantido: a página no próprio caminho vence, dos dois lados", async () => {
  const comPagina = (caminho: string) => cenario({ ...COM_MANTIDO, paginas: { ...COM_MANTIDO.paginas, [caminho]: pagina() } });
  const no = comPagina(MANTIDO);
  assert.match(await (await no.abrir(`/s/loja-a${MANTIDO}`)).text(), /Moda na Loja A/);
  assert.equal((await no.abrir("/s/loja-a/produto/kit-lua")).status, 200, "e o de dentro volta a abrir");
  const destino = comPagina("/produto/kit-lua");
  assert.match(await (await destino.abrir("/s/loja-a/produto/kit-lua")).text(), /Moda na Loja A/);
  assert.deepEqual(await levaA(destino, `/s/loja-a${MANTIDO}`), [301, "/s/loja-a/produto/kit-lua"]);
  const pausada = cenario({ ...COM_MANTIDO, pausadas: [MANTIDO] });
  await seco(await pausada.abrir(`/s/loja-a${MANTIDO}`));
  assert.equal((await pausada.abrir("/s/loja-a/produto/kit-lua")).status, 200);
});

test("mantido: responde o que o de baixo responderia, sem laço", async () => {
  await seco(await cenario({ ...COM_MANTIDO, paginas: {}, pausadas: ["/produto"] }).abrir(`/s/loja-a${MANTIDO}`));
  const semQuemAtenda: Cenario[] = [{ porSlug: {} }, { paginas: {} }, { paginas: { "/produto": pagina() } }];
  for (const o of semQuemAtenda) {
    const r = await cenario({ ...COM_MANTIDO, ...o }).abrir(`/s/loja-a${MANTIDO}`);
    assert.equal(r.status, 404);
    assert.match(await r.text(), /Loja A/);
  }
  // Categoria: a que tem produto abre com os chips no caminho da página, e a vazia leva à geral.
  const catalogo = [{ ...PRODUTOS[0], categoria: "Conjuntos" }];
  const c = cenario({ paginas: { "/catalogo": pagina("catalogo") }, catalogo, mantidos: { "/roupas/conjuntos": "/catalogo/conjuntos", "/roupas/vazia": "/catalogo/vazia" } });
  assert.match(await (await c.abrir("/s/loja-a/roupas/conjuntos")).text(), /data-caminho="\/catalogo"/);
  assert.deepEqual(await levaA(c, "/s/loja-a/roupas/vazia"), [302, "/s/loja-a/catalogo"]);
});

test("mantido: nenhum caminho dá dois saltos", async () => {
  const antigos = cenario({ ...COM_MANTIDO, redirecionamentos: { "/velho": "/produto/kit-lua", "/outro": MANTIDO } });
  for (const c of ["/velho", "/outro"]) assert.deepEqual(await levaA(antigos, `/s/loja-a${c}`), [301, `/s/loja-a${MANTIDO}`], c);
  const mudou = cenario({ ...COM_MANTIDO, paginas: { "/kits": paginaDeProduto() }, redirecionamentos: { "/produto": "/kits", "/velho": "/produto/kit-lua" } });
  for (const c of ["/produto/kit-lua", "/kits/kit-lua", "/velho"]) assert.deepEqual(await levaA(mudou, `/s/loja-a${c}`), [301, `/s/loja-a${MANTIDO}`], c);
  assert.equal((await mudou.abrir(`/s/loja-a${MANTIDO}`)).status, 200);
  assert.deepEqual(await levaA(mudou, "/s/loja-a/produto/kit-sol"), [301, "/s/loja-a/kits/kit-sol"], "sem mantido, como sempre");
});

test("mantido de uma loja não abre em outra", async () => {
  assert.equal((await cenario(COM_MANTIDO).abrir(`/s/loja-b${MANTIDO}`)).status, 404);
});

test("mantido: redirecionamento para ele no caminho novo do produto não faz laço nem 404", async () => {
  const c = cenario({ ...COM_MANTIDO, paginas: { "/kits": paginaDeProduto() }, redirecionamentos: { "/produto": "/kits", "/kits/kit-lua": MANTIDO } });
  assert.equal((await c.abrir(`/s/loja-a${MANTIDO}`)).status, 200);
  for (const de of ["/produto/kit-lua", "/kits/kit-lua"]) assert.deepEqual(await levaA(c, `/s/loja-a${de}`), [301, `/s/loja-a${MANTIDO}`], de);
  const volta = cenario({
    ...COM_MANTIDO, paginas: { "/kits": paginaDeProduto() }, mantidos: { "/k1": "/produto/a", "/k2": "/produto/b" },
    redirecionamentos: { "/produto": "/kits", "/kits/a": "/k2", "/kits/b": "/k1" },
  });
  assert.deepEqual(await levaA(volta, "/s/loja-a/k2"), [301, "/s/loja-a/k1"]);
  assert.deepEqual(await levaA(volta, "/s/loja-a/k1"), [404, null]);
});
