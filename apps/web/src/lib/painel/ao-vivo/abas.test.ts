import assert from "node:assert/strict";
import { test } from "node:test";

import { ABAS, abaDaUrl, abaInicial, buscaComAba, contadoresDasAbas } from "./abas";

test("abaDaUrl aceita só as abas que existem", () => {
  assert.deepEqual(ABAS, ["postando", "grupos"]);
  // A aba da Oferta Relâmpago saiu: link antigo com ?aba=relampago cai na regra da aba inicial.
  assert.equal(abaDaUrl("relampago"), null);
  assert.equal(abaDaUrl("postando"), "postando");
  assert.equal(abaDaUrl("grupos"), "grupos");
  assert.equal(abaDaUrl("x"), null);
  assert.equal(abaDaUrl("Grupos"), null);
  assert.equal(abaDaUrl(""), null);
  assert.equal(abaDaUrl(null), null);
});

test("abaInicial: post saindo, senão grupos", () => {
  assert.equal(abaInicial({ postSaindo: true }), "postando");
  assert.equal(abaInicial({ postSaindo: false }), "grupos");
});

const base = { post: null, grupos: 0 };

test("contador do Postando: placar só enquanto o post sai", () => {
  assert.equal(contadoresDasAbas({ ...base, post: { entregues: 27, total: 40, saindo: true } }).postando, "27/40");
  assert.equal(contadoresDasAbas({ ...base, post: { entregues: 40, total: 40, saindo: false } }).postando, null);
  assert.equal(contadoresDasAbas(base).postando, null);
});

test("contador dos Grupos: a quantidade, nada com zero", () => {
  assert.equal(contadoresDasAbas({ ...base, grupos: 58 }).grupos, "58");
  assert.equal(contadoresDasAbas({ ...base, grupos: 0 }).grupos, null);
});

test("buscaComAba mantém ao-vivo como chave nua e troca só o aba", () => {
  assert.equal(buscaComAba("?ao-vivo", "grupos"), "?ao-vivo&aba=grupos");
  assert.equal(buscaComAba("?ao-vivo&aba=postando", "grupos"), "?ao-vivo&aba=grupos");
  assert.equal(buscaComAba("?ao-vivo=&x=1", "postando"), "?ao-vivo&x=1&aba=postando");
  assert.equal(buscaComAba("", "postando"), "?aba=postando");
});

test("buscaComAba de /painel limpo e de ?ao-vivo antigo dá uma URL sem lixo", () => {
  assert.equal(buscaComAba("?", "grupos"), "?aba=grupos");
  assert.equal(buscaComAba("?ao-vivo", "grupos"), "?ao-vivo&aba=grupos");
});
