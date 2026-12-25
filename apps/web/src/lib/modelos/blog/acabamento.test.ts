import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { montarContexto, type EntradaDoContexto } from "../contexto";
import { lerMarca } from "../marca";
import type { BlocoRico } from "../tipos";
import { modeloArtigo } from "./artigo";
import { blocosDoArtigo } from "./blocos";
import { EXEMPLO_DO_ARTIGO } from "./exemplo";
import { modeloBlog } from "./lista";
import { autor } from "./moldura";

const marca = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" });

function contexto(o: Partial<EntradaDoContexto> = {}) {
  return montarContexto({
    modelo: modeloArtigo, modo: "publica", conteudo: EXEMPLO_DO_ARTIGO, marca, lugar: { uso: "principal", loja: "loja-exemplo" },
    escondidas: [], caminho: "/blog/atual", moldura: { conteudo: modeloBlog.exemplo, escondidas: [] },
    ...o,
  });
}

/** O texto do exemplo e a caixa de quem escreve, como saem. O tema e o cabeçalho ficam de fora de propósito. */
const marcaDoTexto = (modo: "publica" | "previa") => {
  const c = contexto({ modo });
  const html = blocosDoArtigo(c, c.conteudo.corpo as BlocoRico[]).html + autor(c.moldura);
  return createHash("sha256").update(html).digest("hex");
};

test("o artigo de exemplo sai byte a byte como antes", () => {
  assert.equal(marcaDoTexto("publica"), "4e9dfc8e5d45893610427ae9c66b0201eb43bdfd199e7391ae1d1a49cd22cde4");
  assert.equal(marcaDoTexto("previa"), "a05622622f0e1b4e9b1a20f70c4c2f280a154aeb5e3b135e7658e5e98a024d74");
});
