import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import type { BlocoRico } from "../tipos";
import { modeloArtigo } from "./artigo";
import { blocosDoArtigo } from "./blocos";
import { EXEMPLO_DO_ARTIGO } from "./exemplo";
import { autor } from "./moldura";

// Fotografia do texto do artigo de exemplo: um bloco novo não pode mudar o que a página já desenhava.
test("o artigo de exemplo desenha o mesmo texto de sempre", () => {
  const c = montarContexto({
    modelo: modeloArtigo, modo: "publica", conteudo: modeloArtigo.exemplo,
    marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001", cnpj: "00000000000191", endereco: "Rua de Exemplo, 1" }),
    lugar: { uso: "principal", loja: "loja-exemplo" }, escondidas: [], caminho: "/blog/atual",
    mapa: { paginas: { "/": "no_ar", "/blog": "no_ar" }, redirecionamentos: {} },
    moldura: { conteudo: modeloArtigo.moldura!.exemplo, escondidas: [] },
  });
  const html = blocosDoArtigo(c, EXEMPLO_DO_ARTIGO.corpo as BlocoRico[]).html + autor(c.moldura);
  assert.equal(createHash("sha256").update(html).digest("hex"), "4e9dfc8e5d45893610427ae9c66b0201eb43bdfd199e7391ae1d1a49cd22cde4");
});
