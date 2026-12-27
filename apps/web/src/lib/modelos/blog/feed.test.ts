import assert from "node:assert/strict";
import { test } from "node:test";

import { lerMarca } from "../marca";
import type { ArtigoNaLista } from "../tipos";
import { caminhoDoFeed, feedDoBlog, type DadosDoFeed } from "./feed";

const artigo = (caminho: string, o: Partial<ArtigoNaLista> = {}): ArtigoNaLista => ({
  caminho, titulo: `Título de ${caminho}`, texto: "Resumo", categoria: "Dicas", autor: "", capa: null,
  publicadoEm: "2026-10-31T12:00:00-03:00", atualizadoEm: "2026-10-31T12:00:00-03:00", minutos: 4, ...o,
});
const feed = (o: Partial<DadosDoFeed> = {}) => feedDoBlog({
  site: "https://loja-exemplo.test", blog: "/blog", titulo: "Blog · {loja}", descricao: "Guias da {loja}", marca: lerMarca({ nome: "Loja Exemplo" }),
  artigos: [artigo("/blog/dois"), artigo("/blog/um")], publicadaEm: "2026-11-01T10:00:00.123456+00:00", ...o,
});
const todos = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, "g"))].map((m) => m[1]);

test("o feed diz de qual blog é, com o nome da loja, e traz cada artigo com o endereço inteiro dele, na ordem da lista", () => {
  assert.equal(feed({ artigos: [artigo("/blog/dois", { atualizadoEm: "2026-11-02T09:00:00.000Z" })] }), [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="pt-BR">',
    "<title>Blog · Loja Exemplo</title>",
    "<subtitle>Guias da Loja Exemplo</subtitle>",
    '<link rel="self" href="https://loja-exemplo.test/blog/feed.xml"/>',
    '<link rel="hub" href="https://pubsubhubbub.appspot.com/"/>',
    '<link rel="alternate" type="text/html" href="https://loja-exemplo.test/blog"/>',
    "<id>https://loja-exemplo.test/blog</id>",
    "<updated>2026-11-02T09:00:00.000Z</updated>",
    "<author><name>Loja Exemplo</name></author>",
    "<entry>",
    "<title>Título de /blog/dois</title>",
    '<link href="https://loja-exemplo.test/blog/dois"/>',
    "<id>https://loja-exemplo.test/blog/dois</id>",
    "<published>2026-10-31T15:00:00.000Z</published>",
    "<updated>2026-11-02T09:00:00.000Z</updated>",
    "<summary>Resumo</summary>",
    "</entry>",
    "</feed>",
    "",
  ].join("\n"));
  assert.deepEqual(todos(feed(), "id"), ["https://loja-exemplo.test/blog", "https://loja-exemplo.test/blog/dois", "https://loja-exemplo.test/blog/um"]);
});

test("o dia do feed é o do artigo que mudou por último, esteja onde estiver; sem artigo, o da página do blog; sem ela, nenhum no futuro", () => {
  const artigos = [artigo("/blog/novo"), artigo("/blog/velho", { atualizadoEm: "2026-11-05T08:00:00-03:00" }), artigo("/blog/antes", { atualizadoEm: undefined })];
  assert.deepEqual(todos(feed({ artigos }), "updated"), ["2026-11-05T11:00:00.000Z", "2026-10-31T15:00:00.000Z", "2026-11-05T11:00:00.000Z", "2026-10-31T15:00:00.000Z"]);
  assert.deepEqual(todos(feed({ artigos: [] }), "updated"), ["2026-11-01T10:00:00.123Z"]);
  assert.deepEqual(todos(feed({ artigos: [], publicadaEm: null }), "updated"), ["1970-01-01T00:00:00.000Z"]);
});

test("texto da loja não quebra o arquivo: sinal de marcação, quebra de linha do Word, meio emoji e nome com `$&`", () => {
  const xml = feed({
    titulo: 'Dicas & "truques" <b>', descricao: "", marca: lerMarca({ nome: "Loja $& Cia" }),
    artigos: [artigo("/blog/um", { titulo: "Uma linha\u000boutra \ud83d", texto: "" })],
  });
  assert.match(xml, /<title>Dicas &amp; &quot;truques&quot; &lt;b&gt;<\/title>/);
  assert.match(xml, /<title>Uma linha outra \ufffd<\/title>/);
  assert.match(xml, /<name>Loja \$&amp; Cia<\/name>/);
  assert.doesNotMatch(xml, /<subtitle>|<summary>|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
});

test("só os cem mais novos entram; blog na raiz tem o feed na raiz", () => {
  const muitos = Array.from({ length: 130 }, (_, i) => artigo(`/blog/${i}`));
  const ids = todos(feed({ artigos: muitos }), "id");
  assert.deepEqual([ids.length, ids[1], ids.at(-1)], [101, "https://loja-exemplo.test/blog/0", "https://loja-exemplo.test/blog/99"]);
  assert.deepEqual(["/", "/blog"].map(caminhoDoFeed), ["/feed.xml", "/blog/feed.xml"]);
  assert.match(feed({ blog: "/" }), /rel="self" href="https:\/\/loja-exemplo\.test\/feed\.xml"[\s\S]*<id>https:\/\/loja-exemplo\.test\/<\/id>/);
});
