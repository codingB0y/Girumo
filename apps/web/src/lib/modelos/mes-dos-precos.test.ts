import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "./contexto";
import { lerMarca } from "./marca";
import { mesDeAgora } from "./partes";
import { MODELOS_PRONTOS } from "./registro";
import type { ProdutoNaPagina } from "./tipos";

const PRODUTO: ProdutoNaPagina = {
  sku: "101", produto: "p1", nome: "Conjunto", slug: "conjunto", preco: 100, precoPromocional: null, temEstoque: true, fotos: [], categoria: "Conjuntos",
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
};

test("o mês é o de Brasília, inclusive nas três primeiras horas UTC do dia 1º", () => {
  assert.equal(mesDeAgora(new Date("2027-01-01T02:59:00Z")), "dezembro de 2026");
  assert.equal(mesDeAgora(new Date("2027-01-01T03:00:00Z")), "janeiro de 2027");
});

for (const [id, campo] of [["loja", "nota_preco"], ["inicio", "nota_preco"], ["catalogo", "nota"]] as const) {
  test(`${id}: {mes} na observação dos preços vira o mês de hoje; sem a marca, o texto não muda`, () => {
    const { modelo } = MODELOS_PRONTOS[id]!;
    const desenhar = (texto: string) => modelo.corpo(montarContexto({
      modelo, modo: "publica", conteudo: { ...modelo.exemplo, [campo]: texto }, marca: lerMarca({ nome: "Loja Exemplo" }),
      lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos: [PRODUTO],
    }));
    assert.ok(desenhar("Preços de {mes}. Podem mudar.").includes(`Preços de ${mesDeAgora()}. Podem mudar.`));
    assert.match(desenhar("Preços de hoje."), /Preços de hoje\./);
  });
}
