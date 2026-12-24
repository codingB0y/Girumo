import assert from "node:assert/strict";
import { test } from "node:test";

import { notaDoCliente, type EntradaDaNota, type VisitaDaNota } from "./nota";

/** Relógio parado: 24/12/2026, 12:00 em São Paulo (15:00 UTC). Dados inventados. */
const AGORA = new Date("2026-12-24T15:00:00Z");

const visita = (em: string, muda: Partial<VisitaDaNota> = {}): VisitaDaNota => ({
  em, medida: true, conversa: false, produtos: [], fez: [], sacola: null, pagamento: null, ...muda,
});
const nota = (muda: Partial<EntradaDaNota>) =>
  notaDoCliente({ agora: AGORA, visitas: [], compras: [], respondeuQuiz: false, ...muda });

const HOJE = "2026-12-24T13:00:00Z";
const ONTEM = "2026-12-23T13:00:00Z";

test("sem nada: frio, e a gente diz que sabe pouco", () => {
  assert.deepEqual(nota({}), { nota: "frio", pontos: 0, motivos: ["ainda sabemos pouco"], texto: "Frio: ainda sabemos pouco" });
  assert.deepEqual(nota({ visitas: [visita(HOJE)] }).motivos, ["ainda sabemos pouco"]);
  assert.equal(nota({ visitas: [visita(HOJE)] }).pontos, 2);
});

test("cada sinal vale o que a tabela diz, na ordem da tabela", () => {
  const r = nota({
    visitas: [
      visita("2026-12-20T13:00:00Z", { fez: ["frete"] }),
      visita("2026-12-21T13:00:00Z"),
      visita("2026-12-22T13:00:00Z"),
    ],
    compras: ["2026-10-05T12:00:00Z"],
  });
  // frete 3 + voltou 2 (2) + já comprou 3 + nesta semana 1 = 9
  assert.equal(r.pontos, 9);
  assert.equal(r.nota, "quente");
  assert.deepEqual(r.motivos, ["calculou o frete", "voltou 2 vezes", "já comprou em outubro", "veio nesta semana"]);
  assert.equal(r.texto, "Quente: calculou o frete, voltou 2 vezes, já comprou em outubro, veio nesta semana");
});

test("todos os motivos juntos saem na ordem", () => {
  const r = nota({
    visitas: [
      visita(ONTEM, { produtos: ["Vestido midi"] }),
      visita(HOJE, { fez: ["frete", "sacola"] }),
    ],
    respondeuQuiz: true,
    compras: ["2026-11-01T12:00:00Z"],
  });
  assert.deepEqual(r.motivos, [
    "calculou o frete", "deixou produto na sacola", "viu produto", "voltou 1 vez",
    "respondeu o quiz até o fim", "já comprou em novembro", "veio hoje",
  ]);
  assert.equal(r.pontos, 3 + 3 + 1 + 2 + 2 + 3 + 2);
});

test("sacola e pagamento são um sinal só; pagamento dá o nome", () => {
  for (const muda of [
    { sacola: HOJE, pagamento: HOJE }, { fez: ["sacola", "checkout"] }, { pagamento: HOJE }, { fez: ["checkout"] },
  ]) {
    const r = nota({ visitas: [visita(HOJE, muda)] });
    assert.deepEqual(r.motivos, ["parou no pagamento", "veio hoje"]);
    assert.equal(r.pontos, 5);
  }
  for (const muda of [{ sacola: HOJE }, { fez: ["sacola"] }]) {
    assert.deepEqual(nota({ visitas: [visita(HOJE, muda)] }).motivos, ["deixou produto na sacola", "veio hoje"]);
  }
});

test("frete e sacola de antes da última compra não contam", () => {
  const r = nota({
    visitas: [visita("2026-12-20T13:00:00Z", { fez: ["frete", "sacola"], sacola: "2026-12-20T13:01:00Z", pagamento: "2026-12-20T13:02:00Z" })],
    compras: ["2026-12-01T12:00:00Z", "2026-12-21T12:00:00Z"],
  });
  assert.deepEqual(r.motivos, ["já comprou este mês", "veio nesta semana"]);
});

test("viu produto vale pela lista ou pela ação, uma vez só", () => {
  for (const muda of [{ produtos: ["Saia"] }, { fez: ["produto"] }]) {
    const r = nota({ visitas: [visita(HOJE, muda), visita("2026-12-24T12:00:00Z", muda)] });
    assert.deepEqual(r.motivos, ["viu produto", "veio hoje"]);
    assert.equal(r.pontos, 3);
    assert.equal(r.nota, "morno");
  }
});

test("os limites: 2 é frio, 3 é morno, 5 é morno, 6 é quente", () => {
  const dois = nota({ visitas: [visita("2026-12-10T13:00:00Z")], respondeuQuiz: true });
  assert.deepEqual([dois.pontos, dois.nota], [2, "frio"]);
  const tres = nota({ visitas: [visita("2026-12-18T13:00:00Z")], respondeuQuiz: true });
  assert.deepEqual([tres.pontos, tres.nota], [3, "morno"]);
  const cinco = nota({ visitas: [visita(HOJE)], compras: ["2026-01-05T12:00:00Z"] });
  assert.deepEqual([cinco.pontos, cinco.nota], [5, "morno"]);
  const seis = nota({ visitas: [visita(HOJE, { produtos: ["Saia"] })], compras: ["2026-01-05T12:00:00Z"] });
  assert.deepEqual([seis.pontos, seis.nota], [6, "quente"]);
});

test("o mês da compra: este mês, o nome, ou o nome com o ano", () => {
  const motivo = (em: string) => nota({ compras: [em] }).motivos[0];
  assert.equal(motivo("2026-12-02T12:00:00Z"), "já comprou este mês");
  assert.equal(motivo("2026-10-05T12:00:00Z"), "já comprou em outubro");
  assert.equal(motivo("2025-12-05T12:00:00Z"), "já comprou em dezembro de 2025");
  // 01/12 às 02:00 UTC ainda é 30/11 em São Paulo.
  assert.equal(motivo("2026-12-01T02:00:00Z"), "já comprou em novembro");
});

test("o dia é o de São Paulo: a virada não é a do UTC", () => {
  // 24/12 02:00 UTC é 23/12 23:00 em São Paulo: ontem.
  assert.ok(nota({ visitas: [visita("2026-12-24T02:00:00Z", { produtos: ["Saia"] })] }).motivos.includes("veio ontem"));
  // Duas visitas no mesmo dia de São Paulo (dias UTC diferentes) não são "voltou".
  const mesmoDia = nota({ visitas: [visita("2026-12-23T23:00:00Z"), visita("2026-12-24T02:59:00Z")] });
  assert.deepEqual(mesmoDia.motivos, ["ainda sabemos pouco"]);
  // Dois dias de São Paulo dentro do mesmo dia UTC são.
  const dois = nota({ visitas: [visita("2026-12-23T02:00:00Z"), visita("2026-12-23T04:00:00Z")] });
  assert.deepEqual(dois.motivos, ["voltou 1 vez", "veio ontem"]);
});

test("a recência: 7 dias ainda é a semana, 8 não vale, 31 tira 3", () => {
  const com = (em: string) => nota({ visitas: [visita(em, { produtos: ["Saia"] })] });
  assert.deepEqual(com("2026-12-17T13:00:00Z").motivos, ["viu produto", "veio nesta semana"]);
  assert.deepEqual(com("2026-12-16T13:00:00Z").motivos, ["viu produto"]);
  assert.deepEqual(com("2026-11-24T13:00:00Z").motivos, ["viu produto"]); // 30 dias
  const sumida = com("2026-11-23T13:00:00Z");
  assert.deepEqual(sumida.motivos, ["viu produto", "não vem há mais de um mês"]);
  assert.equal(sumida.pontos, 0); // 1 - 3, com piso em zero
});

test("mais de um mês sem vir tira 3 de quem ainda tem pontos", () => {
  const r = nota({ visitas: [visita("2026-11-01T12:00:00Z")], compras: ["2026-10-05T12:00:00Z"], respondeuQuiz: true });
  assert.equal(r.pontos, 2); // 3 + 2 - 3
  assert.deepEqual(r.motivos, ["respondeu o quiz até o fim", "já comprou em outubro", "não vem há mais de um mês"]);
});

test("visita com mais de 90 dias não soma; a compra soma em qualquer idade", () => {
  const velha = visita("2026-08-01T12:00:00Z", { produtos: ["Saia"], fez: ["frete"] });
  assert.deepEqual(nota({ visitas: [velha] }), { nota: "frio", pontos: 0, motivos: ["ainda sabemos pouco"], texto: "Frio: ainda sabemos pouco" });
  const r = nota({ visitas: [velha], compras: ["2024-03-10T12:00:00Z"] });
  assert.deepEqual(r.motivos, ["já comprou em março de 2024", "não vem há mais de um mês"]);
  assert.equal(r.pontos, 0);
});

test("visita não medida não conta para nada", () => {
  const r = nota({ visitas: [visita(HOJE, { medida: false, fez: ["frete", "checkout"], produtos: ["Saia"] })] });
  assert.deepEqual(r.motivos, ["ainda sabemos pouco"]);
  assert.equal(r.pontos, 0);
});

test("conversa que nasceu de anúncio não é volta ao site nem visita recente", () => {
  const conversa = visita("2026-12-24T12:00:00Z", { conversa: true, fez: ["conversa"] });
  assert.equal(nota({ visitas: [conversa] }).pontos, nota({}).pontos);
  const antiga = visita("2026-12-10T12:00:00Z");
  assert.equal(nota({ visitas: [antiga, conversa] }).pontos, nota({ visitas: [antiga] }).pontos);
});
