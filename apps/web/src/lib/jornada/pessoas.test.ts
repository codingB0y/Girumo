import assert from "node:assert/strict";
import { test } from "node:test";

import { lerBuscaDePessoas, lerFicha, lerPaginaDePessoas, lerPedidoDePessoas } from "./pessoas";

const agora = new Date("2026-12-24T12:00:00Z");
const ler = (q: string) => lerPedidoDePessoas(new URLSearchParams(q), agora);
const ID = "10a70000-0000-4000-8000-0000000000a1";
const PESSOA = {
  id: ID, anonima: false, nome: "Cliente Exemplo", telefone: "+5511900000000", codigo: "7K3F2", tipo: "pago",
  canal: "Instagram", campanha: "Natal", via: "cadastro", faixa: 5, visitas: 2,
  primeira: "2026-12-01T12:00:00+00:00", ultima: "2026-12-20T12:00:00+00:00", pedidos: 1, vendido: "100.00",
};

test("a lista de pessoas: número em texto vira número, e a que não visitou tem faixa nula", () => {
  const p = lerPaginaDePessoas({ pessoas: [PESSOA, { ...PESSOA, faixa: null, visitas: 0, tipo: null, canal: null }], proxima: null });
  assert.equal(p.pessoas[0].vendido, 100);
  assert.equal(p.pessoas[0].certeza, "telefone");
  assert.equal(p.pessoas[1].faixa, null);
  assert.throws(() => lerPaginaDePessoas({ pessoas: [{ ...PESSOA, anonima: null }], proxima: null }), /anonima/);
});

test("o erro de formato não leva o dado da pessoa", () => {
  try {
    lerPaginaDePessoas({ pessoas: [{ ...PESSOA, faixa: "Cliente Exemplo" }], proxima: null });
    assert.fail("devia recusar");
  } catch (e) {
    assert.doesNotMatch((e as Error).message, /Cliente|1190/);
  }
});

test("filtros, busca, cursor e limite", () => {
  const padrao = ler("");
  assert.ok(padrao.ok);
  assert.deepEqual(
    [padrao.pedido.filtro, padrao.pedido.busca, padrao.pedido.depois, padrao.pedido.limite], ["todos", null, null, 50]);
  const cheio = lerBuscaDePessoas({ filtro: "parou_3", q: " Ana ", depois: `1766577600000000_${ID}`, limite: 10, funil: "loja" }, agora);
  assert.ok(cheio.ok);
  assert.deepEqual([cheio.pedido.filtro, cheio.pedido.busca, cheio.pedido.limite, cheio.pedido.funil], ["parou_3", "Ana", 10, "loja"]);
  for (const q of ["filtro=parou_6", "filtro=x", "q=Ana", "depois=1", "depois=1_x", "limite=0", "limite=101", "limite=1.5", "funil=x"]) {
    assert.equal(ler(q).ok, false, q);
  }
  for (const corpo of [null, [], {}, { q: 1 }, { q: "a".repeat(101) }, { q: "Ana", tenant: "x" }, { q: "Ana", limite: 0 }]) {
    assert.equal(lerBuscaDePessoas(corpo, agora).ok, false, JSON.stringify(corpo));
  }
});

test("a ficha: null quando não existe; confere cada parte", () => {
  assert.equal(lerFicha(null), null);
  const ficha = {
    id: ID, anonima: false, nome: null, telefone: null, codigos: ["7K3F2"], aparelhos: ["celular"], temEmail: true,
    desde: PESSOA.primeira,
    visitas: [{
      id: ID, em: PESSOA.primeira, ate: PESSOA.primeira, medida: true, superficie: "site", entrada: "loja-exemplo.com.br/", tipo: "pago",
      canal: "Instagram", campanha: null, conjunto: null, anuncio: null, palavra: null, via: "codigo",
      fez: ["pagina", "sacola"], paginas: ["loja-exemplo.com.br/"], produtos: [], contato: null, whatsapp: null,
      sacola: PESSOA.primeira, pagamento: null, cidade: null, estado: null,
    }],
    grupos: [{ em: PESSOA.ultima, grupo: "Grupo VIP" }],
    pedidos: [{
      id: ID, pedidoId: ID, em: PESSOA.ultima, valor: "10.5", situacao: "paga", origem: "bling", primeira: true, contada: null,
      itens: [{ nome: "Kit", sku: null, quantidade: 1, preco: 10.5 }],
      ultimo: { via: "visita", certeza: "telefone", visitaId: ID, tipo: "pago", canal: "Instagram", campanha: null, conjunto: null, anuncio: null, palavra: null, pagina: null },
      primeiro: null,
    }],
  };
  assert.equal(lerFicha(ficha)?.pedidos[0].valor, 10.5);
  assert.equal(lerFicha(ficha)?.visitas[0].certeza, "confirmada");
  assert.throws(() => lerFicha({ ...ficha, grupos: null }), /grupos/);
});
