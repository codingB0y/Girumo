import assert from "node:assert/strict";
import { test } from "node:test";

import { andar, comNome, primeiroNome } from "./motor";
import type { ChatFlow, Respostas } from "./tipos";

/**
 * oi → nome → uso ─ loja/casa ─→ quando ─ semana/mes ─→ zap → regra ─ sim → quente
 *              └─ familia → parou_familia      └─ pesquisa → parou_pesquisa   └─ nao → morna
 */
const ROTEIRO: ChatFlow = {
  v: 1,
  start: "oi",
  nodes: [
    { id: "oi", type: "mensagem", text: "Oi!" },
    { id: "nome", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
    {
      id: "uso",
      type: "pergunta",
      text: "Você compra pra quê?",
      label: "Pra quê",
      options: [
        { id: "loja", text: "Tenho loja física" },
        { id: "casa", text: "Revendo em casa" },
        { id: "familia", text: "É pra minha família" },
      ],
    },
    {
      id: "quando",
      type: "pergunta",
      text: "Quando você quer pedir?",
      label: "Quando",
      options: [
        { id: "semana", text: "Essa semana" },
        { id: "mes", text: "Ainda este mês" },
        { id: "pesquisa", text: "Só tô pesquisando" },
      ],
    },
    { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    {
      id: "regra",
      type: "se",
      when: { all: [{ any: [{ node: "quando", in: ["semana"] }] }, { any: [{ node: "uso", in: ["loja"] }] }] },
    },
    { id: "quente", type: "fim", result: "qualificado", name: "Lead quente", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
    { id: "morna", type: "fim", result: "qualificado", name: "Lead morno", text: "Pronto, {nome}!", tag: "morna", code: "AT-M" },
    { id: "parou_familia", type: "fim", result: "desqualificado", name: "Só pra família", text: "Por aqui é só pra quem revende." },
    { id: "parou_pesquisa", type: "fim", result: "desqualificado", name: "Só pesquisando", text: "Sem pressa." },
  ],
  edges: [
    { from: "oi", out: "next", to: "nome" },
    { from: "nome", out: "next", to: "uso" },
    { from: "uso", out: "loja", to: "quando" },
    { from: "uso", out: "casa", to: "quando" },
    { from: "uso", out: "familia", to: "parou_familia" },
    { from: "quando", out: "semana", to: "zap" },
    { from: "quando", out: "mes", to: "zap" },
    { from: "quando", out: "pesquisa", to: "parou_pesquisa" },
    { from: "zap", out: "next", to: "regra" },
    { from: "regra", out: "sim", to: "quente" },
    { from: "regra", out: "nao", to: "morna" },
  ],
};

const r = (escolhas: Record<string, string> = {}, campos: Record<string, string | true> = {}): Respostas => ({ escolhas, campos });

test("sem resposta nenhuma: passa pela mensagem e espera o primeiro campo", () => {
  const a = andar(ROTEIRO, r());
  assert.equal(a.tipo, "aguardando");
  if (a.tipo === "aguardando") assert.equal(a.no.id, "nome");
  assert.deepEqual(a.trilha, ["oi", "nome"]);
});

test("a trilha traz as mensagens e os nós na ordem da conversa", () => {
  const a = andar(ROTEIRO, r({ uso: "loja" }, { nome: "Ana" }));
  assert.equal(a.tipo, "aguardando");
  if (a.tipo === "aguardando") assert.equal(a.no.id, "quando");
  assert.deepEqual(a.trilha, ["oi", "nome", "uso", "quando"]);
});

test("resposta que para: fim desqualificado sem passar pelo campo do WhatsApp", () => {
  const a = andar(ROTEIRO, r({ uso: "familia" }, { nome: "Ana" }));
  assert.equal(a.tipo, "fim");
  if (a.tipo === "fim") {
    assert.equal(a.no.result, "desqualificado");
    assert.equal(a.no.name, "Só pra família");
  }
  assert.deepEqual(a.trilha, ["oi", "nome", "uso", "parou_familia"]);
});

test("o `se` escolhe o fim: sim quando todo grupo tem um teste verdadeiro, senão não", () => {
  const quente = andar(ROTEIRO, r({ uso: "loja", quando: "semana" }, { nome: "Ana", zap: "+5511900000000" }));
  assert.equal(quente.tipo, "fim");
  if (quente.tipo === "fim") assert.equal(quente.no.id, "quente");
  assert.deepEqual(quente.trilha, ["oi", "nome", "uso", "quando", "zap", "regra", "quente"]);

  for (const escolhas of [{ uso: "casa", quando: "semana" }, { uso: "loja", quando: "mes" }]) {
    const morna = andar(ROTEIRO, r(escolhas, { nome: "Ana", zap: "+5511900000000" }));
    assert.equal(morna.tipo === "fim" && morna.no.id, "morna", JSON.stringify(escolhas));
  }
});

test("no servidor o campo vem como `true` (o passo não leva valor) e anda igual", () => {
  const a = andar(ROTEIRO, r({ uso: "loja", quando: "semana" }, { nome: true, zap: true }));
  assert.equal(a.tipo === "fim" && a.no.id, "quente");
});

test("opção que não existe, campo vazio e chave herdada não contam como resposta", () => {
  const opcaoFalsa = andar(ROTEIRO, r({ uso: "atacadao" }, { nome: "Ana" }));
  assert.equal(opcaoFalsa.tipo === "aguardando" && opcaoFalsa.no.id, "uso");

  const campoVazio = andar(ROTEIRO, r({}, { nome: "" }));
  assert.equal(campoVazio.tipo === "aguardando" && campoVazio.no.id, "nome");

  // Nó com id `constructor`: `respostas.campos.constructor` existe em todo objeto e não é resposta.
  const herdado: ChatFlow = {
    v: 1,
    start: "constructor",
    nodes: [
      { id: "constructor", type: "campo", field: "texto", text: "?", label: "" },
      { id: "fim", type: "fim", result: "qualificado", name: "Fim", text: "" },
    ],
    edges: [{ from: "constructor", out: "next", to: "fim" }],
  };
  const a = andar(herdado, r());
  assert.equal(a.tipo === "aguardando" && a.no.id, "constructor");
});

test("o `se` só olha resposta de pergunta que este caminho respondeu", () => {
  // A regra testa `extra`, que não está no caminho: a resposta que sobrou de outro caminho não vale.
  const flow: ChatFlow = {
    v: 1,
    start: "regra",
    nodes: [
      { id: "regra", type: "se", when: { all: [{ any: [{ node: "extra", in: ["sim_quero"] }] }] } },
      { id: "extra", type: "pergunta", text: "?", label: "", options: [{ id: "sim_quero", text: "Sim" }, { id: "nao_quero", text: "Não" }] },
      { id: "a", type: "fim", result: "qualificado", name: "A", text: "" },
      { id: "b", type: "fim", result: "qualificado", name: "B", text: "" },
    ],
    edges: [
      { from: "regra", out: "sim", to: "a" },
      { from: "regra", out: "nao", to: "b" },
    ],
  };
  const a = andar(flow, r({ extra: "sim_quero" }));
  assert.equal(a.tipo === "fim" && a.no.id, "b");
});

test("quebrado: início que não existe, saída sem aresta, aresta para nó que não existe", () => {
  assert.deepEqual(andar({ ...ROTEIRO, start: "sumiu" }, r()), { tipo: "quebrado", em: "sumiu", trilha: [] });

  const semAresta = { ...ROTEIRO, edges: ROTEIRO.edges.filter((e) => !(e.from === "nome" && e.out === "next")) };
  assert.deepEqual(andar(semAresta, r({}, { nome: "Ana" })), { tipo: "quebrado", em: "nome", trilha: ["oi", "nome"] });

  const paraNada = { ...ROTEIRO, edges: ROTEIRO.edges.map((e) => (e.from === "oi" ? { ...e, to: "sumiu" } : e)) };
  assert.deepEqual(andar(paraNada, r()), { tipo: "quebrado", em: "sumiu", trilha: ["oi"] });
});

test("ciclo: para no teto de passos em vez de rodar para sempre", () => {
  const volta: ChatFlow = {
    v: 1,
    start: "a",
    nodes: [
      { id: "a", type: "mensagem", text: "a" },
      { id: "b", type: "mensagem", text: "b" },
    ],
    edges: [
      { from: "a", out: "next", to: "b" },
      { from: "b", out: "next", to: "a" },
    ],
  };
  const a = andar(volta, r());
  assert.equal(a.tipo, "quebrado");
  assert.equal(a.trilha.length, volta.nodes.length + 1);
});

/** nome → zap → email (dá para pular) → fim */
const COM_EMAIL: ChatFlow = {
  v: 1,
  start: "nome",
  nodes: [
    { id: "nome", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
    { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "email", type: "campo", field: "email", text: "E o seu e-mail?", label: "E-mail", opcional: true },
    { id: "fim", type: "fim", result: "qualificado", name: "Fim", text: "Pronto!" },
  ],
  edges: [
    { from: "nome", out: "next", to: "zap" },
    { from: "zap", out: "next", to: "email" },
    { from: "email", out: "next", to: "fim" },
  ],
};

test("campo que dá para pular: `\"\"` passa, valor passa, `true` passa e sem chave espera", () => {
  const base = { nome: "Ana", zap: "+5511900000000" };
  const pulou = andar(COM_EMAIL, r({}, { ...base, email: "" }));
  assert.equal(pulou.tipo, "fim");
  assert.deepEqual(pulou.trilha, ["nome", "zap", "email", "fim"]);

  assert.equal(andar(COM_EMAIL, r({}, { ...base, email: "ana@loja-exemplo.com.br" })).tipo, "fim");
  assert.equal(andar(COM_EMAIL, r({}, { nome: true, zap: true, email: true })).tipo, "fim");

  // Ainda não chegou no campo: nem preencheu nem pulou.
  const esperando = andar(COM_EMAIL, r({}, base));
  assert.equal(esperando.tipo === "aguardando" && esperando.no.id, "email");
});

test("`\"\"` em campo obrigatório é sem valor: não dá para pular o WhatsApp nem o nome", () => {
  const semZap = andar(COM_EMAIL, r({}, { nome: "Ana", zap: "", email: "" }));
  assert.equal(semZap.tipo === "aguardando" && semZap.no.id, "zap");
  assert.deepEqual(semZap.trilha, ["nome", "zap"]);

  const semNome = andar(COM_EMAIL, r({}, { nome: "", zap: "+5511900000000", email: "" }));
  assert.equal(semNome.tipo === "aguardando" && semNome.no.id, "nome");

  // `opcional: false` é o mesmo que não ter.
  const obrigatorio: ChatFlow = { ...COM_EMAIL, nodes: COM_EMAIL.nodes.map((n) => (n.id === "email" && n.type === "campo" ? { ...n, opcional: false } : n)) };
  const a = andar(obrigatorio, r({}, { nome: "Ana", zap: "+5511900000000", email: "" }));
  assert.equal(a.tipo === "aguardando" && a.no.id, "email");
});

test("o motor não valida o valor do campo: qualquer texto não vazio segue", () => {
  const a = andar(ROTEIRO, r({ uso: "loja", quando: "semana" }, { nome: "x", zap: "não é número" }));
  assert.equal(a.tipo, "fim");
});

test("andar não muda o roteiro nem as respostas", () => {
  const respostas = r({ uso: "loja", quando: "semana" }, { nome: "Ana", zap: "+5511900000000" });
  const antes = JSON.stringify([ROTEIRO, respostas]);
  andar(ROTEIRO, respostas);
  assert.equal(JSON.stringify([ROTEIRO, respostas]), antes);
});

test("primeiroNome: a primeira palavra, com a inicial maiúscula", () => {
  assert.equal(primeiroNome("marina souza"), "Marina");
  assert.equal(primeiroNome("  Ana Paula  "), "Ana");
  assert.equal(primeiroNome("ÉRICA"), "ÉRICA");
  assert.equal(primeiroNome("érica lima"), "Érica");
  assert.equal(primeiroNome(""), "");
  assert.equal(primeiroNome("   "), "");
});

test("comNome: troca {nome} pelo primeiro nome", () => {
  assert.equal(comNome("Pronto, {nome}! Tudo certo.", "marina souza"), "Pronto, Marina! Tudo certo.");
  assert.equal(comNome("{nome}, falta pouco. Certo, {nome}?", "Ana"), "Ana, falta pouco. Certo, Ana?");
  assert.equal(comNome("Sem marca nenhuma.", "Ana"), "Sem marca nenhuma.");
});

test("comNome sem nome: a marca some com a vírgula e a frase continua de pé", () => {
  assert.equal(comNome("Pronto, {nome}! Tudo certo.", null), "Pronto! Tudo certo.");
  assert.equal(comNome("Pronto, {nome}! Tudo certo.", "   "), "Pronto! Tudo certo.");
  assert.equal(comNome("{nome}, falta pouco.", null), "Falta pouco.");
  assert.equal(comNome("Oi {nome}, tudo bem?", null), "Oi, tudo bem?");
  assert.equal(comNome("Obrigada, {nome}.", null), "Obrigada.");
  assert.equal(comNome("Sem marca nenhuma.", null), "Sem marca nenhuma.");
});
