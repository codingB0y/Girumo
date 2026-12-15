import assert from "node:assert/strict";
import { test } from "node:test";

import type { Ajustes, Andamento, Aparencia, ChatFlow, ChatNode, DadosDoChat, OrigemDaVisita, Pendencia, Respostas, Resumo } from "./tipos";

// `tsx --test` não confere tipo: quem trava o contrato deste arquivo é o `tsc` do gate, que
// compila estes exemplos. O que roda aqui confere as chaves que viram JSON no banco e no documento.

const ROTEIRO: ChatFlow = {
  v: 1,
  start: "oi",
  nodes: [
    { id: "oi", type: "mensagem", text: "Oi!" },
    { id: "uso", type: "pergunta", text: "Você compra pra quê?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja física" }] },
    { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "regra", type: "se", when: { all: [{ any: [{ node: "uso", in: ["loja"] }] }] } },
    { id: "passou", type: "fim", result: "qualificado", name: "Passou", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
    { id: "parou", type: "fim", result: "desqualificado", name: "Parou", text: "Até mais.", exit: { label: "Ver o site", url: "https://loja-exemplo.com.br" } },
  ],
  edges: [{ from: "oi", out: "next", to: "uso" }],
};

/** Saídas de cada tipo de nó. O `never` do fim quebra o `tsc` se entrar um tipo novo sem tratar aqui. */
function saidas(no: ChatNode): string[] {
  switch (no.type) {
    case "mensagem":
    case "campo":
      return ["next"];
    case "pergunta":
      return no.options.map((o) => o.id);
    case "se":
      return ["sim", "nao"];
    case "fim":
      return [];
    default: {
      const nunca: never = no;
      return nunca;
    }
  }
}

test("cada tipo de nó tem as saídas do contrato", () => {
  assert.deepEqual(ROTEIRO.nodes.map(saidas), [["next"], ["loja"], ["next"], ["sim", "nao"], [], []]);
});

test("as chaves que viram JSON são as do contrato, sem snake_case", () => {
  const origem: OrigemDaVisita = {
    pagina: "https://loja-exemplo.com.br/kits",
    entrada: "https://loja-exemplo.com.br/",
    referrer: null,
    utm: { source: "meta", medium: "cpc", campaign: "atacado", content: "video-1", term: "conjunto-a" },
    fbclid: null,
    gclid: null,
    fbc: null,
    fbp: null,
  };
  const aparencia: Aparencia = {
    nome: "",
    linha: "Atendimento",
    foto: null,
    cores: { topo: "#173F68", botoes: "#E98B2B", respostas: "#D6E6F6" },
    letra: "sistema",
    balao: { ligado: true, texto: "Fale com a gente", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
  };
  const ajustes: Ajustes = {
    destino: { tipo: "whatsapp", numero: "+5511900000000" },
    deepLink: true,
    abrirWhatsappSozinho: true,
    reconhecerRetorno: true,
    horario: "",
    pixel: { navegador: true, servidor: true },
    googleAds: { conta: null, conversao: null },
    privacidadeUrl: null,
  };
  const dados: DadosDoChat = {
    chat: "gw_0123456789abcdef",
    versao: 1,
    token: "t",
    teste: false,
    roteiro: ROTEIRO,
    aparencia,
    loja: "Loja Exemplo",
    destino: ajustes.destino.tipo,
    abrirWhatsappSozinho: ajustes.abrirWhatsappSozinho,
    reconhecerRetorno: ajustes.reconhecerRetorno,
    horario: ajustes.horario,
    pixel: ajustes.pixel.navegador,
    privacidadeUrl: ajustes.privacidadeUrl,
  };
  assert.deepEqual(Object.keys(dados), [
    "chat", "versao", "token", "teste", "roteiro", "aparencia", "loja", "destino",
    "abrirWhatsappSozinho", "reconhecerRetorno", "horario", "pixel", "privacidadeUrl",
  ]);
  assert.deepEqual(Object.keys(origem), ["pagina", "entrada", "referrer", "utm", "fbclid", "gclid", "fbc", "fbp"]);
  assert.deepEqual(Object.keys(ROTEIRO), ["v", "start", "nodes", "edges"]);
  assert.deepEqual(JSON.parse(JSON.stringify(dados)), dados);
});

test("respostas, andamento, pendência e resumo têm a forma que os outros PRs consomem", () => {
  const respostas: Respostas = { escolhas: { uso: "loja" }, campos: { zap: true } };
  const andamentos: Andamento[] = [
    { tipo: "aguardando", no: { id: "zap", type: "campo", field: "whatsapp", text: "", label: "" }, trilha: ["oi", "uso", "zap"] },
    { tipo: "fim", no: { id: "parou", type: "fim", result: "desqualificado", name: "Parou", text: "" }, trilha: ["oi", "uso", "parou"] },
    { tipo: "quebrado", em: "oi", trilha: ["oi"] },
  ];
  const pendencia: Pendencia = { nivel: "erro", codigo: "ciclo", no: "oi", texto: "x" };
  const resumo: Resumo = { linhas: [{ rotulo: "Nome", valor: "Ana" }], texto: "Oi!" };
  assert.deepEqual(andamentos.map((a) => a.tipo), ["aguardando", "fim", "quebrado"]);
  assert.deepEqual(Object.keys(respostas), ["escolhas", "campos"]);
  // Campo que dá para pular: `opcional` no nó e `""` em `campos` ("pulou").
  const email: ChatNode = { id: "email", type: "campo", field: "email", text: "E o seu e-mail?", label: "E-mail", opcional: true };
  const pulou: Respostas = { escolhas: {}, campos: { zap: true, email: "" } };
  assert.deepEqual(Object.keys(email), ["id", "type", "field", "text", "label", "opcional"]);
  assert.equal(pulou.campos.email, "");
  assert.deepEqual(Object.keys(pendencia), ["nivel", "codigo", "no", "texto"]);
  assert.deepEqual(Object.keys(resumo), ["linhas", "texto"]);
});
