// apps/web/src/lib/modelos/buscadores.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { avisarBuscadores, chaveDosAvisos } from "./buscadores";
import type { DominiosAtivos } from "./publicar";

/** O que sai para os buscadores quando uma página muda, e o que não sai. Loja inventada. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const CHAVE = chaveDosAvisos(LOJA);
const SITE: DominiosAtivos = { links: "links.loja-exemplo.test", site: "loja-exemplo.test", frente: null };
const naFrente = (...frente: string[]): DominiosAtivos => ({ ...SITE, frente });

type Pagina = Parameters<typeof avisarBuscadores>[2];
type Caso = {
  dominios?: DominiosAtivos;
  /** Onde a página está agora; ausente = no mesmo lugar. */
  caminho?: string;
  /** O que a busca pode mostrar depois da mudança. */
  naBusca?: string[];
  /** Os caminhos de blog no ar. */
  blog?: string[];
  recusa?: RegExp;
};

async function avisar(modelo: string, caminho: string, antes: Partial<Pagina> = {}, o: Caso = {}) {
  const saiu: { para: string; tipo: string; corpo: string }[] = [];
  const passos: string[] = [];
  const blog = o.blog ?? ["/blog"];
  await avisarBuscadores(LOJA, o.dominios ?? SITE, { modelo, caminho, situacao: "no_ar", busca: {}, ...antes }, o.caminho ?? caminho, {
    paraABusca: async (t) => {
      assert.equal(t, LOJA);
      passos.push("busca");
      return (o.naBusca ?? [caminho, ...blog]).map((c) => ({ caminho: c, publicadaEm: null }));
    },
    mapa: async (t) => {
      assert.equal(t, LOJA);
      passos.push("mapa");
      return {
        paginas: Object.fromEntries(blog.map((c) => [c, "no_ar" as const])), modelos: Object.fromEntries(blog.map((c) => [c, "blog"])), redirecionamentos: {},
      };
    },
    esperar: async (ms) => void passos.push(`espera ${ms}`),
    enviar: async (para, tipo, corpo) => {
      passos.push(new URL(para).hostname);
      if (o.recusa?.test(para)) throw new Error("HTTP 403");
      saiu.push({ para, tipo, corpo });
    },
  });
  const doIndexNow = saiu.find((s) => s.para === "https://api.indexnow.org/indexnow");
  const doFeed = saiu.find((s) => s.para === "https://pubsubhubbub.appspot.com/");
  assert.equal(saiu.length, Number(Boolean(doIndexNow)) + Number(Boolean(doFeed)), "um aviso para cada um, e mais nada");
  return {
    passos,
    indexNow: doIndexNow ? { ...(JSON.parse(doIndexNow.corpo) as { host: string; key: string; urlList: string[] }), tipo: doIndexNow.tipo } : null,
    feed: doFeed ? { ...Object.fromEntries(new URLSearchParams(doFeed.corpo)), tipo: doFeed.tipo } : null,
  };
}
const enderecos = async (...p: Parameters<typeof avisar>) => (await avisar(...p)).indexNow?.urlList ?? null;

test("a chave é da loja, tem o formato que o IndexNow aceita e não diz de quem é", () => {
  assert.match(CHAVE, /^[0-9a-f]{32}$/);
  assert.equal(CHAVE, chaveDosAvisos(LOJA));
  assert.notEqual(CHAVE, chaveDosAvisos("22222222-2222-4222-8222-222222222222"));
  assert.ok(!CHAVE.includes(LOJA.slice(0, 8)));
});

test("artigo novo: o IndexNow recebe o artigo e a lista; o hub, o feed, e só depois de o cache cair", async () => {
  const r = await avisar("artigo", "/blog/novo", { situacao: "rascunho" });
  assert.deepEqual(r.indexNow, {
    host: "loja-exemplo.test", key: CHAVE, urlList: ["https://loja-exemplo.test/blog/novo", "https://loja-exemplo.test/blog"], tipo: "application/json; charset=utf-8",
  });
  assert.deepEqual(r.feed, { "hub.mode": "publish", "hub.url": "https://loja-exemplo.test/blog/feed.xml", tipo: "application/x-www-form-urlencoded" });
  assert.deepEqual(r.passos, ["busca", "mapa", "api.indexnow.org", "espera 3000", "pubsubhubbub.appspot.com"]);
});

test("a lista do blog avisa o feed uma vez só; página que não é do blog, só o endereço dela", async () => {
  const lista = await avisar("blog", "/blog", {}, { naBusca: ["/", "/blog"] });
  assert.deepEqual([lista.indexNow?.urlList, lista.feed?.["hub.url" as never]], [["https://loja-exemplo.test/blog"], "https://loja-exemplo.test/blog/feed.xml"]);
  for (const [modelo, caminho] of [["grupo-vip", "/vip"], ["inicio", "/"], ["catalogo", "/catalogo"]]) {
    const r = await avisar(modelo, caminho);
    assert.deepEqual([r.indexNow?.urlList, r.feed], [[`https://loja-exemplo.test${caminho}`], null], modelo);
    assert.ok(!r.passos.includes("mapa"), modelo);
  }
});

test("saiu do ar ou da busca: quem estava nela é avisado; o que nunca esteve não sai daqui", async () => {
  const semEla = { naBusca: ["/blog"] };
  assert.deepEqual(await enderecos("grupo-vip", "/vip", {}, semEla), ["https://loja-exemplo.test/vip"]);
  assert.deepEqual(await enderecos("artigo", "/blog/a", {}, semEla), ["https://loja-exemplo.test/blog/a", "https://loja-exemplo.test/blog"]);
  for (const antes of [{ busca: { indexar: false } }, { situacao: "pausada" }, { situacao: "rascunho" }] as Partial<Pagina>[]) {
    for (const [modelo, caminho] of [["grupo-vip", "/vip"], ["artigo", "/blog/a"]]) {
      const r = await avisar(modelo, caminho, antes, semEla);
      assert.deepEqual([r.indexNow, r.feed, r.passos], [null, null, ["busca"]], `${caminho} ${JSON.stringify(antes)}`);
    }
  }
  // Voltou para a busca.
  assert.deepEqual(await enderecos("grupo-vip", "/vip", { busca: { indexar: false } }), ["https://loja-exemplo.test/vip"]);
});

test("mudou de endereço: o novo e o antigo, que agora leva a ele", async () => {
  assert.deepEqual(await enderecos("grupo-vip", "/vip", {}, { caminho: "/natal", naBusca: ["/natal"] }), ["https://loja-exemplo.test/vip", "https://loja-exemplo.test/natal"]);
  assert.deepEqual(await enderecos("grupo-vip", "/vip", { busca: { indexar: false } }, { caminho: "/natal", naBusca: [] }), null);
});

test("com o site da loja na frente, só o que ele busca na Girumo", async () => {
  const artigo = (dominios: DominiosAtivos) => avisar("artigo", "/blog/novo", {}, { dominios });
  for (const dominios of [naFrente(), naFrente("/", "/comprar/*")]) {
    const r = await artigo(dominios);
    assert.deepEqual([r.indexNow, r.feed], [null, null], JSON.stringify(dominios.frente));
  }
  const soArtigos = await artigo(naFrente("/blog/*"));
  assert.deepEqual([soArtigos.indexNow?.urlList, soArtigos.feed], [["https://loja-exemplo.test/blog/novo"], null], "a lista, e o feed com ela, são do site da loja");
  const tudo = await artigo(naFrente("/blog", "/blog/*"));
  assert.deepEqual([tudo.indexNow?.urlList.length, tudo.feed !== null], [2, true]);
});

test("nada a avisar: sem domínio do site, modelo que não existe mais, e a página que na busca vira as dos produtos", async () => {
  for (const [modelo, dominios] of [["grupo-vip", { ...SITE, site: null }], ["modelo-antigo", SITE], ["produto", SITE]] as [string, DominiosAtivos][]) {
    const r = await avisar(modelo, "/x", {}, { dominios });
    assert.deepEqual([r.indexNow, r.feed, r.passos], [null, null, []], modelo);
  }
});

test("sem a lista do blog no ar não há feed; com ela fora da busca, o feed é avisado sem ela", async () => {
  const semLista = await avisar("artigo", "/blog/a", {}, { blog: [] });
  assert.deepEqual([semLista.indexNow?.urlList, semLista.feed], [["https://loja-exemplo.test/blog/a"], null]);
  const listaEscondida = await avisar("artigo", "/blog/a", {}, { naBusca: ["/blog/a"] });
  assert.deepEqual([listaEscondida.indexNow?.urlList, listaEscondida.feed !== null], [["https://loja-exemplo.test/blog/a"], true]);
});

test("um que recusa não segura o outro, e o log não leva endereço", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const semIndexNow = await avisar("artigo", "/blog/a", {}, { recusa: /indexnow/ });
  assert.deepEqual([semIndexNow.indexNow, semIndexNow.feed !== null], [null, true]);
  const semFeed = await avisar("artigo", "/blog/a", {}, { recusa: /pubsubhubbub/ });
  assert.deepEqual([semFeed.indexNow !== null, semFeed.feed], [true, null]);
  assert.deepEqual(log.mock.calls.map((c) => c.arguments), [[`[site] aviso IndexNow ${LOJA}: HTTP 403`], [`[site] aviso feed ${LOJA}: HTTP 403`]]);
});
