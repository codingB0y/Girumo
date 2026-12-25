import assert from "node:assert/strict";
import { test } from "node:test";

import type { Vitrine } from "@/lib/modelos/tipos";

import { criarGravacao } from "./gravacao";

const SEM_ORDEM = { resumo: null, selo: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [], descricaoDasFotos: {}, tituloNaBusca: null };
const VITRINE: Vitrine = { ...SEM_ORDEM, ordem: null };
const TEXTOS = { resumo: null, selo: "Novo", noKit: [], idades: null, video: null, nome: null, fotos: [], descricaoDasFotos: {}, tituloNaBusca: null };

function gravacao() {
  const g = criarGravacao();
  g.carregar([{ sku: "1", vitrine: VITRINE }, { sku: "2", vitrine: { ...VITRINE, visivel: false, ordem: 7 } }]);
  return g;
}

test("textos: sem mexer no visível, cada SKU guarda o seu; a ordem não vai no pedido", () => {
  const g = gravacao();
  assert.deepEqual(g.comTextos("1", { ...TEXTOS, visivel: null }), { ...SEM_ORDEM, selo: "Novo" });
  assert.deepEqual(g.comTextos("2", { ...TEXTOS, visivel: null }), { ...SEM_ORDEM, selo: "Novo", visivel: false });
  assert.equal(g.comTextos("2", { ...TEXTOS, visivel: true }).visivel, true);
});

test("a ordem pedida sai da frente depois de gravada, e a leitura seguinte mostra o que o servidor tem", () => {
  const g = gravacao();
  g.pedirOrdem("1", 10);
  g.pedirOrdem("2", 20);
  assert.deepEqual(g.ordensPendentes(), [["1", 10], ["2", 20]]);
  assert.equal(g.vista("1", VITRINE).ordem, 10);
  g.confirmarOrdem("1", 10);
  assert.equal(g.vista("1", VITRINE).ordem, 10);
  // Falhou o 2: continua pedido. Outra pessoa mudou o 1 no servidor.
  g.carregar([{ sku: "1", vitrine: { ...VITRINE, ordem: 99 } }, { sku: "2", vitrine: VITRINE }]);
  assert.equal(g.vista("1", VITRINE).ordem, 99);
  assert.equal(g.vista("2", VITRINE).ordem, 20);
});

test("gravar o que foi pedido antes não apaga um pedido mais novo; o salvar de textos não descarta o pedido", () => {
  const g = gravacao();
  g.pedirOrdem("1", 10);
  g.pedirOrdem("1", 30);
  g.confirmarOrdem("1", 10);
  assert.deepEqual(g.ordensPendentes(), [["1", 30]]);
  g.confirmar("1", { ...VITRINE, selo: "Novo", ordem: 10 });
  assert.deepEqual(g.ordensPendentes(), [["1", 30]]);
  assert.equal(g.vista("1", VITRINE).ordem, 30);
});

/** O banco das duas funções de `20261225240000_jornada_ordem_dos_produtos.sql`: cada escrita só troca a sua parte. */
function servidor() {
  let linha: Vitrine = { ...VITRINE, ordem: 5 };
  return {
    ler: () => [{ sku: "1", vitrine: linha }],
    textos: (vitrine: Omit<Vitrine, "ordem">) => (linha = { ...vitrine, ordem: linha.ordem }),
    ordem: (ordem: number) => void (linha = { ...linha, ordem }),
  };
}

for (const primeiro of ["o texto", "a ordem"]) {
  test(`duas abas, grava ${primeiro} primeiro: texto e ordem sobrevivem`, () => {
    const banco = servidor();
    const abaTexto = criarGravacao();
    const abaOrdem = criarGravacao();
    // As duas leram antes de qualquer uma gravar.
    abaTexto.carregar(banco.ler());
    abaOrdem.carregar(banco.ler());
    const salvarTexto = () => abaTexto.confirmar("1", banco.textos(abaTexto.comTextos("1", { ...TEXTOS, visivel: null })));
    const salvarOrdem = () => {
      abaOrdem.pedirOrdem("1", 40);
      for (const [sku, ordem] of abaOrdem.ordensPendentes()) {
        banco.ordem(ordem);
        abaOrdem.confirmarOrdem(sku, ordem);
      }
    };
    for (const salvar of primeiro === "o texto" ? [salvarTexto, salvarOrdem] : [salvarOrdem, salvarTexto]) salvar();
    assert.deepEqual(banco.ler()[0].vitrine, { ...VITRINE, selo: "Novo", ordem: 40 });
  });
}
