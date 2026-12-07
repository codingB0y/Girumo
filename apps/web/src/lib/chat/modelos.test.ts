import assert from "node:assert/strict";
import { test } from "node:test";

import { MODELOS } from "./modelos";
import { andar, comNome } from "./motor";
import { montarResumo } from "./resumo";
import { roteiroSchema } from "./schema";
import type { Andamento, ChatFlow, Respostas } from "./tipos";
import { pendenciasDoRoteiro } from "./validar";

const modelo = (chave: string): ChatFlow => {
  const achado = MODELOS.find((m) => m.chave === chave);
  if (!achado) throw new Error(`modelo ${chave} não existe`);
  return achado.roteiro;
};
const ATACADO = modelo("pre-atendimento-atacado");

type Visita = { escolhas: Record<string, string>; campos: Record<string, string> };

/**
 * A conversa como o navegador faz: anda, responde SÓ o que o chat pediu e anda de novo.
 * `pedidos` é a lista do que foi perguntado, na ordem. Campo com `""` na visita é o botão
 * "Pular", que só existe em campo que dá para pular.
 */
function conversar(flow: ChatFlow, visita: Visita): { fim: Andamento; pedidos: string[]; dadas: Respostas } {
  const dadas: Respostas = { escolhas: {}, campos: {} };
  const pedidos: string[] = [];
  for (let i = 0; i <= flow.nodes.length; i++) {
    const a = andar(flow, dadas);
    if (a.tipo !== "aguardando") return { fim: a, pedidos, dadas };
    pedidos.push(a.no.id);
    if (a.no.type === "pergunta") {
      const escolha = visita.escolhas[a.no.id];
      assert.ok(escolha, `a visita não tem resposta para ${a.no.id}`);
      dadas.escolhas[a.no.id] = escolha;
    } else {
      const valor = visita.campos[a.no.id];
      assert.equal(typeof valor, "string", `a visita não tem resposta para ${a.no.id}`);
      if (valor === "") assert.equal(a.no.opcional, true, `${a.no.id} não tem o botão Pular`);
      dadas.campos[a.no.id] = valor;
    }
  }
  throw new Error("a conversa não terminou");
}

/** Quem passa em tudo e sai quente: loja física, verba de R$ 1.000 a R$ 2.000, essa semana. */
const QUENTE: Visita = {
  escolhas: { uso: "loja", idade: "de1a8", verba: "de1000", decide: "eu", quando: "semana" },
  campos: { nome: "marina souza", zap: "+5511900000000", email: "marina@loja-exemplo.com.br" },
};
const com = (escolhas: Record<string, string>): Visita => ({ ...QUENTE, escolhas: { ...QUENTE.escolhas, ...escolhas } });

test("os três modelos, nesta ordem, com nome, descrição e passos", () => {
  assert.deepEqual(MODELOS.map((m) => m.chave), ["pre-atendimento-atacado", "simples", "em-branco"]);
  assert.deepEqual(MODELOS.map((m) => m.nome), ["Pré-atendimento atacado", "Simples: nome e WhatsApp", "Em branco"]);
  for (const m of MODELOS) {
    assert.ok(m.descricao.length > 20, m.chave);
    assert.ok(m.passos.length >= 3 && m.passos.every((p) => p.trim().length > 0), m.chave);
  }
});

test("todo modelo passa na forma e publica como está, sem pendência nenhuma", () => {
  for (const m of MODELOS) {
    const lido = roteiroSchema.safeParse(JSON.parse(JSON.stringify(m.roteiro)));
    assert.equal(lido.success, true, m.chave);
    if (lido.success) assert.deepEqual(lido.data, m.roteiro, m.chave);
    assert.deepEqual(pendenciasDoRoteiro(m.roteiro), [], m.chave);
  }
});

test("nenhum final de modelo traz botão de saída, e cada modelo tem o mínimo que publica", () => {
  for (const m of MODELOS) {
    for (const no of m.roteiro.nodes) if (no.type === "fim") assert.equal(no.exit, undefined, `${m.chave}/${no.id}`);
  }
  assert.deepEqual(modelo("simples").nodes.map((n) => (n.type === "campo" ? `campo:${n.field}` : n.type)), ["mensagem", "campo:nome", "campo:whatsapp", "campo:email", "fim"]);
  assert.deepEqual(modelo("em-branco").nodes.map((n) => (n.type === "campo" ? `campo:${n.field}` : n.type)), ["mensagem", "campo:whatsapp", "fim"]);
});

test("atacado e simples pedem o e-mail logo depois do WhatsApp, num campo que dá para pular", () => {
  for (const chave of ["pre-atendimento-atacado", "simples"]) {
    const flow = modelo(chave);
    const zap = flow.nodes.find((n) => n.type === "campo" && n.field === "whatsapp");
    const email = flow.nodes.find((n) => n.type === "campo" && n.field === "email");
    assert.ok(zap && email, chave);
    if (!zap || zap.type !== "campo" || !email || email.type !== "campo") continue;
    assert.equal(email.opcional, true, chave);
    assert.equal(zap.opcional, undefined, chave);
    assert.equal(email.label, "E-mail", chave);
    assert.equal(email.text, "E o seu e-mail? Ajuda a gente a achar o seu cadastro quando você fechar o pedido.", chave);
    assert.deepEqual(flow.edges.filter((a) => a.from === zap.id), [{ from: zap.id, out: "next", to: email.id }], chave);
  }
  // O modelo em branco fica no mínimo que publica: a loja acrescenta o e-mail no editor.
  assert.equal(modelo("em-branco").nodes.some((n) => n.type === "campo" && n.field === "email"), false);
  // Só o e-mail dá para pular: nome e WhatsApp são obrigatórios em todo modelo.
  for (const m of MODELOS) {
    for (const no of m.roteiro.nodes) if (no.type === "campo" && no.field !== "email") assert.equal(no.opcional, undefined, `${m.chave}/${no.id}`);
  }
});

test("atacado: as perguntas do roteiro aprovado, na ordem, com o rótulo do resumo", () => {
  const { pedidos } = conversar(ATACADO, QUENTE);
  assert.deepEqual(pedidos, ["nome", "uso", "idade", "verba", "decide", "quando", "zap", "email"]);

  const perguntas = ATACADO.nodes.filter((n) => n.type === "pergunta");
  assert.deepEqual(
    perguntas.map((p) => (p.type === "pergunta" ? [p.text, p.label, p.options.length] : null)),
    [
      ["Você compra pra quê?", "Pra quê", 5],
      ["Que idade sai mais aí?", "Idade que mais sai", 4],
      ["Quanto você separou pro primeiro pedido?", "Primeiro pedido", 4],
      ["Quem decide essa compra?", "Quem decide", 3],
      ["Quando você quer fazer o pedido?", "Quando", 3],
    ],
  );
  const textos = ATACADO.nodes.map((n) => (n.type === "se" ? "" : n.text));
  assert.equal(textos[0], "Oi! Que bom que você veio.");
  assert.equal(textos[1], "Antes de te passar pra vendedora, vou te fazer umas perguntas rapidinhas. Como posso te chamar?");
  assert.ok(textos.includes("Agora me passa o seu WhatsApp com DDD, que a vendedora te chama por lá."));
});

test("atacado: as três respostas que param não pedem WhatsApp nem e-mail e terminam desqualificadas com o motivo certo", () => {
  const param: [string, string, string][] = [
    ["uso", "familia", "Só pra família"],
    ["verba", "ate500", "Verba abaixo do mínimo"],
    ["quando", "pesquisa", "Só pesquisando"],
  ];
  for (const [pergunta, opcao, motivo] of param) {
    const { fim, pedidos, dadas } = conversar(ATACADO, com({ [pergunta]: opcao }));
    assert.equal(fim.tipo, "fim", motivo);
    if (fim.tipo !== "fim") continue;
    assert.equal(fim.no.result, "desqualificado", motivo);
    assert.equal(fim.no.name, motivo);
    assert.equal(fim.no.tag, undefined, motivo);
    assert.equal(pedidos[pedidos.length - 1], pergunta, "a conversa para na própria resposta");
    assert.equal(pedidos.includes("zap"), false, `${motivo}: pediu o WhatsApp`);
    assert.equal(pedidos.includes("email"), false, `${motivo}: pediu o e-mail`);
    assert.equal(fim.trilha.includes("zap") || fim.trilha.includes("email"), false, motivo);
    assert.deepEqual(Object.keys(dadas.campos), ["nome"], "o único campo digitado foi o nome");
    assert.ok(fim.no.text.length > 20 && !fim.no.text.includes("{nome}"), motivo);
  }
});

test("atacado: quente quando pede essa semana e tem verba a partir de R$ 1.000 ou loja física", () => {
  const quentes: Record<string, string>[] = [
    {},
    { verba: "mais2000" },
    { uso: "casa", verba: "de1000" },
    { uso: "internet", verba: "mais2000" },
    { uso: "loja", verba: "de500" },
  ];
  for (const escolhas of quentes) {
    const { fim } = conversar(ATACADO, com(escolhas));
    assert.equal(fim.tipo, "fim", JSON.stringify(escolhas));
    if (fim.tipo !== "fim") continue;
    assert.deepEqual([fim.no.result, fim.no.tag, fim.no.code], ["qualificado", "quente", "AT-Q"], JSON.stringify(escolhas));
  }
});

test("atacado: morna em todo o resto que passa", () => {
  const mornas: Record<string, string>[] = [
    { quando: "mes" },
    { quando: "mes", verba: "mais2000" },
    { uso: "casa", verba: "de500" },
    { uso: "comecar", verba: "de500", quando: "semana" },
  ];
  for (const escolhas of mornas) {
    const { fim } = conversar(ATACADO, com(escolhas));
    assert.equal(fim.tipo, "fim", JSON.stringify(escolhas));
    if (fim.tipo !== "fim") continue;
    assert.deepEqual([fim.no.result, fim.no.tag, fim.no.code], ["qualificado", "morna", "AT-M"], JSON.stringify(escolhas));
  }
});

test("atacado: as 720 combinações de resposta batem com a regra escrita por extenso", () => {
  const opcoes = (id: string): string[] => {
    const no = ATACADO.nodes.find((n) => n.id === id);
    return no && no.type === "pergunta" ? no.options.map((o) => o.id) : [];
  };
  /** A regra do roteiro, sem grafo: quem para (na ordem das perguntas) e, de quem passa, quem é quente. */
  const esperado = (e: Record<string, string>): string => {
    if (e.uso === "familia") return "Só pra família";
    if (e.verba === "ate500") return "Verba abaixo do mínimo";
    if (e.quando === "pesquisa") return "Só pesquisando";
    const verba = e.verba === "de1000" || e.verba === "mais2000";
    return e.quando === "semana" && (verba || e.uso === "loja") ? "quente" : "morna";
  };
  let conferidas = 0;
  for (const uso of opcoes("uso")) {
    for (const idade of opcoes("idade")) {
      for (const verba of opcoes("verba")) {
        for (const decide of opcoes("decide")) {
          for (const quando of opcoes("quando")) {
            const escolhas = { uso, idade, verba, decide, quando };
            // Metade das combinações com o e-mail preenchido, metade com o e-mail pulado: o resultado não muda.
            const email: string | true = conferidas % 2 === 0 ? true : "";
            const a = andar(ATACADO, { escolhas, campos: { nome: true, zap: true, email } });
            assert.equal(a.tipo, "fim");
            if (a.tipo !== "fim") continue;
            const obtido = a.no.result === "qualificado" ? a.no.tag : a.no.name;
            assert.equal(obtido, esperado(escolhas), JSON.stringify(escolhas));
            assert.equal(a.trilha.includes("zap"), a.no.result === "qualificado", "só quem passa chega no WhatsApp");
            assert.equal(a.trilha.includes("email"), a.no.result === "qualificado", "só quem passa chega no e-mail");
            conferidas += 1;
          }
        }
      }
    }
  }
  assert.equal(conferidas, 5 * 4 * 4 * 3 * 3);
});

test("atacado: com o e-mail ou pulando o e-mail o lead é o mesmo; só a linha do resumo muda", () => {
  const preencheu = conversar(ATACADO, QUENTE);
  const pulou = conversar(ATACADO, { ...QUENTE, campos: { ...QUENTE.campos, email: "" } });
  assert.deepEqual(pulou.pedidos, preencheu.pedidos);
  assert.equal(pulou.pedidos[pulou.pedidos.length - 1], "email");
  if (preencheu.fim.tipo !== "fim" || pulou.fim.tipo !== "fim") throw new Error("não chegou no fim");
  assert.equal(preencheu.fim.no.id, "fim_quente");
  assert.equal(pulou.fim.no.id, "fim_quente");
  assert.deepEqual(pulou.fim.trilha, preencheu.fim.trilha);

  const comEmail = montarResumo(ATACADO, preencheu.fim.trilha, preencheu.dadas, preencheu.fim.no, null);
  const semEmail = montarResumo(ATACADO, pulou.fim.trilha, pulou.dadas, pulou.fim.no, null);
  assert.ok(comEmail.texto.endsWith("Quando: Essa semana\nE-mail: marina@loja-exemplo.com.br\nCódigo AT-Q"));
  assert.ok(semEmail.texto.endsWith("Quando: Essa semana\nCódigo AT-Q"));
  assert.equal(semEmail.linhas.some((l) => l.rotulo === "E-mail"), false);

  // Sem resposta no e-mail a conversa espera nele; e não dá para pular o WhatsApp.
  const esperando = andar(ATACADO, { escolhas: QUENTE.escolhas, campos: { nome: "Marina", zap: "+5511900000000" } });
  assert.equal(esperando.tipo === "aguardando" && esperando.no.id, "email");
  const semZap = andar(ATACADO, { escolhas: QUENTE.escolhas, campos: { ...QUENTE.campos, zap: "" } });
  assert.equal(semZap.tipo === "aguardando" && semZap.no.id, "zap");
});

test("atacado: o resumo no formato do índice, com nome, contexto e código", () => {
  const { fim, dadas } = conversar(ATACADO, { ...QUENTE, campos: { ...QUENTE.campos, nome: "Marina" } });
  assert.equal(fim.tipo, "fim");
  if (fim.tipo !== "fim") return;

  const resumo = montarResumo(ATACADO, fim.trilha, dadas, fim.no, "Kit Verão");
  assert.equal(
    resumo.texto,
    [
      "Oi! Meu nome é Marina. Vim pela página da loja.",
      "Pra quê: Tenho loja física",
      "Idade que mais sai: 1 a 8 anos",
      "Primeiro pedido: De R$ 1.000 a R$ 2.000",
      "Quem decide: Eu mesma",
      "Quando: Essa semana",
      "E-mail: marina@loja-exemplo.com.br",
      "Interesse: Kit Verão",
      "Código AT-Q",
    ].join("\n"),
  );
  assert.deepEqual(resumo.linhas.map((l) => l.rotulo), ["Nome", "Pra quê", "Idade que mais sai", "Primeiro pedido", "Quem decide", "Quando", "E-mail", "Interesse", "Código"]);

  // Sem contexto, a linha do interesse não existe.
  const semContexto = montarResumo(ATACADO, fim.trilha, dadas, fim.no, null);
  assert.equal(semContexto.texto.includes("Interesse"), false);
  assert.ok(semContexto.texto.endsWith("Quando: Essa semana\nE-mail: marina@loja-exemplo.com.br\nCódigo AT-Q"));

  // O chat chama pelo primeiro nome no fim.
  assert.ok(comNome(fim.no.text, "marina souza").startsWith("Pronto, Marina! Você está no perfil que a vendedora atende."));
});

test("atacado: quem sai morna leva o código AT-M no texto", () => {
  const { fim, dadas } = conversar(ATACADO, com({ quando: "mes" }));
  assert.equal(fim.tipo, "fim");
  if (fim.tipo !== "fim") return;
  const resumo = montarResumo(ATACADO, fim.trilha, dadas, fim.no, null);
  assert.ok(resumo.texto.startsWith("Oi! Meu nome é marina souza. Vim pela página da loja.\n"));
  assert.ok(resumo.texto.endsWith("Quando: Ainda este mês\nE-mail: marina@loja-exemplo.com.br\nCódigo AT-M"));
});

test("resumo sem nome: o modelo em branco não pergunta o nome", () => {
  const { fim, dadas, pedidos } = conversar(modelo("em-branco"), { escolhas: {}, campos: { zap: "+5511900000000" } });
  assert.deepEqual(pedidos, ["zap"]);
  assert.equal(fim.tipo, "fim");
  if (fim.tipo !== "fim") return;
  assert.equal(fim.no.result, "qualificado");
  assert.deepEqual(montarResumo(modelo("em-branco"), fim.trilha, dadas, fim.no, null), { linhas: [], texto: "Oi! Vim pela página da loja." });
  assert.equal(comNome(fim.no.text, null), "Pronto! Já anotei o seu contato.");
});

test("simples: nome, WhatsApp e e-mail que dá para pular, todo mundo qualificado, sem etiqueta", () => {
  const { fim, dadas, pedidos } = conversar(modelo("simples"), { escolhas: {}, campos: { nome: "Ana", zap: "+5511900000000", email: "" } });
  assert.deepEqual(pedidos, ["nome", "zap", "email"]);
  assert.equal(fim.tipo, "fim");
  if (fim.tipo !== "fim") return;
  assert.deepEqual([fim.no.result, fim.no.tag, fim.no.code], ["qualificado", undefined, undefined]);
  assert.deepEqual(montarResumo(modelo("simples"), fim.trilha, dadas, fim.no, "Kit Verão"), {
    linhas: [
      { rotulo: "Nome", valor: "Ana" },
      { rotulo: "Interesse", valor: "Kit Verão" },
    ],
    texto: "Oi! Meu nome é Ana. Vim pela página da loja.\nInteresse: Kit Verão",
  });
  assert.equal(comNome(fim.no.text, "Ana"), "Pronto, Ana! Já anotei o seu contato.");
  assert.equal(comNome(fim.no.text, null), "Pronto! Já anotei o seu contato.");

  // Quem informa o e-mail chega no mesmo fim, e o e-mail vai no resumo.
  const comEmail = conversar(modelo("simples"), { escolhas: {}, campos: { nome: "Ana", zap: "+5511900000000", email: "ana@loja-exemplo.com.br" } });
  if (comEmail.fim.tipo !== "fim") throw new Error("não chegou no fim");
  assert.equal(comEmail.fim.no.id, fim.no.id);
  assert.equal(
    montarResumo(modelo("simples"), comEmail.fim.trilha, comEmail.dadas, comEmail.fim.no, null).texto,
    "Oi! Meu nome é Ana. Vim pela página da loja.\nE-mail: ana@loja-exemplo.com.br",
  );
});
