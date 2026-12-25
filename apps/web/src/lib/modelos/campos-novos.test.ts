import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "./contexto";
import { modeloInicio } from "./inicio";
import { modeloLoja } from "./loja";
import { lerMarca } from "./marca";
import { modeloProduto } from "./produto";
import type { Conteudo, ItemDeLista } from "./tipos";

/** Rascunho publicado antes dos campos novos, contra o mesmo com eles em branco: o HTML é o mesmo, byte a byte. */
const MENU: ItemDeLista[] = [
  { texto: "Atacado", destino: "link", link: { tipo: "pagina", caminho: "/atacado" } },
  { texto: "Perguntas", destino: "duvidas" },
];

for (const modelo of [modeloLoja, modeloProduto, modeloInicio]) {
  test(`${modelo.id}: quem não preenche os campos novos vê a mesma página`, () => {
    const desenhar = (menu: ItemDeLista[]) => modelo.corpo(montarContexto({
      modelo, modo: "publica", conteudo: { ...modelo.exemplo, menu } as Conteudo, marca: lerMarca({ nome: "Loja Exemplo" }),
      lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
    }));
    const antes = desenhar(MENU);
    assert.equal(desenhar(MENU.map((i) => ({ ...i, texto_gaveta: "" }))), antes);
    assert.match(antes, /href="\/s\/loja-exemplo\/atacado">Atacado/);
  });
}
