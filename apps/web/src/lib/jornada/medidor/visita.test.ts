// apps/web/src/lib/jornada/medidor/visita.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { classificarEntrada } from "../entrada";
import { lerPacote } from "../pacote";
import { abrirArmario } from "./chave";
import { G, S, S2, janelaFalsa } from "./falsos";
import { chegar, entradaDaUrl, gravarVisita, lerVisita, novaDireta, type Guardada, type NaChegada } from "./visita";

const AGORA = Date.UTC(2026, 11, 24, 12);
const HOSTS = ["loja-exemplo.com.br", "links.loja-exemplo.com.br", "www.girumo.com.br", "pagar.loja-exemplo.com.br"];
const ANUNCIO = "https://loja-exemplo.com.br/kit?utm_source=ig&utm_medium=paid&utm_campaign=Ver%C3%A3o&fbclid=Abc";
const DO_CHAT = "https://loja-exemplo.com.br/tabela?utm_source=chat-girumo&utm_campaign=chat";

function cenario() {
  const w = janelaFalsa();
  const a = abrirArmario(w, "", null);
  const chega = (muda: Partial<NaChegada>): Guardada => {
    const v = chegar({
      armario: a, href: "https://loja-exemplo.com.br/", referrer: "", superficie: "site", recarga: false, hosts: HOSTS,
      gv: null, g: G, agora: AGORA, nova: () => S2, ...muda,
    });
    gravarVisita(a, v);
    return v;
  };
  return { w, a, chega };
}

test("a entrada sai da URL e do referrer, no formato que o coletor aceita", () => {
  const e = entradaDaUrl(`${ANUNCIO}&utm_content=nome%0Aquebrado&ad_id=120210000000000000&gclid=&email=ana@exemplo.com`, "https://L.instagram.com/x?y=1", "site");
  assert.deepEqual(e, {
    w: "site", h: "loja-exemplo.com.br", p: "/kit", r: "l.instagram.com",
    u: { s: "ig", m: "paid", c: "Verão", n: "nome quebrado" }, a: "120210000000000000", x: { fbclid: "Abc" },
  });
  assert.deepEqual(entradaDaUrl("https://loja-exemplo.com.br/?origem=grupo-vip&ad_id=12x", "android-app://com.x", "pagina"), {
    w: "pagina", h: "loja-exemplo.com.br", p: "/", u: { s: "grupo-vip" },
  });
  assert.equal(entradaDaUrl("file:///c:/kit.html", "", "site"), null);
  const pacote = { v: 1, k: "gs_0123456789abcdef", g: G, s: S, c: 0, d: "c", o: e, e: [{ i: "0123456789abcdef", t: "pagina", a: AGORA, h: "loja-exemplo.com.br", p: "/kit" }] };
  assert.equal(lerPacote(JSON.stringify(pacote)).ok, true);
  assert.equal(classificarEntrada(e!).tipo, "pago");
});

test("utm_id vai como os outros; quem olha se é o número da Meta é o servidor", () => {
  const u = (query: string) => entradaDaUrl(`https://loja-exemplo.com.br/?${query}`, "", "site")?.u;
  const id = "120210000000000001";
  assert.deepEqual(u(`utm_source=ig&utm_id=${id}`), { s: "ig", i: id });
  assert.deepEqual(u("utm_source=ig&utm_id=verao-2026"), { s: "ig", i: "verao-2026" });
  assert.deepEqual(u("utm_source=ig"), { s: "ig" });
  const e = entradaDaUrl(`https://loja-exemplo.com.br/kit?utm_source=ig&utm_medium=feed&utm_id=${id}&fbclid=Abc`, "", "site")!;
  const pacote = { v: 1, k: "gs_0123456789abcdef", g: G, s: S, c: 0, d: "c", o: e, e: [{ i: "0123456789abcdef", t: "pagina", a: AGORA, h: "loja-exemplo.com.br", p: "/kit" }] };
  assert.equal(lerPacote(JSON.stringify(pacote)).ok, true);
  assert.equal(classificarEntrada(e).tipo, "pago");
});

test("primeira visita nasce com a entrada inteira; a segunda página continua a mesma", () => {
  const { w, chega } = cenario();
  const v = chega({ href: ANUNCIO, referrer: "https://l.instagram.com/" });
  assert.equal(v.chave, S2);
  assert.equal(v.o?.u?.s, "ig");
  assert.match(w.potes._gjv, new RegExp(`^${S2}\\.[0-9a-f]{8}$`));
  assert.match(w.escritos[0], /max-age=1800/);
  const depois = chega({ href: "https://loja-exemplo.com.br/tabela", referrer: ANUNCIO, agora: AGORA + 60_000, nova: () => S });
  assert.equal(depois.chave, S2);
  assert.equal(depois.marca, v.marca);
  assert.equal(depois.o?.u?.s, "ig");
});

test("link de dentro com UTM própria não muda a origem: referrer da loja, da Girumo ou o toque há menos de 2 minutos", () => {
  for (const [referrer, toque] of [["https://loja-exemplo.com.br/", false], ["https://www.girumo.com.br/", false], ["", true]] as const) {
    const { a, chega } = cenario();
    const v = chega({ href: ANUNCIO, referrer: "https://l.instagram.com/", nova: () => S });
    if (toque) gravarVisita(a, { ...v, t: AGORA });
    const chat = chega({ href: DO_CHAT, referrer, agora: AGORA + 60_000 });
    assert.equal(chat.chave, S, referrer);
    assert.equal(chat.marca, v.marca);
    // Recarregar a página do link, sem referrer e fora dos 2 minutos, também não.
    assert.equal(chega({ href: DO_CHAT, referrer: "", recarga: true, agora: AGORA + 10 * 60_000 }).chave, S);
  }
});

test("de fora com outra campanha abre outra visita; o toque vencido também conta como de fora", () => {
  const { a, chega } = cenario();
  const v = chega({ href: ANUNCIO, nova: () => S });
  gravarVisita(a, { ...v, t: AGORA });
  const outra = chega({ href: "https://loja-exemplo.com.br/?utm_source=google&gclid=G1", agora: AGORA + 3 * 60_000 });
  assert.equal(outra.chave, S2);
  assert.equal(outra.o?.x?.gclid, "G1");
});

test("recarregar a página do anúncio não abre outra visita nem devolve o crédito a ele", () => {
  const { a, chega } = cenario();
  chega({ href: ANUNCIO, referrer: "https://l.instagram.com/", nova: () => S });
  // Nesta mesma aba nasceu uma direta (30 minutos parada), ou outra aba abriu a de outro anúncio.
  gravarVisita(a, { g: G, chave: G, marca: "", ultima: AGORA });
  assert.equal(chega({ href: ANUNCIO, referrer: "https://l.instagram.com/", recarga: true }).chave, G);
});

test("parada há 30 minutos, chegando de dentro: a nova nasce direto, sem UTM e sem referrer", () => {
  const { w, a, chega } = cenario();
  gravarVisita(a, { ...chega({ href: ANUNCIO, nova: () => S }), t: 0 });
  w.potes = {}; // o cookie venceu
  const v = chega({ href: DO_CHAT, referrer: "https://loja-exemplo.com.br/", agora: AGORA + 31 * 60_000 });
  assert.equal(v.chave, S2);
  assert.deepEqual(v.o, { w: "site", h: "loja-exemplo.com.br", p: "/tabela" });
  assert.equal(v.marca, "");
  assert.deepEqual(novaDireta(G, S, "https://loja-exemplo.com.br/x?utm_source=ig", "site", AGORA), {
    g: G, chave: S, marca: "", ultima: AGORA, o: { w: "site", h: "loja-exemplo.com.br", p: "/x" },
  });
});

test("gv: a visita e o visitante são os dele, e a UTM do botão não conta", () => {
  const { chega } = cenario();
  chega({ href: ANUNCIO, nova: () => S2 });
  const v = chega({ href: "https://loja-exemplo.com.br/?utm_source=bio-loja", gv: { visitante: S, visita: G } });
  assert.deepEqual([v.g, v.chave, v.marca, v.m], [S, G, "", ""]);
  assert.deepEqual(v.o, { w: "site", h: "loja-exemplo.com.br", p: "/" });
});

test("o cookie, dos outros endereços da loja, vale mais que o localStorage; visita de outro visitante não vale", () => {
  const { w, a } = cenario();
  gravarVisita(a, { g: G, chave: S, marca: "", ultima: AGORA - 1000 });
  w.potes._gjv = `${S2}.0011aabb`;
  assert.deepEqual(lerVisita(a, G, AGORA), { g: G, chave: S2, marca: "0011aabb", ultima: AGORA });
  w.potes = {};
  assert.equal(lerVisita(a, G, AGORA)?.chave, S);
  assert.equal(lerVisita(a, S, AGORA), null);
  for (const torto of ["{", "null", "[]", '{"g":1}']) {
    w.local.girumo_v = torto;
    assert.equal(lerVisita(a, G, AGORA), null, torto);
  }
});
