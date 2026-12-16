import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChatFlow } from "../tipos";
import {
  AVISO_DO_EMAIL,
  AVISO_DO_NUMERO,
  PULAR,
  TEXTO_CLARO,
  TEXTO_ESCURO,
  comecar,
  concluido,
  escolher,
  esperando,
  fimQueParou,
  itensDaConversa,
  lembrado,
  preencher,
  progresso,
  pular,
  tentarDeNovo,
  textoDoTopo,
  textoSobre,
  type Conclusao,
  type Estado,
} from "./estado";

/** Roteiro de teste: nome, "pra quê" (família para), idade, WhatsApp, e-mail que dá para pular. */
const ROTEIRO: ChatFlow = {
  v: 1,
  start: "m1",
  nodes: [
    { id: "m1", type: "mensagem", text: "Oi! Que bom que você veio." },
    { id: "n1", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
    {
      id: "p1",
      type: "pergunta",
      text: "Você compra pra quê, {nome}?",
      label: "Pra quê",
      options: [
        { id: "loja", text: "Tenho loja" },
        { id: "familia", text: "Pra família" },
      ],
    },
    {
      id: "p2",
      type: "pergunta",
      text: "Que idade sai mais?",
      label: "Idade",
      options: [
        { id: "a1", text: "1 a 8 anos" },
        { id: "a2", text: "10 a 16 anos" },
      ],
    },
    { id: "w1", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "e1", type: "campo", field: "email", text: "E o seu e-mail?", label: "E-mail", opcional: true },
    { id: "f1", type: "fim", result: "qualificado", name: "Quente", text: "Pronto, {nome}! Tudo certo.", tag: "quente", code: "AT-Q" },
    { id: "f2", type: "fim", result: "desqualificado", name: "Só pra família", text: "No varejo a loja atende pelo site." },
  ],
  edges: [
    { from: "m1", out: "next", to: "n1" },
    { from: "n1", out: "next", to: "p1" },
    { from: "p1", out: "loja", to: "p2" },
    { from: "p1", out: "familia", to: "f2" },
    { from: "p2", out: "a1", to: "w1" },
    { from: "p2", out: "a2", to: "w1" },
    { from: "w1", out: "next", to: "e1" },
    { from: "e1", out: "next", to: "f1" },
  ],
};

const QUALIFICADO: Conclusao = {
  tipo: "qualificado",
  evento: "11111111-1111-4111-8111-111111111111",
  etiqueta: "quente",
  codigo: "AT-Q",
  resumo: [{ rotulo: "Pra quê", valor: "Tenho loja" }],
  destino: { tipo: "whatsapp", https: "https://wa.me/5511900000000?text=Oi", deep: "whatsapp://send?phone=5511900000000&text=Oi" },
};

function ateOWhatsapp(): Estado {
  let e = comecar(ROTEIRO);
  e = preencher(ROTEIRO, e, "  ana souza ");
  e = escolher(ROTEIRO, e, "loja");
  return escolher(ROTEIRO, e, "a1");
}

test("começo: a mensagem e a primeira pergunta; espera o campo nome", () => {
  const e = comecar(ROTEIRO);
  assert.equal(e.fase, "conversando");
  assert.deepEqual(itensDaConversa(ROTEIRO, e), [
    { tipo: "loja", texto: "Oi! Que bom que você veio." },
    { tipo: "loja", texto: "Como posso te chamar?" },
  ]);
  assert.deepEqual(esperando(e), { tipo: "campo", no: "n1", field: "nome", label: "Nome", opcional: false });
  // O campo nome não conta: o caminho curto até o fim qualificado tem 2 perguntas (p1, p2).
  assert.deepEqual(progresso(ROTEIRO, e), { n: null, total: 2, cheios: 0 });
  assert.equal(textoDoTopo("Atendimento", ROTEIRO, e), "Atendimento");
});

test("campo inválido não entra nas respostas e mostra o TEXTO_DO_ERRO do campo", () => {
  const e = preencher(ROTEIRO, comecar(ROTEIRO), " a ");
  assert.equal(e.erro, "Não peguei o seu nome. Escreve de novo?");
  assert.deepEqual(e.respostas.campos, {});
  const depois = preencher(ROTEIRO, e, "Ana");
  assert.equal(depois.erro, null);
});

test("o nome entra com trim, vira {nome} nos textos, e a opção escolhida vira balão da visita", () => {
  let e = preencher(ROTEIRO, comecar(ROTEIRO), "  ana souza ");
  assert.equal(e.respostas.campos.n1, "ana souza");
  assert.deepEqual(esperando(e), { tipo: "opcoes", no: "p1", opcoes: [{ id: "loja", text: "Tenho loja" }, { id: "familia", text: "Pra família" }] });
  e = escolher(ROTEIRO, e, "loja");
  const itens = itensDaConversa(ROTEIRO, e);
  assert.deepEqual(itens.slice(2), [
    { tipo: "visita", texto: "ana souza" },
    { tipo: "loja", texto: "Você compra pra quê, Ana?" },
    { tipo: "visita", texto: "Tenho loja" },
    { tipo: "loja", texto: "Que idade sai mais?" },
  ]);
  assert.equal(textoDoTopo("Atendimento", ROTEIRO, e), "Atendimento · pergunta 2 de 2");
});

test("opção que não existe e ação fora de hora não mudam nada", () => {
  const e = comecar(ROTEIRO);
  assert.equal(escolher(ROTEIRO, e, "loja"), e);
  const naPergunta = preencher(ROTEIRO, e, "Ana");
  assert.equal(escolher(ROTEIRO, naPergunta, "nao_existe"), naPergunta);
  assert.equal(preencher(ROTEIRO, naPergunta, "Ana"), naPergunta);
  assert.equal(pular(ROTEIRO, naPergunta), naPergunta);
});

test("fim desqualificado: aparece na hora, topo 'conversa encerrada', nada esperando", () => {
  let e = preencher(ROTEIRO, comecar(ROTEIRO), "Ana");
  e = escolher(ROTEIRO, e, "familia");
  assert.equal(e.fase, "desqualificado");
  assert.deepEqual(itensDaConversa(ROTEIRO, e).pop(), { tipo: "loja", texto: "No varejo a loja atende pelo site." });
  assert.deepEqual(esperando(e), { tipo: "nada" });
  assert.equal(textoDoTopo("Atendimento", ROTEIRO, e), "Atendimento · conversa encerrada");
  assert.deepEqual(progresso(ROTEIRO, e), { n: 1, total: 1, cheios: 1 });
});

test("aviso antes do número e antes do e-mail; o WhatsApp não dá para pular", () => {
  const e = ateOWhatsapp();
  assert.deepEqual(itensDaConversa(ROTEIRO, e).slice(-2), [
    { tipo: "loja", texto: "Qual o seu WhatsApp?" },
    { tipo: "aviso", texto: AVISO_DO_NUMERO, campo: "whatsapp" },
  ]);
  assert.equal(AVISO_DO_NUMERO, "Seu número vai só pra vendedora te chamar.");
  assert.deepEqual(esperando(e), { tipo: "campo", no: "w1", field: "whatsapp", label: "WhatsApp", opcional: false });
  assert.equal(pular(ROTEIRO, e), e);
  const noEmail = preencher(ROTEIRO, e, "(11) 90000-0000");
  assert.deepEqual(itensDaConversa(ROTEIRO, noEmail).slice(-3), [
    { tipo: "visita", texto: "(11) 90000-0000" },
    { tipo: "loja", texto: "E o seu e-mail?" },
    { tipo: "aviso", texto: AVISO_DO_EMAIL, campo: "email" },
  ]);
  assert.equal(AVISO_DO_EMAIL, "Seu e-mail é só pra achar o seu cadastro na hora do pedido.");
  assert.deepEqual(esperando(noEmail), { tipo: "campo", no: "e1", field: "email", label: "E-mail", opcional: true });
});

test("pular o e-mail grava \"\" e a conversa segue até o fim qualificado (enviando)", () => {
  const noEmail = preencher(ROTEIRO, ateOWhatsapp(), "(11) 90000-0000");
  const e = pular(ROTEIRO, noEmail);
  assert.equal(e.respostas.campos.e1, "");
  assert.equal(e.fase, "enviando");
  assert.equal(PULAR, "Pular");
  const itens = itensDaConversa(ROTEIRO, e);
  assert.deepEqual(itens[itens.length - 1], { tipo: "visita", texto: "Pular" });
  // O texto do fim qualificado espera o servidor.
  assert.equal(itens.some((i) => i.texto.indexOf("Pronto") === 0), false);
  assert.equal(textoDoTopo("Atendimento", ROTEIRO, e), "Atendimento");
});

test("concluir qualificado: o fim com o primeiro nome, o final guardado, topo 'tudo certo'", () => {
  const enviando = pular(ROTEIRO, preencher(ROTEIRO, ateOWhatsapp(), "(11) 90000-0000"));
  const e = concluido(ROTEIRO, enviando, QUALIFICADO);
  assert.equal(e.fase, "qualificado");
  assert.ok(e.final);
  assert.equal(e.final.texto, "Pronto, Ana! Tudo certo.");
  assert.equal(e.final.evento, "11111111-1111-4111-8111-111111111111");
  assert.deepEqual(itensDaConversa(ROTEIRO, e).pop(), { tipo: "loja", texto: "Pronto, Ana! Tudo certo." });
  assert.equal(textoDoTopo("Atendimento", ROTEIRO, e), "Atendimento · tudo certo");
  assert.deepEqual(progresso(ROTEIRO, e), { n: 2, total: 2, cheios: 2 });
});

test("concluir recusa um campo (422): volta a pedir só aquele, com o erro", () => {
  const enviando = pular(ROTEIRO, preencher(ROTEIRO, ateOWhatsapp(), "(11) 90000-0000"));
  const e = concluido(ROTEIRO, enviando, { tipo: "campo", no: "w1", motivo: "formato" });
  assert.equal(e.fase, "conversando");
  assert.equal(e.erro, "Confere o número e manda com o DDD, assim: (11) 90000-0000.");
  assert.deepEqual(esperando(e), { tipo: "campo", no: "w1", field: "whatsapp", label: "WhatsApp", opcional: false });
  assert.equal(e.respostas.campos.w1, undefined);
  assert.equal(e.respostas.campos.e1, "");
});

test("concluir sem rede vira erro; 'Tentar de novo' volta a enviar; desqualificado forjado também para", () => {
  const enviando = pular(ROTEIRO, preencher(ROTEIRO, ateOWhatsapp(), "(11) 90000-0000"));
  const falhou = concluido(ROTEIRO, enviando, { tipo: "tentar" });
  assert.equal(falhou.fase, "erro");
  assert.equal(tentarDeNovo(falhou).fase, "enviando");
  assert.equal(concluido(ROTEIRO, enviando, { tipo: "desqualificado" }).fase, "erro");
  // Fora de `enviando`, a resposta é ignorada.
  const conversando = comecar(ROTEIRO);
  assert.equal(concluido(ROTEIRO, conversando, QUALIFICADO), conversando);
  assert.equal(tentarDeNovo(conversando), conversando);
});

test("volta de outra página: as respostas guardadas refazem a conversa no mesmo ponto", () => {
  const antes = ateOWhatsapp();
  const depois = comecar(ROTEIRO, JSON.parse(JSON.stringify(antes.respostas)));
  assert.deepEqual(itensDaConversa(ROTEIRO, depois), itensDaConversa(ROTEIRO, antes));
  assert.deepEqual(esperando(depois), esperando(antes));
});

test("quem já passou: só o texto do fim, fase qualificado, sem barra", () => {
  const final = concluido(ROTEIRO, pular(ROTEIRO, preencher(ROTEIRO, ateOWhatsapp(), "(11) 90000-0000")), QUALIFICADO).final;
  assert.ok(final);
  const e = lembrado(ROTEIRO, final);
  assert.equal(e.fase, "qualificado");
  assert.deepEqual(itensDaConversa(ROTEIRO, e), [{ tipo: "loja", texto: "Pronto, Ana! Tudo certo." }]);
  assert.equal(progresso(ROTEIRO, e), null);
  assert.deepEqual(esperando(e), { tipo: "nada" });
});

test("roteiro quebrado (aresta que falta) vira erro", () => {
  const quebrado: ChatFlow = { ...ROTEIRO, edges: ROTEIRO.edges.filter((a) => a.from !== "m1") };
  assert.equal(comecar(quebrado).fase, "erro");
});

test("linha vazia: o topo fica só com o andamento", () => {
  const e = preencher(ROTEIRO, comecar(ROTEIRO), "Ana");
  assert.equal(textoDoTopo("  ", ROTEIRO, e), "pergunta 1 de 2");
});

test("textoSobre: o texto de mais contraste sobre cada cor", () => {
  assert.equal(textoSobre("#173F68"), TEXTO_CLARO);
  assert.equal(textoSobre("#E98B2B"), TEXTO_ESCURO);
  assert.equal(textoSobre("#D6E6F6"), TEXTO_ESCURO);
  assert.equal(textoSobre("#000000"), TEXTO_CLARO);
  assert.equal(textoSobre("#ffffff"), TEXTO_ESCURO);
  assert.equal(textoSobre("azul"), TEXTO_CLARO);
});

test("fimQueParou: devolve o id do fim na transição para o final de quem para", () => {
  let e = comecar(ROTEIRO);
  e = preencher(ROTEIRO, e, "ana souza");
  const antes = e;
  const depois = escolher(ROTEIRO, e, "familia");
  assert.equal(depois.fase, "desqualificado");
  assert.equal(fimQueParou(antes, depois), "f2");
});

test("fimQueParou: estado já restaurado no final, fim qualificado e passos no meio dão null", () => {
  const parado = escolher(ROTEIRO, preencher(ROTEIRO, comecar(ROTEIRO), "ana souza"), "familia");
  // Restaurado do armazenamento ou parada que continua parada: sem transição.
  assert.equal(fimQueParou(parado, parado), null);
  assert.equal(fimQueParou(parado, { ...parado }), null);
  // Recomeçar não é parar.
  assert.equal(fimQueParou(parado, comecar(ROTEIRO)), null);
  // Fim qualificado vira "enviando": não é parada.
  const antes = ateOWhatsapp();
  const enviando = preencher(ROTEIRO, preencher(ROTEIRO, antes, "11999990000"), "pular@loja-exemplo.com.br");
  assert.equal(enviando.fase, "enviando");
  assert.equal(fimQueParou(antes, enviando), null);
  // Visita de retorno nunca avisa.
  assert.equal(fimQueParou(comecar(ROTEIRO), { ...parado, retorno: true }), null);
});

const op = (id: string, text: string) => ({ id, text });
const perg = (id: string, options: { id: string; text: string }[]) => ({ id, type: "pergunta" as const, text: `Pergunta ${id}?`, label: id, options });

/** pa → (campo nome) → pb → WhatsApp → fim. A opção "desvio" passa por px; "fora" vai a pc1 → pc2 → fim desqualificado. */
const DESVIO: ChatFlow = {
  v: 1,
  start: "pa",
  nodes: [
    perg("pa", [op("direto", "Direto"), op("desvio", "Desvio"), op("fora", "Fora")]),
    perg("px", [op("ok", "Ok")]),
    { id: "cn", type: "campo", field: "nome", text: "Seu nome?", label: "Nome" },
    perg("pb", [op("ok", "Ok")]),
    { id: "w1", type: "campo", field: "whatsapp", text: "Seu WhatsApp?", label: "WhatsApp" },
    perg("pc1", [op("ok", "Ok")]),
    perg("pc2", [op("ok", "Ok")]),
    { id: "fq", type: "fim", result: "qualificado", name: "Quente", text: "Pronto!", tag: "quente", code: "AT-Q" },
    { id: "fd", type: "fim", result: "desqualificado", name: "Fora", text: "Obrigado." },
  ],
  edges: [
    { from: "pa", out: "direto", to: "cn" },
    { from: "pa", out: "desvio", to: "px" },
    { from: "pa", out: "fora", to: "pc1" },
    { from: "px", out: "ok", to: "cn" },
    { from: "cn", out: "next", to: "pb" },
    { from: "pb", out: "ok", to: "w1" },
    { from: "w1", out: "next", to: "fq" },
    { from: "pc1", out: "ok", to: "pc2" },
    { from: "pc2", out: "ok", to: "fd" },
  ],
};

test("desvio: abre pelo caminho curto; dentro do desvio o total sobe 1; fora dele não", () => {
  let e = comecar(DESVIO);
  assert.equal(textoDoTopo("Atendimento", DESVIO, e), "Atendimento · pergunta 1 de 2");
  const direto = escolher(DESVIO, e, "direto");
  e = escolher(DESVIO, e, "desvio");
  assert.equal(textoDoTopo("Atendimento", DESVIO, e), "Atendimento · pergunta 2 de 3");
  e = escolher(DESVIO, e, "ok");
  e = preencher(DESVIO, e, "Ana");
  assert.equal(textoDoTopo("Atendimento", DESVIO, e), "Atendimento · pergunta 3 de 3");
  // Pelo caminho direto o total fica em 2.
  const dd = preencher(DESVIO, direto, "Ana");
  assert.equal(textoDoTopo("Atendimento", DESVIO, dd), "Atendimento · pergunta 2 de 2");
});

test("campo no meio: sem contador, barra com respondidas/total, e não muda o n da pergunta seguinte", () => {
  const e = escolher(DESVIO, comecar(DESVIO), "direto");
  assert.deepEqual(progresso(DESVIO, e), { n: null, total: 2, cheios: 1 });
  assert.equal(textoDoTopo("Atendimento", DESVIO, e), "Atendimento");
  assert.deepEqual(progresso(DESVIO, preencher(DESVIO, e, "Ana")), { n: 2, total: 2, cheios: 1 });
  const noZap = escolher(DESVIO, preencher(DESVIO, e, "Ana"), "ok");
  assert.deepEqual(progresso(DESVIO, noZap), { n: null, total: 2, cheios: 2 });
});

test("ramo que só leva a fim desqualificado usa o caminho mais longo", () => {
  const e = escolher(DESVIO, comecar(DESVIO), "fora");
  assert.deepEqual(progresso(DESVIO, e), { n: 2, total: 3, cheios: 1 });
  assert.equal(textoDoTopo("Atendimento", DESVIO, e), "Atendimento · pergunta 2 de 3");
});

test("roteiro sem pergunta de toque: sem contador e sem barra", () => {
  const SO_CAMPOS: ChatFlow = {
    v: 1,
    start: "n1",
    nodes: [
      { id: "n1", type: "campo", field: "nome", text: "Seu nome?", label: "Nome" },
      { id: "w1", type: "campo", field: "whatsapp", text: "Seu WhatsApp?", label: "WhatsApp" },
      { id: "fq", type: "fim", result: "qualificado", name: "Quente", text: "Pronto!" },
    ],
    edges: [
      { from: "n1", out: "next", to: "w1" },
      { from: "w1", out: "next", to: "fq" },
    ],
  };
  let e = comecar(SO_CAMPOS);
  assert.equal(progresso(SO_CAMPOS, e), null);
  e = preencher(SO_CAMPOS, e, "Ana");
  assert.equal(progresso(SO_CAMPOS, e), null);
  assert.equal(textoDoTopo("Atendimento", SO_CAMPOS, e), "Atendimento");
});
