import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "./contexto";
import { enderecosMantidos } from "./endereco-mantido";
import type { MapaDoSite } from "./leitura";
import { lerMarca } from "./marca";
import { modeloDeTeste } from "./teste/modelo-de-teste";

/** O endereço antigo que continua abrindo. Caminhos inventados (repo público). */

const KIT = "/comprar/kit-exemplo";
const modelo = (id: string) => ({ modelo: { filhos: id === "produto" ? ("produto" as const) : undefined } });
const mapa = (o: Partial<MapaDoSite> = {}): MapaDoSite => ({
  paginas: { "/produto": "no_ar" }, modelos: { "/produto": "produto", "/kits": "produto", "/vip": "grupo-vip" }, redirecionamentos: {},
  mantidos: { [KIT]: "/produto/x" }, ...o,
});
const ler = (o?: Partial<MapaDoSite>) => {
  const { abre, visto, leva, destino } = enderecosMantidos(mapa(o), modelo);
  return { abre: Object.fromEntries(abre), visto: Object.fromEntries(visto), leva: Object.fromEntries(leva), destino };
};

test("o mantido abre o filho, e o caminho de dentro leva a ele", () => {
  const r = ler();
  assert.deepEqual([r.abre, r.visto, r.leva], [{ [KIT]: "/produto/x" }, { "/produto/x": KIT }, {}]);
  assert.equal(r.destino("/produto/x"), KIT);
  assert.equal(r.destino(KIT), KIT);
  assert.equal(r.destino("/produto/y"), "/produto/y");
});

test("sem linha mantida nada muda, com o mapa de antes também", () => {
  for (const mantidos of [undefined, {}]) {
    const r = ler({ mantidos });
    assert.deepEqual([r.abre, r.visto, r.leva, r.destino("/produto/x")], [{}, {}, {}, "/produto/x"]);
  }
});

test("página no próprio caminho vence dos dois lados, no ar ou pausada", () => {
  for (const situacao of ["no_ar", "pausada"] as const) {
    const noMantido = ler({ paginas: { "/produto": "no_ar", [KIT]: situacao } });
    assert.deepEqual([noMantido.abre, noMantido.visto, noMantido.leva], [{}, {}, {}], situacao);
    const noDestino = ler({ paginas: { "/produto": "no_ar", "/produto/x": situacao } });
    assert.deepEqual([noDestino.abre, noDestino.visto, noDestino.leva], [{}, {}, { [KIT]: "/produto/x" }], situacao);
  }
});

test("só vale para filho: sem uma de cima que atenda, ele responde como o de baixo, e nada leva a ele", () => {
  for (const [nome, o] of Object.entries<Partial<MapaDoSite>>({
    pausada: { paginas: { "/produto": "pausada" } },
    "não existe": { paginas: {} },
    "modelo sem filhos": { modelos: { "/produto": "grupo-vip" } },
    "modelo que o código não conhece": { modelos: {} },
  })) {
    const r = ler(o);
    assert.deepEqual([r.abre, r.visto, r.leva], [{ [KIT]: "/produto/x" }, {}, {}], nome);
    assert.equal(r.destino("/produto/x"), "/produto/x", nome);
  }
});

test("a página de cima mudou de endereço: o destino acompanha, e o caminho velho dela vai direto ao mantido", () => {
  const mudou = { paginas: { "/kits": "no_ar" as const }, redirecionamentos: { "/produto": "/kits", "/velho": "/produto/x" } };
  const r = ler(mudou);
  assert.deepEqual([r.abre, r.visto], [{ [KIT]: "/kits/x" }, { "/kits/x": KIT, "/produto/x": KIT }]);
  for (const c of ["/kits/x", "/produto/x"]) assert.equal(r.destino(c), KIT);
  // Gravado já com o caminho novo, o velho continua chegando num salto.
  assert.equal(ler({ ...mudou, mantidos: { [KIT]: "/kits/x" } }).destino("/produto/x"), KIT);
  // Virou página por si no caminho novo.
  assert.deepEqual(ler({ ...mudou, paginas: { "/kits": "no_ar", "/kits/x": "no_ar" } }).leva, { [KIT]: "/kits/x" });
  // Mudou para uma pausada, ou para a inicial, que não atende filhos: ninguém leva a ele.
  assert.deepEqual(ler({ ...mudou, paginas: { "/kits": "pausada" } }).visto, {});
  assert.deepEqual(ler({ paginas: { "/": "no_ar" }, modelos: { "/": "produto" }, redirecionamentos: { "/produto": "/" } }).visto, {});
});

test("a de cima mudou justamente para o endereço mantido: ele já é o de verdade, sem laço", () => {
  const r = ler({ paginas: { "/kits": "no_ar" }, redirecionamentos: { "/produto": "/kits" }, mantidos: { "/kits/x": "/produto/x" } });
  assert.deepEqual([r.abre, r.visto, r.leva, r.destino("/kits/x")], [{}, {}, {}, "/kits/x"]);
});

test("o produto mudou de slug: o mantido leva ao novo, e ao mantido do novo se houver", () => {
  const redirecionamentos = { "/produto/x": "/produto/y" };
  assert.deepEqual(ler({ redirecionamentos }).leva, { [KIT]: "/produto/y" });
  const dois = ler({ redirecionamentos, mantidos: { [KIT]: "/produto/x", "/comprar/kit-novo": "/produto/y" } });
  assert.deepEqual([dois.leva, dois.abre], [{ [KIT]: "/comprar/kit-novo" }, { "/comprar/kit-novo": "/produto/y" }]);
  assert.equal(dois.destino(KIT), "/comprar/kit-novo", "quem apontava para ele também vai direto");
  const direto = ler({ redirecionamentos: { "/produto/x": "/comprar/kit-novo" }, mantidos: { [KIT]: "/produto/x", "/comprar/kit-novo": "/produto/y" } });
  assert.deepEqual(direto.leva, { [KIT]: "/comprar/kit-novo" });
});

test("dois mantidos que chegam ao mesmo filho: um só fica, e o outro leva a ele", () => {
  const r = ler({
    paginas: { "/kits": "no_ar" }, redirecionamentos: { "/produto": "/kits" }, mantidos: { "/a": "/produto/x", "/b": "/kits/x" },
  });
  assert.deepEqual([r.abre, r.leva], [{ "/b": "/kits/x" }, { "/a": "/b" }]);
  for (const c of ["/a", "/produto/x", "/kits/x"]) assert.equal(r.destino(c), "/b", c);
});

test("o mantido no lugar de outro produto: cada um com o seu, sem laço", () => {
  const r = ler({ mantidos: { "/velho": "/produto/b", "/produto/b": "/produto/a" } });
  assert.deepEqual(r.abre, { "/velho": "/produto/b", "/produto/b": "/produto/a" });
  assert.deepEqual(r.visto, { "/produto/b": "/velho", "/produto/a": "/produto/b" });
});

test("redirecionamento que dá a volta no banco, ou linha torta, não prende nem leva para fora", () => {
  const volta = ler({ paginas: {}, redirecionamentos: { "/produto/x": "/a", "/a": "/produto/x" } });
  assert.deepEqual([volta.leva, volta.visto], [{}, {}]);
  for (const [m, para] of [[KIT, "//evil.test"], ["/Torto.html", "/produto/x"]]) {
    const r = ler({ mantidos: { [m]: para } });
    assert.deepEqual([r.abre, r.visto, r.leva], [{}, {}, {}]);
  }
});

test("o link sai com o mantido nos três lugares; sem o mapa (prévia, galeria, comparador), como sempre", () => {
  const vistos = enderecosMantidos(mapa(), modelo).visto;
  const base = { modelo: modeloDeTeste, conteudo: {}, marca: lerMarca({ nome: "Loja Exemplo" }), escondidas: [], modo: "publica" as const };
  for (const [uso, prefixo] of [["girumo", "/s/loja-a"], ["links", "/s"], ["principal", ""]] as const) {
    const lugar = { uso, loja: "loja-a" };
    const c = montarContexto({ ...base, lugar, mapa: { paginas: {}, redirecionamentos: {}, vistos } });
    assert.equal(c.endereco("/produto/x"), `${prefixo}${KIT}`);
    assert.equal(c.endereco("/produto/y"), `${prefixo}/produto/y`);
    assert.equal(c.moldura.endereco("/produto/x"), `${prefixo}${KIT}`);
    assert.equal(montarContexto({ ...base, lugar }).endereco("/produto/x"), `${prefixo}/produto/x`);
  }
});

test("o caminho novo do produto redireciona para o próprio mantido: ele continua abrindo", () => {
  const r = ler({ paginas: { "/kits": "no_ar" }, redirecionamentos: { "/produto": "/kits", "/kits/x": KIT } });
  assert.deepEqual([r.abre, r.leva], [{ [KIT]: "/kits/x" }, {}]);
  for (const c of ["/kits/x", "/produto/x"]) assert.equal(r.destino(c), KIT, c);
});

test("dois mantidos que levam um ao outro pela página de cima, volta que o banco não vê: nenhum leva a si mesmo", () => {
  const r = ler({
    paginas: { "/kits": "no_ar" }, redirecionamentos: { "/produto": "/kits", "/kits/a": "/k2", "/kits/b": "/k1" },
    mantidos: { "/k1": "/produto/a", "/k2": "/produto/b" },
  });
  assert.deepEqual([r.leva, Object.keys(r.abre)], [{ "/k2": "/k1" }, ["/k1"]]);
  assert.equal(r.destino("/k2"), "/k1");
});

test("cadeia comum que termina no mantido vai direto a ele", () => {
  assert.equal(ler({ redirecionamentos: { "/a": "/b", "/b": KIT } }).destino("/b"), KIT);
});
