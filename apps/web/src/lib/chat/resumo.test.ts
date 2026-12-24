import assert from "node:assert/strict";
import { test } from "node:test";

import { andar } from "./motor";
import { TETO_DO_RESUMO, montarResumo } from "./resumo";
import type { ChatFlow, ChatNode, NoFim, Respostas } from "./tipos";

/** nome → uso → verba → obs (texto) → mail → zap → passou */
const ROTEIRO: ChatFlow = {
  v: 1,
  start: "nome",
  nodes: [
    { id: "nome", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
    {
      id: "uso",
      type: "pergunta",
      text: "Você compra pra quê?",
      label: "Pra quê",
      options: [
        { id: "loja", text: "Tenho loja física" },
        { id: "casa", text: "Revendo em casa" },
      ],
    },
    {
      id: "verba",
      type: "pergunta",
      text: "Quanto você separou pro primeiro pedido?",
      label: "Primeiro pedido",
      options: [
        { id: "de500", text: "De R$ 500 a R$ 1.000" },
        { id: "de1000", text: "De R$ 1.000 a R$ 2.000" },
      ],
    },
    { id: "obs", type: "campo", field: "texto", text: "Quer contar mais alguma coisa?", label: "Recado" },
    { id: "mail", type: "campo", field: "email", text: "Qual o seu e-mail?", label: "E-mail" },
    { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "passou", type: "fim", result: "qualificado", name: "Lead quente", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
  ],
  edges: [
    { from: "nome", out: "next", to: "uso" },
    { from: "uso", out: "loja", to: "verba" },
    { from: "uso", out: "casa", to: "verba" },
    { from: "verba", out: "de500", to: "obs" },
    { from: "verba", out: "de1000", to: "obs" },
    { from: "obs", out: "next", to: "mail" },
    { from: "mail", out: "next", to: "zap" },
    { from: "zap", out: "next", to: "passou" },
  ],
};

const RESPOSTAS: Respostas = {
  escolhas: { uso: "loja", verba: "de1000" },
  campos: { nome: "Ana Souza", obs: "Quero kit de inverno.", mail: "ana@loja-exemplo.com.br", zap: "+5511900000000" },
};

/** Anda no roteiro e monta o resumo do fim em que chegou, como o servidor faz. */
function resumir(flow: ChatFlow, r: Respostas, contexto: string | null = null) {
  const a = andar(flow, r);
  assert.equal(a.tipo, "fim");
  if (a.tipo !== "fim") throw new Error("não chegou no fim");
  return montarResumo(flow, a.trilha, r, a.no, contexto);
}

test("com nome, contexto e código: as linhas na ordem e o texto que vai pro WhatsApp", () => {
  const resumo = resumir(ROTEIRO, RESPOSTAS, "Kit Verão");
  assert.deepEqual(resumo.linhas, [
    { rotulo: "Nome", valor: "Ana Souza" },
    { rotulo: "Pra quê", valor: "Tenho loja física" },
    { rotulo: "Primeiro pedido", valor: "De R$ 1.000 a R$ 2.000" },
    { rotulo: "Recado", valor: "Quero kit de inverno." },
    { rotulo: "E-mail", valor: "ana@loja-exemplo.com.br" },
    { rotulo: "Interesse", valor: "Kit Verão" },
    { rotulo: "Código", valor: "AT-Q" },
  ]);
  assert.equal(
    resumo.texto,
    [
      "Oi! Meu nome é Ana Souza. Vim pela página da loja.",
      "Pra quê: Tenho loja física",
      "Primeiro pedido: De R$ 1.000 a R$ 2.000",
      "Recado: Quero kit de inverno.",
      "E-mail: ana@loja-exemplo.com.br",
      "Interesse: Kit Verão",
      "Código AT-Q",
    ].join("\n"),
  );
});

test("o número do WhatsApp não entra no resumo", () => {
  const resumo = resumir(ROTEIRO, RESPOSTAS);
  assert.equal(resumo.texto.includes("5511900000000"), false);
  assert.equal(resumo.linhas.some((l) => l.rotulo === "WhatsApp"), false);
});

test("sem nome, sem contexto e sem código", () => {
  const flow: ChatFlow = {
    v: 1,
    start: "zap",
    nodes: [
      { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
      { id: "passou", type: "fim", result: "qualificado", name: "Deixou o contato", text: "Pronto!" },
    ],
    edges: [{ from: "zap", out: "next", to: "passou" }],
  };
  assert.deepEqual(resumir(flow, { escolhas: {}, campos: { zap: "+5511900000000" } }), {
    linhas: [],
    texto: "Oi! Vim pela página da loja.",
  });
  assert.deepEqual(resumir(flow, { escolhas: {}, campos: { zap: "+5511900000000" } }, "   "), {
    linhas: [],
    texto: "Oi! Vim pela página da loja.",
  });
});

test("campo pulado (`\"\"` em campo que dá para pular) não vira linha", () => {
  const pulaveis = ["nome", "obs", "mail"];
  const flow: ChatFlow = {
    ...ROTEIRO,
    nodes: ROTEIRO.nodes.map((n) => (n.type === "campo" && pulaveis.indexOf(n.id) >= 0 ? { ...n, opcional: true } : n)),
  };
  const pulou = resumir(flow, { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, obs: "", mail: "" } }, "Kit Verão");
  assert.deepEqual(pulou.linhas, [
    { rotulo: "Nome", valor: "Ana Souza" },
    { rotulo: "Pra quê", valor: "Tenho loja física" },
    { rotulo: "Primeiro pedido", valor: "De R$ 1.000 a R$ 2.000" },
    { rotulo: "Interesse", valor: "Kit Verão" },
    { rotulo: "Código", valor: "AT-Q" },
  ]);
  assert.equal(pulou.texto.includes("E-mail"), false);
  assert.equal(pulou.texto.includes("Recado"), false);

  // Preenchido, o mesmo campo aparece.
  assert.equal(resumir(flow, RESPOSTAS).linhas.some((l) => l.rotulo === "E-mail" && l.valor === "ana@loja-exemplo.com.br"), true);

  // Nome pulado: a saudação sai sem nome.
  const semNome = resumir(flow, { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, nome: "" } });
  assert.equal(semNome.texto.split("\n")[0], "Oi! Vim pela página da loja.");
  assert.equal(semNome.linhas.some((l) => l.rotulo === "Nome"), false);
});

test("só entra o que está na trilha, com resposta que existe e campo com texto", () => {
  const fim = ROTEIRO.nodes[6] as NoFim;
  // No `passo` o servidor só sabe que o campo foi preenchido (`true`): não há valor para mostrar.
  const r: Respostas = { escolhas: { uso: "atacadao", verba: "de500", fora: "x" }, campos: { nome: true, obs: "  ", mail: true } };
  const resumo = montarResumo(ROTEIRO, ["nome", "uso", "verba", "obs", "mail", "zap", "passou"], r, fim, null);
  assert.deepEqual(resumo.linhas, [
    { rotulo: "Primeiro pedido", valor: "De R$ 500 a R$ 1.000" },
    { rotulo: "Código", valor: "AT-Q" },
  ]);
  assert.equal(resumo.texto, "Oi! Vim pela página da loja.\nPrimeiro pedido: De R$ 500 a R$ 1.000\nCódigo AT-Q");

  // A mesma resposta, com `verba` fora da trilha: some do resumo.
  assert.deepEqual(montarResumo(ROTEIRO, ["nome", "uso", "passou"], r, fim, null).linhas, [{ rotulo: "Código", valor: "AT-Q" }]);
});

test("texto digitado vira uma linha só; pergunta sem `label` usa o próprio texto", () => {
  const nodes = ROTEIRO.nodes.map((n): ChatNode => (n.id === "uso" && n.type === "pergunta" ? { ...n, label: "  " } : n));
  const r: Respostas = { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, nome: "  Ana \n Souza ", obs: "Quero 3 kits.\n\nEntrega  em Goiânia?" } };
  const resumo = resumir({ ...ROTEIRO, nodes }, r);
  assert.deepEqual(resumo.linhas.slice(0, 2), [
    { rotulo: "Nome", valor: "Ana Souza" },
    { rotulo: "Você compra pra quê", valor: "Tenho loja física" },
  ]);
  assert.ok(resumo.texto.includes("\nRecado: Quero 3 kits. Entrega em Goiânia?\n"));
});

test("passou de 1.000 caracteres: o texto livre encolhe primeiro e o resto fica inteiro", () => {
  const r: Respostas = { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, obs: "palavra ".repeat(200) } };
  const resumo = resumir(ROTEIRO, r, "Kit Verão");
  assert.ok(resumo.texto.length <= TETO_DO_RESUMO, String(resumo.texto.length));
  assert.ok(resumo.texto.length > TETO_DO_RESUMO - 10, "corta só o que sobra");
  const recado = resumo.linhas.find((l) => l.rotulo === "Recado");
  assert.ok(recado && recado.valor.endsWith("…"));
  assert.ok(resumo.texto.includes(`\nRecado: ${recado?.valor}\n`), "as linhas dizem o mesmo que o texto");
  assert.ok(resumo.texto.includes("\nE-mail: ana@loja-exemplo.com.br\n"));
  assert.ok(resumo.texto.includes("\nInteresse: Kit Verão\n"));
  assert.ok(resumo.texto.endsWith("\nCódigo AT-Q"));
});

test("o corte não parte um emoji ao meio (o link do WhatsApp quebraria)", () => {
  const r: Respostas = { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, obs: "😀".repeat(600) } };
  const resumo = resumir(ROTEIRO, r);
  assert.ok(resumo.texto.length <= TETO_DO_RESUMO);
  assert.doesNotThrow(() => encodeURIComponent(resumo.texto));
});

test("sem texto livre para encolher: caem as últimas linhas, e o interesse e o código ficam", () => {
  // 20 perguntas em fila, com rótulo e opção no tamanho máximo: uns 2.400 caracteres.
  const quantas = 20;
  const nodes: ChatNode[] = [];
  const escolhas: Record<string, string> = {};
  for (let i = 0; i < quantas; i++) {
    nodes.push({
      id: `p${i}`,
      type: "pergunta",
      text: "?",
      label: `Pergunta ${i} ${"r".repeat(28)}`,
      options: [
        { id: "a", text: `Resposta ${i} ${"v".repeat(68)}` },
        { id: "b", text: "Outra" },
      ],
    });
    escolhas[`p${i}`] = "a";
  }
  nodes.push({ id: "zap", type: "campo", field: "whatsapp", text: "?", label: "WhatsApp" });
  nodes.push({ id: "passou", type: "fim", result: "qualificado", name: "Passou", text: "Pronto!", code: "AT-Q" });
  const edges = nodes.slice(0, quantas).flatMap((n, i) => {
    const proximo = i + 1 < quantas ? `p${i + 1}` : "zap";
    return [
      { from: n.id, out: "a", to: proximo },
      { from: n.id, out: "b", to: proximo },
    ];
  });
  edges.push({ from: "zap", out: "next", to: "passou" });

  const resumo = resumir({ v: 1, start: "p0", nodes, edges }, { escolhas, campos: { zap: "+5511900000000" } }, "Kit Verão");
  assert.ok(resumo.texto.length <= TETO_DO_RESUMO, String(resumo.texto.length));
  const rotulos = resumo.linhas.map((l) => l.rotulo);
  assert.ok(rotulos[0].startsWith("Pergunta 0 "), "as primeiras respostas ficam");
  assert.ok(rotulos.length < quantas + 2, "caíram linhas");
  assert.deepEqual(rotulos.slice(-2), ["Interesse", "Código"]);
  assert.equal(resumo.texto.split("\n").length, resumo.linhas.length + 1, "uma linha de texto por item, mais a saudação");
});

test("teto menor: quem vai acrescentar algo ao texto pede espaço, e o texto livre encolhe primeiro", () => {
  const r: Respostas = { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, obs: "x".repeat(1200) } };
  const a = andar(ROTEIRO, r);
  assert.equal(a.tipo, "fim");
  if (a.tipo !== "fim") return;
  const resumo = montarResumo(ROTEIRO, a.trilha, r, a.no, null, TETO_DO_RESUMO - 6);
  assert.ok(resumo.texto.length <= TETO_DO_RESUMO - 6, String(resumo.texto.length));
  assert.ok(resumo.texto.endsWith("E-mail: ana@loja-exemplo.com.br\nCódigo AT-Q"), resumo.texto.slice(-60));
});
