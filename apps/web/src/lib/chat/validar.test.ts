import assert from "node:assert/strict";
import { test } from "node:test";

import { LIMITES } from "./schema";
import type { Aresta, ChatFlow, ChatNode, NoFim, TipoDeCampo } from "./tipos";
import { pendenciasDoRoteiro, podePublicar } from "./validar";

// Grafos pequenos, escritos à mão. Os construtores só poupam digitação.
const msg = (id: string, text = "Oi!"): ChatNode => ({ id, type: "mensagem", text });
const perg = (id: string, ...opcoes: string[]): ChatNode => ({
  id,
  type: "pergunta",
  text: "Pergunta?",
  label: "Rótulo",
  options: opcoes.map((o) => ({ id: o, text: `Opção ${o}` })),
});
const campo = (id: string, field: TipoDeCampo): ChatNode => ({ id, type: "campo", field, text: "Digite:", label: "Campo" });
const se = (id: string, ...testes: [string, string[]][]): ChatNode => ({
  id,
  type: "se",
  when: { all: [{ any: testes.map(([node, opcoes]) => ({ node, in: opcoes })) }] },
});
const fim = (id: string, result: NoFim["result"], extra: Partial<NoFim> = {}): ChatNode => ({
  id,
  type: "fim",
  result,
  name: `Final ${id}`,
  text: "Até mais.",
  ...extra,
});
const liga = (from: string, out: string, to: string): Aresta => ({ from, out, to });
const fluxo = (start: string, nodes: ChatNode[], edges: Aresta[]): ChatFlow => ({ v: 1, start, nodes, edges });

/** `codigo:no` de cada pendência, na ordem. */
const codigos = (flow: ChatFlow): string[] => pendenciasDoRoteiro(flow).map((p) => `${p.codigo}:${p.no ?? "-"}`);

/**
 * oi → uso ─ loja ─→ zap → passou (qualificado)
 *          └─ familia → parou (desqualificado)
 */
const NOS_BONS = (): ChatNode[] => [
  msg("oi"),
  perg("uso", "loja", "familia"),
  campo("zap", "whatsapp"),
  fim("passou", "qualificado"),
  fim("parou", "desqualificado"),
];
const ARESTAS_BOAS = (): Aresta[] => [
  liga("oi", "next", "uso"),
  liga("uso", "loja", "zap"),
  liga("uso", "familia", "parou"),
  liga("zap", "next", "passou"),
];
const BOM = (): ChatFlow => fluxo("oi", NOS_BONS(), ARESTAS_BOAS());

test("roteiro certo: nenhuma pendência, pode publicar", () => {
  assert.deepEqual(pendenciasDoRoteiro(BOM()), []);
  assert.equal(podePublicar([]), true);
});

test("inicio: `start` que não é um nó (e as análises de caminho nem rodam)", () => {
  const p = pendenciasDoRoteiro({ ...BOM(), start: "sumiu" });
  assert.deepEqual(p, [{ nivel: "erro", codigo: "inicio", no: null, texto: "O roteiro está sem o primeiro bloco." }]);
  assert.equal(podePublicar(p), false);
});

test("aresta: para nó que não existe, de nó que não existe, de saída que não existe, saída com duas, saída de fim", () => {
  const trocando = (de: string, saida: string, nova: Aresta) =>
    fluxo("oi", NOS_BONS(), ARESTAS_BOAS().map((a) => (a.from === de && a.out === saida ? nova : a)));

  assert.deepEqual(codigos(trocando("zap", "next", liga("zap", "next", "sumiu"))), ["aresta:zap", "sem-qualificado:-", "inalcancavel:passou"]);
  assert.deepEqual(codigos(fluxo("oi", NOS_BONS(), [...ARESTAS_BOAS(), liga("sumiu", "next", "oi")])), ["aresta:-"]);
  assert.deepEqual(codigos(fluxo("oi", NOS_BONS(), [...ARESTAS_BOAS(), liga("uso", "atacado", "zap")])), ["aresta:uso"]);
  assert.deepEqual(codigos(fluxo("oi", NOS_BONS(), [...ARESTAS_BOAS(), liga("uso", "loja", "parou")])), ["aresta:uso"]);
  assert.deepEqual(codigos(fluxo("oi", NOS_BONS(), [...ARESTAS_BOAS(), liga("passou", "next", "oi")])), ["aresta:passou"]);
});

test("saida-solta: opção, `next` e `sim`/`nao` sem aresta", () => {
  const sem = (de: string, saida: string) => fluxo("oi", NOS_BONS(), ARESTAS_BOAS().filter((a) => !(a.from === de && a.out === saida)));

  const opcao = pendenciasDoRoteiro(sem("uso", "familia"));
  assert.deepEqual(opcao[0], { nivel: "erro", codigo: "saida-solta", no: "uso", texto: 'A opção "Opção familia" não leva a lugar nenhum.' });

  assert.equal(codigos(sem("oi", "next"))[0], "saida-solta:oi");
  assert.equal(codigos(sem("zap", "next"))[0], "saida-solta:zap");

  const comRegra = fluxo(
    "uso",
    [perg("uso", "loja", "casa"), campo("zap", "whatsapp"), se("regra", ["uso", ["loja"]]), fim("quente", "qualificado"), fim("morna", "qualificado")],
    [liga("uso", "loja", "zap"), liga("uso", "casa", "zap"), liga("zap", "next", "regra"), liga("regra", "sim", "quente")],
  );
  const p = pendenciasDoRoteiro(comRegra);
  assert.deepEqual(p[0], { nivel: "erro", codigo: "saida-solta", no: "regra", texto: 'A regra não diz para onde ir quando a resposta é "não".' });
  assert.deepEqual(p.map((x) => x.codigo), ["saida-solta", "inalcancavel"]);
});

test("ciclo: volta para um bloco anterior, laço no próprio bloco e ciclo em parte solta", () => {
  // uso.familia volta para o começo em vez de parar.
  const volta = fluxo(
    "oi",
    [msg("oi"), perg("uso", "loja", "familia"), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [liga("oi", "next", "uso"), liga("uso", "loja", "zap"), liga("uso", "familia", "oi"), liga("zap", "next", "passou")],
  );
  assert.deepEqual(codigos(volta), ["ciclo:uso"]);

  const laco = fluxo("m", [msg("m")], [liga("m", "next", "m")]);
  assert.deepEqual(codigos(laco), ["ciclo:m", "sem-qualificado:-"]);

  const solto = fluxo("oi", [...NOS_BONS(), msg("x"), msg("y")], [...ARESTAS_BOAS(), liga("x", "next", "y"), liga("y", "next", "x")]);
  assert.deepEqual(codigos(solto), ["ciclo:y", "inalcancavel:x", "inalcancavel:y"]);
});

test("dois caminhos que se juntam não são ciclo", () => {
  const losango = fluxo(
    "uso",
    [perg("uso", "loja", "casa"), msg("a"), msg("b"), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [liga("uso", "loja", "a"), liga("uso", "casa", "b"), liga("a", "next", "zap"), liga("b", "next", "zap"), liga("zap", "next", "passou")],
  );
  assert.deepEqual(codigos(losango), []);
});

test("sem-qualificado: só final desqualificado no caminho", () => {
  const soPara = fluxo("oi", [msg("oi"), fim("parou", "desqualificado")], [liga("oi", "next", "parou")]);
  assert.deepEqual(codigos(soPara), ["sem-qualificado:-"]);

  // O qualificado existe, mas nenhum caminho chega nele.
  const longe = fluxo("oi", [msg("oi"), fim("parou", "desqualificado"), fim("passou", "qualificado")], [liga("oi", "next", "parou")]);
  assert.deepEqual(codigos(longe), ["sem-qualificado:-", "inalcancavel:passou"]);
});

test("sem-whatsapp: um caminho chega no qualificado sem passar pelo campo do WhatsApp", () => {
  // loja passa pelo campo; casa vai direto.
  const atalho = fluxo(
    "uso",
    [perg("uso", "loja", "casa"), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [liga("uso", "loja", "zap"), liga("uso", "casa", "passou"), liga("zap", "next", "passou")],
  );
  const p = pendenciasDoRoteiro(atalho);
  assert.deepEqual(p, [
    { nivel: "erro", codigo: "sem-whatsapp", no: "passou", texto: "Dá para chegar neste final qualificado sem passar pelo campo do WhatsApp." },
  ]);

  // E-mail não vale como WhatsApp.
  const soEmail = fluxo("mail", [campo("mail", "email"), fim("passou", "qualificado")], [liga("mail", "next", "passou")]);
  assert.deepEqual(codigos(soEmail), ["sem-whatsapp:passou"]);

  // Um campo de WhatsApp em cada caminho resolve.
  const doisCampos = fluxo(
    "uso",
    [perg("uso", "loja", "casa"), campo("zap1", "whatsapp"), campo("zap2", "whatsapp"), fim("passou", "qualificado")],
    [liga("uso", "loja", "zap1"), liga("uso", "casa", "zap2"), liga("zap1", "next", "passou"), liga("zap2", "next", "passou")],
  );
  assert.deepEqual(codigos(doisCampos), []);
});

test("se-orfao: pergunta ou opção que não existe, nó que não é pergunta", () => {
  const com = (regra: ChatNode) =>
    fluxo(
      "uso",
      [perg("uso", "loja", "casa"), campo("zap", "whatsapp"), regra, fim("quente", "qualificado"), fim("morna", "qualificado")],
      [liga("uso", "loja", "zap"), liga("uso", "casa", "zap"), liga("zap", "next", "regra"), liga("regra", "sim", "quente"), liga("regra", "nao", "morna")],
    );
  assert.deepEqual(codigos(com(se("regra", ["uso", ["loja"]]))), []);
  assert.deepEqual(codigos(com(se("regra", ["sumiu", ["loja"]]))), ["se-orfao:regra"]);
  assert.deepEqual(codigos(com(se("regra", ["uso", ["loja", "atacado"]]))), ["se-orfao:regra"]);
  assert.deepEqual(codigos(com(se("regra", ["zap", ["loja"]]))), ["se-orfao:regra"]);
});

test("se-orfao: a pergunta testada não vem antes do `se` em todo caminho", () => {
  // Só quem responde `loja` passa pela pergunta `extra`; `casa` chega na regra sem ela.
  const desvio = fluxo(
    "uso",
    [perg("uso", "loja", "casa"), perg("extra", "a", "b"), campo("zap", "whatsapp"), se("regra", ["extra", ["a"]]), fim("quente", "qualificado"), fim("morna", "qualificado")],
    [
      liga("uso", "loja", "extra"),
      liga("uso", "casa", "zap"),
      liga("extra", "a", "zap"),
      liga("extra", "b", "zap"),
      liga("zap", "next", "regra"),
      liga("regra", "sim", "quente"),
      liga("regra", "nao", "morna"),
    ],
  );
  const p = pendenciasDoRoteiro(desvio);
  assert.deepEqual(p, [
    { nivel: "erro", codigo: "se-orfao", no: "regra", texto: "A regra olha a resposta de uma pergunta que nem todo caminho faz antes dela." },
  ]);

  // A pergunta vem DEPOIS da regra.
  const depois = fluxo(
    "regra",
    [se("regra", ["uso", ["loja"]]), perg("uso", "loja", "casa"), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [liga("regra", "sim", "uso"), liga("regra", "nao", "uso"), liga("uso", "loja", "zap"), liga("uso", "casa", "zap"), liga("zap", "next", "passou")],
  );
  assert.deepEqual(codigos(depois), ["se-orfao:regra"]);
});

test("texto-vazio: nó sem texto, pergunta com 1 opção, opção sem texto, final sem nome, botão sem endereço", () => {
  const trocando = (id: string, novo: ChatNode) => fluxo("oi", NOS_BONS().map((n) => (n.id === id ? novo : n)), ARESTAS_BOAS());

  assert.deepEqual(codigos(trocando("oi", msg("oi", "  \n "))), ["texto-vazio:oi"]);
  assert.deepEqual(codigos(trocando("parou", fim("parou", "desqualificado", { name: " " }))), ["texto-vazio:parou"]);
  assert.deepEqual(codigos(trocando("parou", fim("parou", "desqualificado", { text: "" }))), ["texto-vazio:parou"]);
  assert.deepEqual(codigos(trocando("parou", fim("parou", "desqualificado", { exit: { label: "Entrar no grupo VIP", url: "" } }))), ["texto-vazio:parou"]);
  assert.deepEqual(codigos(trocando("parou", fim("parou", "desqualificado", { exit: { label: "", url: "https://loja-exemplo.com.br/vip" } }))), ["texto-vazio:parou"]);
  assert.deepEqual(
    codigos(trocando("parou", fim("parou", "desqualificado", { exit: { label: "Entrar no grupo VIP", url: "https://loja-exemplo.com.br/vip" } }))),
    [],
  );

  const semTexto = perg("uso", "loja", "familia");
  if (semTexto.type === "pergunta") semTexto.options[1].text = "";
  assert.deepEqual(codigos(trocando("uso", semTexto)), ["texto-vazio:uso"]);

  const umaOpcao = fluxo(
    "uso",
    [perg("uso", "loja"), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [liga("uso", "loja", "zap"), liga("zap", "next", "passou")],
  );
  const p = pendenciasDoRoteiro(umaOpcao);
  assert.deepEqual(p, [{ nivel: "erro", codigo: "texto-vazio", no: "uso", texto: "A pergunta precisa de pelo menos 2 opções." }]);
});

test("limite: tamanho de cada texto", () => {
  const trocando = (id: string, novo: ChatNode) => fluxo("oi", NOS_BONS().map((n) => (n.id === id ? novo : n)), ARESTAS_BOAS());
  const x = (n: number) => "x".repeat(n);

  assert.deepEqual(codigos(trocando("oi", msg("oi", x(LIMITES.textoDoNo)))), []);
  assert.deepEqual(codigos(trocando("oi", msg("oi", x(LIMITES.textoDoNo + 1)))), ["limite:oi"]);
  assert.deepEqual(codigos(trocando("zap", { ...campo("zap", "whatsapp"), label: x(LIMITES.label + 1) } as ChatNode)), ["limite:zap"]);
  assert.deepEqual(codigos(trocando("passou", fim("passou", "qualificado", { name: x(LIMITES.name + 1) }))), ["limite:passou"]);
  assert.deepEqual(codigos(trocando("passou", fim("passou", "qualificado", { tag: x(LIMITES.tag + 1) }))), ["limite:passou"]);
  assert.deepEqual(codigos(trocando("passou", fim("passou", "qualificado", { code: x(LIMITES.code + 1) }))), ["limite:passou"]);
  assert.deepEqual(codigos(trocando("passou", fim("passou", "qualificado", { tag: x(LIMITES.tag), code: x(LIMITES.code) }))), []);
  assert.deepEqual(
    codigos(trocando("parou", fim("parou", "desqualificado", { exit: { label: x(LIMITES.rotuloDaSaida + 1), url: "https://loja-exemplo.com.br" } }))),
    ["limite:parou"],
  );
  assert.deepEqual(
    codigos(trocando("parou", fim("parou", "desqualificado", { exit: { label: "Ver", url: `https://loja-exemplo.com.br/${x(LIMITES.url)}` } }))),
    ["limite:parou"],
  );

  const opcaoLonga = perg("uso", "loja", "familia");
  if (opcaoLonga.type === "pergunta") opcaoLonga.options[0].text = x(LIMITES.textoDaOpcao + 1);
  assert.deepEqual(codigos(trocando("uso", opcaoLonga)), ["limite:uso"]);
});

test("limite: 9 opções, 61 blocos, 11 finais e roteiro acima de 64 KB", () => {
  const ids = Array.from({ length: LIMITES.opcoes + 1 }, (_, i) => `o${i}`);
  const muitasOpcoes = fluxo(
    "uso",
    [perg("uso", ...ids), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [...ids.map((o) => liga("uso", o, "zap")), liga("zap", "next", "passou")],
  );
  const p = pendenciasDoRoteiro(muitasOpcoes);
  assert.deepEqual(p, [{ nivel: "erro", codigo: "limite", no: "uso", texto: "A pergunta tem 9 opções. O limite é 8." }]);

  // m0 → m1 → … → zap → passou, com `mensagens` mensagens na fila.
  const fila = (mensagens: number, texto = "Oi!") => {
    const nodes: ChatNode[] = Array.from({ length: mensagens }, (_, i) => msg(`m${i}`, texto));
    const edges: Aresta[] = nodes.map((n, i) => liga(n.id, "next", i + 1 < mensagens ? `m${i + 1}` : "zap"));
    return fluxo("m0", [...nodes, campo("zap", "whatsapp"), fim("passou", "qualificado")], [...edges, liga("zap", "next", "passou")]);
  };
  assert.deepEqual(codigos(fila(LIMITES.nos - 2)), []);
  assert.deepEqual(pendenciasDoRoteiro(fila(LIMITES.nos - 1)), [
    { nivel: "erro", codigo: "limite", no: null, texto: "O roteiro tem 61 blocos. O limite é 60." },
  ]);

  // Cada texto está dentro do limite (600), mas 58 deles com letra acentuada passam de 64 KB.
  assert.deepEqual(codigos(fila(LIMITES.nos - 2, "ã".repeat(LIMITES.textoDoNo))), ["limite:-"]);

  // Uma pergunta de 8 opções, cada uma num final; mais 3 finais desqualificados numa segunda pergunta.
  const oito = Array.from({ length: 8 }, (_, i) => `a${i}`);
  const muitosFins = fluxo(
    "zap",
    [
      campo("zap", "whatsapp"),
      perg("p1", ...oito),
      perg("p2", "b0", "b1", "b2"),
      ...oito.slice(0, 7).map((o) => fim(`f_${o}`, "qualificado")),
      ...["b0", "b1", "b2"].map((o) => fim(`f_${o}`, "desqualificado")),
      fim("f_extra", "qualificado"),
    ],
    [
      liga("zap", "next", "p1"),
      ...oito.slice(0, 7).map((o) => liga("p1", o, `f_${o}`)),
      liga("p1", "a7", "p2"),
      liga("p2", "b0", "f_b0"),
      liga("p2", "b1", "f_b1"),
      liga("p2", "b2", "f_b2"),
    ],
  );
  const dosFins = pendenciasDoRoteiro(muitosFins);
  assert.deepEqual(dosFins[0], { nivel: "erro", codigo: "limite", no: null, texto: "O roteiro tem 11 finais. O limite é 10." });
});

test("inalcancavel é aviso: aparece, mas não barra a publicação", () => {
  const p = pendenciasDoRoteiro(fluxo("oi", [...NOS_BONS(), msg("solto")], [...ARESTAS_BOAS(), liga("solto", "next", "parou")]));
  assert.deepEqual(p, [{ nivel: "aviso", codigo: "inalcancavel", no: "solto", texto: "Nenhum caminho chega neste bloco." }]);
  assert.equal(podePublicar(p), true);
});

test("contato-antes-de-parar: WhatsApp ou e-mail pedido antes de uma resposta que ainda pode parar", () => {
  // zap → uso ─ loja → passou / familia → parou
  const cedo = (field: TipoDeCampo) =>
    fluxo(
      "contato",
      [campo("contato", field), perg("uso", "loja", "familia"), campo("zap", "whatsapp"), fim("passou", "qualificado"), fim("parou", "desqualificado")],
      [liga("contato", "next", "uso"), liga("uso", "loja", "zap"), liga("uso", "familia", "parou"), liga("zap", "next", "passou")],
    );
  assert.deepEqual(pendenciasDoRoteiro(cedo("whatsapp")), [
    { nivel: "aviso", codigo: "contato-antes-de-parar", no: "contato", texto: "O chat pede o contato antes de uma resposta que ainda pode encerrar a conversa." },
  ]);
  assert.deepEqual(codigos(cedo("email")), ["contato-antes-de-parar:contato"]);
  // Nome e texto livre não são contato.
  assert.deepEqual(codigos(cedo("nome")), []);
  assert.deepEqual(codigos(cedo("texto")), []);
  assert.equal(podePublicar(pendenciasDoRoteiro(cedo("whatsapp"))), true);
});

test("erro vem antes de aviso, e a mesma pendência não se repete", () => {
  // `solto` é inalcançável (aviso, achado cedo) e `oi` está sem texto (erro).
  const flow = fluxo("oi", [msg("solto"), ...NOS_BONS().map((n) => (n.id === "oi" ? msg("oi", "") : n))], [liga("solto", "next", "uso"), ...ARESTAS_BOAS()]);
  assert.deepEqual(codigos(flow), ["texto-vazio:oi", "inalcancavel:solto"]);

  // Duas arestas ruins iguais: uma pendência só.
  const repetida = fluxo("oi", NOS_BONS(), [...ARESTAS_BOAS(), liga("sumiu", "next", "oi"), liga("sumiu", "next", "uso")]);
  assert.deepEqual(codigos(repetida), ["aresta:-"]);
});

test("custo: 28 perguntas em fila com 2 opções cada (268 milhões de caminhos) valida na hora", () => {
  const perguntas = 28;
  const nodes: ChatNode[] = [];
  const edges: Aresta[] = [];
  for (let i = 0; i < perguntas; i++) {
    nodes.push(perg(`p${i}`, "a", "b"));
    const proximo = i + 1 < perguntas ? `p${i + 1}` : "zap";
    edges.push(liga(`p${i}`, "a", proximo), liga(`p${i}`, "b", proximo));
  }
  nodes.push(campo("zap", "whatsapp"), se("regra", ["p0", ["a"]], ["p27", ["b"]]), fim("quente", "qualificado"), fim("morna", "qualificado"));
  edges.push(liga("zap", "next", "regra"), liga("regra", "sim", "quente"), liga("regra", "nao", "morna"));

  const antes = Date.now();
  assert.deepEqual(pendenciasDoRoteiro(fluxo("p0", nodes, edges)), []);
  assert.ok(Date.now() - antes < 1000, "a validação não pode enumerar caminhos");
});
