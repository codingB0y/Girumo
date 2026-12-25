import assert from "node:assert/strict";
import { test } from "node:test";

import type { Conteudo } from "../tipos";
import { prateleirasDaLoja, prateleirasEscritas } from "./prateleiras";

const CONTEUDO: Conteudo = {
  destaque_titulo: "Vitrine principal", destaque_menu: "Principais", destaque_produtos: ["a"],
  prateleiras: [
    { titulo: "Linha de inverno", menu: "Inverno", bolha_nome: "Frio", produtos: ["b"] },
    { titulo: "Linha de verão", menu: "Verão", produtos: ["c"] },
    { titulo: "Acessórios", produtos: ["d"] },
    { produtos: ["e"] },
    { titulo: "Quinta, que a Loja não desenha", produtos: ["f"] },
  ],
};

test("cada prateleira com o id da seção e o nome na ordem bolha, menu, título", () => {
  assert.deepEqual(prateleirasDaLoja(CONTEUDO, []), [
    { id: "destaque", nome: "Principais", skus: ["a"] },
    { id: "p-1", nome: "Frio", skus: ["b"] },
    { id: "p-2", nome: "Verão", skus: ["c"] },
    { id: "p-3", nome: "Acessórios", skus: ["d"] },
  ]);
});

test("sem nome no menu, a principal usa o título; prateleira escondida não entra", () => {
  assert.equal(prateleirasDaLoja({ ...CONTEUDO, destaque_menu: "" }, [])[0]!.nome, "Vitrine principal");
  assert.deepEqual(prateleirasDaLoja(CONTEUDO, ["destaque"]).map((p) => p.id), ["p-1", "p-2", "p-3"]);
  assert.deepEqual(prateleirasDaLoja(CONTEUDO, ["prateleiras"]).map((p) => p.id), ["destaque"]);
  assert.deepEqual(prateleirasDaLoja({}, []), []);
});

test("o id conta a posição na lista escrita, mesmo quando a de cima não tem produto", () => {
  assert.deepEqual(prateleirasEscritas({ prateleiras: [{}, { titulo: "B" }] }).map((p) => p.id), ["p-1", "p-2"]);
});
