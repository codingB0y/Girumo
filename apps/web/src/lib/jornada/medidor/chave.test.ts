// apps/web/src/lib/jornada/medidor/chave.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { isFirstPartyHost } from "../../custom-domains/host";
import { abrirArmario, dominioDoCookie, gravarChave, gravarResposta, lerChave, lerResposta, respostaNoPacote, sufixoDaLoja } from "./chave";
import { G, S, janelaFalsa } from "./falsos";

test("sufixo: só no host da Girumo, que é o mesmo para todas as lojas", () => {
  assert.equal(sufixoDaLoja("www.girumo.com.br", true, "abcd1234"), "_abcd1234");
  assert.equal(sufixoDaLoja("app.girumo.com.br", false, "abcd1234"), "_abcd1234");
  assert.equal(sufixoDaLoja("localhost", true, "abcd1234"), "_abcd1234");
  assert.equal(sufixoDaLoja("previa.vercel.app", true, "abcd1234"), "_abcd1234");
  // Domínio próprio da loja servido pela Girumo, e site da loja hospedado na Vercel.
  assert.equal(sufixoDaLoja("links.loja-exemplo.com.br", true, "abcd1234"), "");
  assert.equal(sufixoDaLoja("loja-exemplo.vercel.app", false, "abcd1234"), "");
  assert.equal(sufixoDaLoja("girumo.com.br.loja-exemplo.com.br", false, "abcd1234"), "");
});

test("os hosts da casa são os do middleware", () => {
  for (const h of ["localhost", "a.localhost", "127.0.0.1", "192.168.0.10", "www.girumo.com.br", "girumo.com.br", "app.hubflow.com.br", "x-y.vercel.app", "loja-exemplo.com.br", "vercel.app.loja-exemplo.com.br", "minhagirumo.com.br", "1a.com"]) {
    assert.equal(sufixoDaLoja(h, true, "a") !== "", isFirstPartyHost(h), h);
  }
});

test("domínio do cookie: o autorizado mais curto que contém a página, nunca o de outro", () => {
  const dominios = ["www.loja-exemplo.com.br", "loja-exemplo.com.br", "outra.com.br", "www.girumo.com.br"];
  assert.equal(dominioDoCookie("catalogo.loja-exemplo.com.br", dominios), "loja-exemplo.com.br");
  assert.equal(dominioDoCookie("www.loja-exemplo.com.br", dominios), "loja-exemplo.com.br");
  assert.equal(dominioDoCookie("loja-exemplo.com.br", dominios), "loja-exemplo.com.br");
  assert.equal(dominioDoCookie("localhost", dominios), null);
  assert.equal(dominioDoCookie("minhaloja-exemplo.com.br", dominios), null);
});

test("a chave mora no cookie e no localStorage; um repõe o outro", () => {
  const w = janelaFalsa();
  const a = abrirArmario(w, "", "loja-exemplo.com.br");
  assert.equal(lerChave(a), null);
  gravarChave(a, G);
  assert.equal(w.local.girumo_g, G);
  assert.match(w.escritos[0], new RegExp(`^_gj=${G}; path=/; max-age=34560000; samesite=lax; secure; domain=loja-exemplo.com.br$`));
  delete w.local.girumo_g;
  assert.equal(lerChave(a), G);
  w.potes = {};
  w.local.girumo_g = G;
  assert.equal(lerChave(a), G);
  // O cookie, que os outros endereços da loja também leem, vale mais que o `localStorage`, que é só deste.
  w.potes._gj = S;
  assert.equal(lerChave(a), S);
  w.potes._gj = "torta";
  assert.equal(lerChave(a), G);
});

test("cookie igual não é regravado: o Safari encurtaria o que o servidor pôs", () => {
  const w = janelaFalsa();
  w.potes._gj = G;
  gravarChave(abrirArmario(w, "", null), G);
  assert.deepEqual(w.escritos, []);
  assert.equal(w.local.girumo_g, G);
});

test("domínio recusado pelo navegador: grava só para a própria página", () => {
  const w = janelaFalsa();
  w.recusa = "loja.com.br";
  gravarChave(abrirArmario(w, "", "loja.com.br"), G);
  assert.equal(w.potes._gj, G);
  assert.doesNotMatch(w.escritos[1], /domain/);
});

test("navegador que nega tudo: nada lança e nada é lembrado", () => {
  const nega = { get localStorage(): Storage { throw new Error("negado"); }, document: { get cookie(): string { throw new Error("negado"); }, set cookie(_v: string) { throw new Error("negado"); } } };
  const a = abrirArmario(nega, "", null);
  gravarChave(a, G);
  gravarResposta(a, "1.3");
  assert.equal(lerChave(a), null);
  assert.equal(lerResposta(a), null);
});

test("duas lojas no mesmo host não se enxergam", () => {
  const w = janelaFalsa();
  const a = abrirArmario(w, "_aaaaaaaa", null);
  const b = abrirArmario(w, "_bbbbbbbb", null);
  gravarChave(a, G);
  assert.equal(lerChave(b), null);
  gravarChave(b, S);
  assert.deepEqual([lerChave(a), lerChave(b)], [G, S]);
  assert.deepEqual(Object.keys(w.potes), ["_gj_aaaaaaaa", "_gj_bbbbbbbb"]);
});

test("a resposta do aviso: `<1|2>.<versão>.<hora>` nos dois lugares, e vale a mais nova", () => {
  const w = janelaFalsa();
  const a = abrirArmario(w, "", null);
  gravarResposta(a, "2.7.t0abcd");
  assert.equal(w.local.girumo_c, "2.7.t0abcd");
  assert.equal(w.potes._gjc, "2.7.t0abcd");
  assert.equal(lerResposta(a), "2.7.t0abcd");
  const caso = (cookie: string, local: string, vale: string | null) => {
    w.potes._gjc = cookie;
    w.local.girumo_c = local;
    assert.equal(lerResposta(a), vale, `${cookie} | ${local}`);
  };
  caso("1.4.b", "2.4.a", "1.4.b");
  caso("1.4.a", "2.4.b", "2.4.b");
  // "10" em base 36 é maior que "z".
  caso("1.4.10", "2.4.z", "1.4.10");
  // Empate, com hora ou sem: "só medir".
  caso("1.4.a", "2.4.a", "2.4.a");
  caso("2.4", "1.4", "2.4");
  caso("1.4", "2.4", "2.4");
  // Sem hora vale zero.
  caso("2.4", "1.4.a", "1.4.a");
  caso("torta", "1.4.a", "1.4.a");
  for (const torta of ["3.1", "1", "1.x", "1.99999999999", "1.4.", "1.4.A", "1.4.a.b", ""]) caso(torta, torta, null);
});

test("a resposta no pacote: a hora vai junto; `pode` sem hora é o mais velho de todos, e `só medir` sem hora vale a do pacote", () => {
  assert.deepEqual(respostaNoPacote("1.4.t0abcd"), { c: 1, cv: 4, ct: parseInt("t0abcd", 36) });
  assert.deepEqual(respostaNoPacote("2.4.t0abcd"), { c: 2, cv: 4, ct: parseInt("t0abcd", 36) });
  assert.deepEqual(respostaNoPacote("1.4"), { c: 1, cv: 4, ct: 1 });
  assert.deepEqual(respostaNoPacote("2.4"), { c: 2, cv: 4, ct: undefined });
  // Loja sem aviso: não há versão a dizer, mas a hora vale.
  assert.deepEqual(respostaNoPacote("1.0.a"), { c: 1, cv: undefined, ct: 10 });
  // GPC e ninguém respondeu.
  assert.deepEqual(respostaNoPacote("2"), { c: 2, cv: undefined, ct: undefined });
  assert.deepEqual(respostaNoPacote("0"), { c: 0, cv: undefined, ct: undefined });
});
