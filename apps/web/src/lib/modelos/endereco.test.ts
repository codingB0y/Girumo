import assert from "node:assert/strict";
import { test } from "node:test";

import { formDaLoja, paraGravar } from "./dados-da-loja";
import { montarContexto } from "./contexto";
import { enderecoEmUmaLinha, lerMarca } from "./marca";
import { MODELOS_PRONTOS } from "./registro";

const ESCRITO = "Rua Exemplo, 100,\r\n\n  Centro  \nCidade Exemplo, SP";
const JUNTO = "Rua Exemplo, 100, Centro, Cidade Exemplo, SP";

test("o endereço com várias linhas continua assim no banco e vira uma linha só com vírgulas", () => {
  const marca = lerMarca({ endereco: "Rua Exemplo, 100\nCentro" });
  assert.equal(marca.endereco, "Rua Exemplo, 100\nCentro");
  const vazio = { pixel: null, ga4: null };
  assert.equal(paraGravar(formDaLoja(marca, vazio), { marca, rastreio: vazio }).marca.endereco, "Rua Exemplo, 100\nCentro");
  assert.equal(enderecoEmUmaLinha(lerMarca({ endereco: ESCRITO })), JUNTO);
  assert.equal(enderecoEmUmaLinha(lerMarca({})), "");
});

/** Onde cada modelo escreve o endereço dos Dados da loja. */
const COM_ENDERECO = ["loja", "produto", "catalogo", "quiz", "grupo-vip", "oferta", "blog", "artigo", "inicio"] as const;

for (const id of COM_ENDERECO) {
  test(`${id}: o endereço sai junto, sem quebra de linha crua`, () => {
    const { modelo } = MODELOS_PRONTOS[id]!;
    const html = modelo.corpo(montarContexto({
      modelo, modo: "previa", conteudo: modelo.exemplo, marca: lerMarca({ nome: "Loja Exemplo", endereco: ESCRITO }),
      lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
    }));
    assert.doesNotMatch(html, /100,(\r\n|\n)|Centro {2}|, *,/);
    // O Início separa a rua do bairro no quadro de onde fica; no resto da página, é uma linha só.
    assert.ok(html.includes(JUNTO), `${id} sem o endereço junto`);
  });
}

test("loja: o quadro do endereço sem texto próprio usa o dos Dados da loja, junto", () => {
  const { modelo } = MODELOS_PRONTOS.loja!;
  const html = modelo.corpo(montarContexto({
    modelo, modo: "previa", conteudo: { ...modelo.exemplo, endereco: "", endereco_titulo: "Nosso endereço" },
    marca: lerMarca({ nome: "Loja Exemplo", endereco: ESCRITO }), lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
  }));
  assert.ok(html.includes(`<div class="endereco"><b>Nosso endereço</b>${JUNTO}`));
});
