import assert from "node:assert/strict";
import { test } from "node:test";

import { marcaDaLoja } from "@/lib/stores/jornada-sites";

import type { PaginaLida } from "./leitura";
import { responderSite, type DepsDoSite } from "./rota-publica";
import { opcaoDoSorteio } from "./teste-ab/sorteio";
import { modeloDeTeste } from "./teste/modelo-de-teste";

/** A variação do teste A/B na página pública. Dados inventados. */

const A = "11111111-1111-4111-8111-111111111111";
const TESTE = "3f6c1a52-9d4e-4b7a-8c1f-2a9b5e7d0c31";
const OPCOES = ["Moda na {loja}", "Atacado na {loja}", "<script>alert(1)</script>"];
const MARCA = marcaDaLoja(A);
const NONCE = "bm9uY2UtZG8tdGVzdGUtMTIz";
const GENTE = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
const CHAVES = "0123456789abcdefghjkmnpqrstvwxyz";

/** A primeira chave válida que cai na opção pedida. */
function chaveDaOpcao(opcao: number): string {
  for (let i = 0; i < 1000; i++) {
    const chave = `${"0".repeat(23)}${CHAVES[i >> 10]}${CHAVES[(i >> 5) & 31]}${CHAVES[i & 31]}`;
    if (opcaoDoSorteio(chave, TESTE, OPCOES.length) === opcao) return chave;
  }
  throw new Error("sem chave");
}

function pagina(teste: boolean): PaginaLida {
  return {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    modelo: "grupo-vip",
    publicada: { conteudo: { titulo: OPCOES[0] }, escondidas: [], versaoDoModelo: 1 },
    busca: { titulo: "Atacado", descricao: "Peças" },
    grupos: {},
    teste: teste ? { id: TESTE, field: "titulo", options: OPCOES } : null,
  };
}

type Cenario = { semTeste?: boolean; semJornada?: boolean; semHosts?: boolean; filhos?: boolean };

function cenario(o: Cenario = {}) {
  const pedidos: string[] = [];
  const deps: DepsDoSite = {
    lojaDoEndereco: async (e) => (e === "loja-a" ? A : null),
    donoDoHost: async () => A,
    ajustes: async () => ({ endereco: "loja-a", marca: { nome: "Loja A" }, rastreio: { pixel: null, ga4: null } }),
    pagina: async () => pagina(!o.semTeste),
    mapa: async () => ({ paginas: { "/vip": "no_ar" as const }, redirecionamentos: {} }),
    medidor: async () => (o.semJornada ? null : { chave: "gs_0123456789abcdef" }),
    aviso: async () => null,
    chats: async () => [],
    produtos: async () => [],
    catalogo: async () => ({ produtos: [], categorias: [] }),
    itens: async () => [],
    modelo: () => ({ modelo: o.filhos ? { ...modeloDeTeste, filhos: "produto" as const } : modeloDeTeste }),
    hostsDaLoja: async (t) => {
      pedidos.push(`hostsDaLoja:${t}`);
      if (o.semHosts) throw new Error("banco fora");
      return ["loja-exemplo.com.br", "links.loja-exemplo.com.br", "www.loja-exemplo.com.br"];
    },
  };
  const abrir = async (
    p: { caminho?: string; host?: string; cookie?: string; headers?: Record<string, string>; method?: string } = {},
  ) => {
    const { caminho = "/s/loja-a/vip", host = "www.girumo.com.br" } = p;
    const url = new URL(caminho, "https://interno.test");
    const segmentos = url.pathname.split("/").slice(2);
    const r = await responderSite(
      new Request(url, {
        method: p.method ?? "GET",
        headers: { host, "user-agent": GENTE, "x-nonce": NONCE, ...(p.cookie ? { cookie: p.cookie } : {}), ...p.headers },
      }),
      segmentos,
      deps,
    );
    return { r, html: await r.text(), cookies: r.headers.getSetCookie() };
  };
  return { abrir, pedidos };
}

const titulo = (html: string) => /<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1] ?? "";
const PUBLICADA = "Moda na Loja A";
const OUTRA = "Atacado na Loja A";
const MEDIDOR = /data-girumo="gs_0123456789abcdef"/;
const CONFERE = /location\.replace/;

test("sem teste rodando a página é a de sempre: sem cookie, sem trecho e sem leitura a mais", async () => {
  const { abrir, pedidos } = cenario({ semTeste: true });
  const antes = await abrir();
  const depois = await abrir({ caminho: "/s/loja-a/vip?gsem=1", cookie: `_gj_${MARCA}=${chaveDaOpcao(1)}` });
  assert.equal(antes.html, depois.html);
  assert.deepEqual(antes.cookies, []);
  assert.match(antes.html, MEDIDOR);
  assert.doesNotMatch(antes.html, CONFERE);
  assert.deepEqual(pedidos, []);
});

test("na Girumo, a primeira visita é sorteada e leva o cookie com o nome da loja", async () => {
  const vistas = new Set<string>();
  const { abrir, pedidos } = cenario();
  for (let i = 0; i < 40; i++) {
    const { html, cookies } = await abrir();
    assert.equal(cookies.length, 1);
    const m = new RegExp(`^_gj_${MARCA}=([0-9a-hjkmnp-tv-z]{26}); path=/; max-age=34560000; samesite=lax; secure$`).exec(cookies[0]);
    assert.ok(m, cookies[0]);
    const esperado = opcaoDoSorteio(m[1], TESTE, 3);
    assert.equal(titulo(html).includes(OUTRA), esperado === 1);
    assert.equal(titulo(html).includes(PUBLICADA), esperado === 0);
    // O primeiro script do head, antes do corpo: troca sem piscar para quem nega cookie.
    const primeiro = html.indexOf("<script");
    assert.ok(primeiro > 0 && primeiro < html.indexOf("</head>"));
    assert.ok(html.slice(primeiro).startsWith(`<script nonce="${NONCE}">if(document.cookie.split("; ").indexOf("_gj_${MARCA}=${m[1]}")<0)`), html.slice(primeiro, primeiro + 200));
    assert.match(html, MEDIDOR);
    vistas.add(titulo(html));
  }
  assert.equal(vistas.size, 3);
  assert.deepEqual(pedidos, [], "na Girumo o cookie não tem domínio: nada a ler");
});

test("no domínio de links e no do site, o cookie é do domínio da loja, sem a marca", async () => {
  for (const [caminho, host] of [["/s/_dominio/vip", "links.loja-exemplo.com.br"], ["/s/_raiz/vip", "www.loja-exemplo.com.br"]]) {
    const { abrir } = cenario();
    const { cookies, html, r } = await abrir({ caminho, host });
    assert.equal(r.status, 200, host);
    assert.equal(cookies.length, 1, host);
    assert.match(cookies[0], /^_gj=[0-9a-hjkmnp-tv-z]{26}; path=\/; max-age=34560000; samesite=lax; secure; domain=loja-exemplo\.com\.br$/);
    assert.match(html, CONFERE);
  }
});

test("quem já tem a chave vê sempre a opção dela, sem cookie novo nem trecho", async () => {
  const { abrir, pedidos } = cenario();
  for (const opcao of [0, 1]) {
    const { html, cookies } = await abrir({ cookie: `x=1; _gj_${MARCA}=${chaveDaOpcao(opcao)}` });
    assert.equal(titulo(html).includes(opcao ? OUTRA : PUBLICADA), true);
    assert.deepEqual(cookies, []);
    assert.doesNotMatch(html, CONFERE);
  }
  const noSite = await abrir({ caminho: "/s/_raiz/vip", host: "www.loja-exemplo.com.br", cookie: `_gj=${chaveDaOpcao(1)}` });
  assert.ok(titulo(noSite.html).includes(OUTRA));
  assert.deepEqual(pedidos, []);
});

test("o ?gv= válido ganha do cookie, e o vencido ou de outra loja não", async () => {
  const { abrir } = cenario();
  const minuto = Math.floor(Date.now() / 60_000).toString(36);
  const doGv = chaveDaOpcao(1);
  const cookie = `_gj_${MARCA}=${chaveDaOpcao(0)}`;
  const vale = await abrir({ caminho: `/s/loja-a/vip?gv=${doGv}.${"1".repeat(26)}.${minuto}.${MARCA}`, cookie });
  assert.ok(titulo(vale.html).includes(OUTRA));
  assert.match(vale.cookies[0], new RegExp(`^_gj_${MARCA}=${doGv};`));
  const torto = await abrir({ caminho: `/s/loja-a/vip?gv=${doGv}.${"1".repeat(26)}.${minuto}.outraloja`, cookie });
  assert.ok(titulo(torto.html).includes(PUBLICADA));
  assert.deepEqual(torto.cookies, []);
});

test("a opção é texto: HTML escrito nela sai escapado", async () => {
  const { html } = await cenario().abrir({ cookie: `_gj_${MARCA}=${chaveDaOpcao(2)}` });
  assert.ok(!html.includes("<script>alert(1)"));
  assert.ok(titulo(html).includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("robô, HEAD, Jornada desligada e página com filhos: a publicada, sem cookie", async () => {
  const casos: [string, Cenario, Parameters<ReturnType<typeof cenario>["abrir"]>[0]][] = [
    ["robô", {}, { headers: { "user-agent": "Googlebot/2.1" } }],
    ["HEAD", {}, { method: "HEAD" }],
    ["sem Jornada", { semJornada: true }, {}],
    ["com filhos", { filhos: true }, {}],
  ];
  for (const [nome, o, p] of casos) {
    const { html, cookies, r } = await cenario(o).abrir(p);
    assert.equal(r.status, 200, nome);
    assert.deepEqual(cookies, [], nome);
    if (p?.method !== "HEAD") assert.ok(titulo(html).includes(PUBLICADA), nome);
    assert.doesNotMatch(html, CONFERE, nome);
  }
});

/** Sem o medidor, e com o `window.Girumo` ocupado: a etiqueta que vem dentro do chat também não começa. */
function foraDaConta(html: string, nome: string) {
  assert.ok(titulo(html).includes(PUBLICADA), nome);
  assert.doesNotMatch(html, MEDIDOR, nome);
  assert.match(html, /<head>[^]*window\.Girumo=\{visita:/, nome);
  assert.doesNotMatch(html, CONFERE, nome);
}

test("gsem=1 (navegador que nega cookie): publicada, sem cookie e sem medir", async () => {
  const { r, html, cookies } = await cenario().abrir({ caminho: "/s/loja-a/vip?utm_source=x&gsem=1" });
  assert.equal(r.status, 200);
  assert.deepEqual(cookies, []);
  foraDaConta(html, "gsem");
});

test("prefetch sem chave e domínios que não deram para ler: publicada e fora da conta", async () => {
  const pre = await cenario().abrir({ headers: { "sec-purpose": "prefetch;prerender" } });
  assert.deepEqual(pre.cookies, []);
  foraDaConta(pre.html, "prefetch");
  const sem = await cenario({ semHosts: true }).abrir({ caminho: "/s/_raiz/vip", host: "www.loja-exemplo.com.br" });
  assert.equal(sem.r.status, 200);
  assert.deepEqual(sem.cookies, []);
  foraDaConta(sem.html, "sem hosts");
});
