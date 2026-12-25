import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "./contexto";
import { lerMarca } from "./marca";
import { modeloPronto } from "./registro";

const brinde = { sku: "10", nome: "Meia Exemplo", minimo: 100, foto: null };
const contexto = (id: string, modo: "publica" | "previa") => {
  const { modelo } = modeloPronto(id)!;
  return montarContexto({ modelo, modo, conteudo: modelo.exemplo, marca: lerMarca(null), lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], brinde });
};

test("o brinde chega só aos modelos que o mostram, no ar e na prévia", () => {
  for (const modo of ["publica", "previa"] as const) {
    for (const id of ["loja", "inicio", "produto"]) assert.deepEqual(contexto(id, modo).brinde, brinde, id);
    for (const id of ["oferta", "quiz", "catalogo"]) assert.equal(contexto(id, modo).brinde, null, id);
  }
});
