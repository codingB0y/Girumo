// apps/web/src/lib/chat/lista.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import { roteiroSchema } from "@/lib/chat/schema";
import type { ChatFlow } from "@/lib/chat/tipos";
import { pendenciasDoRoteiro } from "@/lib/chat/validar";
import {
  adicionarOpcao,
  editarBloco,
  editarFim,
  editarOpcao,
  fimEmUso,
  idNovo,
  inserirBloco,
  moverBloco,
  mudarDestino,
  novoFim,
  paraLista,
  paraRoteiro,
  podeRemoverOpcao,
  removerBloco,
  removerFim,
  removerOpcao,
  resumoDaLista,
  resumoDoBloco,
  rotuloDoBloco,
  textoDasRegras,
  tirarRegra,
} from "./lista";

/** Roteiros dos modelos do PR 2 (dados inventados, nada da loja-piloto). Sempre cópia: o modelo é compartilhado. */
const modelo = (i: number): ChatFlow => JSON.parse(JSON.stringify(MODELOS[i].roteiro));
const atacado = () => modelo(0);

const ESTRUTURAIS = new Set(["aresta", "saida-solta", "ciclo", "inicio"]);
const estruturais = (f: ChatFlow) => pendenciasDoRoteiro(f).filter((p) => ESTRUTURAIS.has(p.codigo)).map((p) => `${p.codigo}:${p.no}`);

test("os três modelos cabem na lista e voltam iguais ao grafo", () => {
  for (const m of MODELOS) {
    const l = paraLista(m.roteiro);
    assert.ok(l, m.chave);
    assert.deepEqual(paraRoteiro(l), m.roteiro, m.chave);
  }
});

test("atacado: fila, opções que param, regra e finais", () => {
  const l = paraLista(atacado())!;
  assert.deepEqual(l.blocos.map((b) => b.no.id), ["oi", "nome", "uso", "idade", "verba", "decide", "quando", "zap", "email"]);
  assert.deepEqual(l.blocos[2].para, { familia: "fim_familia" });
  assert.deepEqual(l.regras.map((r) => [r.no.id, r.sim]), [["regra", "fim_quente"]]);
  assert.equal(l.senao, "fim_morna");
  assert.deepEqual(l.finais.map((f) => f.id), ["fim_quente", "fim_morna", "fim_familia", "fim_verba", "fim_pesquisa"]);
});

test("fora da lista: caminhos que se separam e voltam, nó solto, aresta a mais, ciclo", () => {
  const separa = atacado();
  // "loja" pula a idade e cai direto na verba: dois caminhos que voltam a se juntar.
  separa.edges = separa.edges.map((a) => (a.from === "uso" && a.out === "loja" ? { ...a, to: "verba" } : a));
  assert.equal(paraLista(separa), null);

  const solto = atacado();
  solto.nodes.push({ id: "m9", type: "mensagem", text: "Ninguém chega aqui." });
  solto.edges.push({ from: "m9", out: "next", to: "fim_morna" });
  assert.equal(paraLista(solto), null);

  const sobra = atacado();
  sobra.edges.push({ from: "fim_quente", out: "next", to: "oi" });
  assert.equal(paraLista(sobra), null);

  const ciclo = atacado();
  ciclo.edges = ciclo.edges.map((a) => (a.from === "decide" ? { ...a, to: "uso" } : a));
  assert.equal(paraLista(ciclo), null);

  const falta = atacado();
  falta.edges = falta.edges.filter((a) => !(a.from === "zap"));
  assert.equal(paraLista(falta), null);
});

test("ids novos: o primeiro livre, sem reusar o que a regra ainda cita", () => {
  assert.equal(idNovo(new Set(["p1", "p2"]), "p"), "p3");
  assert.equal(idNovo(new Set(), "f"), "f1");
  const r = inserirBloco(atacado(), "nome", "pergunta")!;
  assert.equal(r.id, "p1");
  const p = r.roteiro.nodes.find((n) => n.id === "p1");
  assert.ok(p && p.type === "pergunta");
  assert.deepEqual(p.options.map((o) => o.id), ["o1", "o2"]);
  // Pergunta "p1" que a regra cita e que não existe: o bloco novo não pode ganhar "p1".
  const orfa = atacado();
  const se = orfa.nodes.find((n) => n.id === "regra");
  assert.ok(se && se.type === "se");
  se.when.all[0].any[0] = { node: "p1", in: ["o1"] };
  assert.equal(inserirBloco(orfa, null, "pergunta")!.id, "p2");
  // Opção que a regra cita na pergunta "verba" ("o1") não é dada de novo.
  const citada = atacado();
  const se2 = citada.nodes.find((n) => n.id === "regra");
  assert.ok(se2 && se2.type === "se");
  se2.when.all[1].any[0] = { node: "verba", in: ["o1"] };
  const comOpcao = adicionarOpcao(citada, "verba");
  const verba = comOpcao.nodes.find((n) => n.id === "verba");
  assert.ok(verba && verba.type === "pergunta");
  assert.equal(verba.options[verba.options.length - 1].id, "o2");
  for (const id of ["p1", "c1", "f1", "m1", "o1"]) assert.match(id, /^[a-z0-9_]{1,24}$/);
});

test("inserir: no começo vira o start; depois de um bloco fica entre ele e o próximo", () => {
  const comeco = inserirBloco(atacado(), null, "mensagem")!;
  assert.equal(comeco.roteiro.start, "m1");
  assert.deepEqual(comeco.roteiro.edges.find((a) => a.from === "m1"), { from: "m1", out: "next", to: "oi" });
  const meio = inserirBloco(atacado(), "zap", "campo")!;
  assert.deepEqual(paraLista(meio.roteiro)!.blocos.map((b) => b.no.id).slice(-3), ["zap", "c1", "email"]);
  assert.equal(inserirBloco(atacado(), "nao_existe", "campo"), null);
});

test("remover e mover religam as arestas", () => {
  const sem = removerBloco(atacado(), "idade");
  assert.ok(sem.edges.filter((a) => a.from === "uso" && a.out !== "familia").every((a) => a.to === "verba"));
  const ultimo = removerBloco(atacado(), "email");
  assert.deepEqual(ultimo.edges.find((a) => a.from === "zap"), { from: "zap", out: "next", to: "regra" });
  const movido = moverBloco(atacado(), "decide", -1);
  assert.deepEqual(paraLista(movido)!.blocos.map((b) => b.no.id).slice(3, 6), ["idade", "decide", "verba"]);
  const original = atacado();
  assert.equal(moverBloco(original, "oi", -1), original);
  assert.equal(moverBloco(original, "email", 1), original);
});

test("remover pergunta que a regra usa: deixa, e a pendência se-orfao aparece; Tirar a regra resolve", () => {
  const sem = removerBloco(atacado(), "quando");
  assert.ok(pendenciasDoRoteiro(sem).some((p) => p.codigo === "se-orfao" && p.no === "regra"));
  assert.match(textoDasRegras(paraLista(sem)!)!, /uma pergunta que não existe mais/);
  const semRegra = tirarRegra(sem);
  const l = paraLista(semRegra)!;
  assert.equal(l.regras.length, 0);
  assert.equal(l.senao, "fim_quente");
  assert.ok(!pendenciasDoRoteiro(semRegra).some((p) => p.codigo === "se-orfao"));
  // O final que sobrou fica sem uso e dá para apagar.
  assert.equal(fimEmUso(l, "fim_morna"), false);
  assert.ok(!paraLista(removerFim(semRegra, "fim_morna"))!.finais.some((f) => f.id === "fim_morna"));
});

test("campo: tipo, rótulo e Pode pular; virar WhatsApp tira o opcional", () => {
  const f = atacado();
  const pulavel = editarBloco(f, "nome", { opcional: true });
  assert.equal(pulavel.nodes.find((n) => n.id === "nome")!.type === "campo" && (pulavel.nodes.find((n) => n.id === "nome") as { opcional?: boolean }).opcional, true);
  const desmarcado = editarBloco(editarBloco(f, "email", { opcional: false }), "email", { label: "Seu e-mail" });
  const email = desmarcado.nodes.find((n) => n.id === "email")!;
  assert.ok(email.type === "campo" && !("opcional" in email) && email.label === "Seu e-mail");
  const virou = editarBloco(f, "email", { field: "whatsapp" });
  const z = virou.nodes.find((n) => n.id === "email")!;
  assert.ok(z.type === "campo" && z.field === "whatsapp" && !("opcional" in z));
  const ignorado = editarBloco(f, "zap", { opcional: true });
  assert.ok(!("opcional" in ignorado.nodes.find((n) => n.id === "zap")!));
  assert.ok(roteiroSchema.safeParse(virou).success);
  const texto = editarBloco(f, "oi", { text: "Olá!", label: "não vale em mensagem" });
  assert.deepEqual(texto.nodes.find((n) => n.id === "oi"), { id: "oi", type: "mensagem", text: "Olá!" });
});

test("opções: adicionar, editar, remover, segue × para aqui, e a última que segue fica", () => {
  let f = adicionarOpcao(atacado(), "decide");
  let decide = f.nodes.find((n) => n.id === "decide");
  assert.ok(decide && decide.type === "pergunta");
  assert.deepEqual(decide.options[3], { id: "o1", text: "Opção 4" });
  f = editarOpcao(f, "decide", "o1", "Minha sócia");
  f = mudarDestino(f, "decide", "o1", "fim_pesquisa");
  assert.deepEqual(f.edges.find((a) => a.from === "decide" && a.out === "o1"), { from: "decide", out: "o1", to: "fim_pesquisa" });
  f = mudarDestino(f, "decide", "o1", null);
  assert.deepEqual(f.edges.find((a) => a.from === "decide" && a.out === "o1"), { from: "decide", out: "o1", to: "quando" });
  f = removerOpcao(f, "decide", "o1");
  decide = f.nodes.find((n) => n.id === "decide");
  assert.ok(decide && decide.type === "pergunta" && decide.options.length === 3);
  // Para aqui só em final desqualificado.
  assert.equal(mudarDestino(f, "decide", "eu", "fim_quente"), f);
  // A última opção que segue não para nem sai.
  let q = atacado();
  q = mudarDestino(q, "quando", "semana", "fim_pesquisa");
  const b = paraLista(q)!.blocos.find((x) => x.no.id === "quando")!;
  assert.equal(podeRemoverOpcao(b, "mes"), false);
  assert.equal(podeRemoverOpcao(b, "semana"), true);
  assert.equal(mudarDestino(q, "quando", "mes", "fim_pesquisa"), q);
  assert.equal(removerOpcao(q, "quando", "mes"), q);
  // Limite de opções.
  let cheia = atacado();
  for (let i = 0; i < 10; i++) cheia = adicionarOpcao(cheia, "uso");
  const uso = cheia.nodes.find((n) => n.id === "uso");
  assert.ok(uso && uso.type === "pergunta" && uso.options.length === 8);
});

test("finais: novo (desqualificado), editar, remover só sem uso", () => {
  const novo = novoFim(atacado())!;
  assert.equal(novo.id, "f1");
  const fim = novo.roteiro.nodes.find((n) => n.id === "f1");
  assert.deepEqual(fim, { id: "f1", type: "fim", result: "desqualificado", name: "Novo final", text: "Obrigado por conversar com a gente! Quando quiser, é só voltar aqui." });
  let f = editarFim(novo.roteiro, "f1", { name: "Fora da região", exit: { label: "Entrar no grupo VIP", url: "https://loja-exemplo.com.br/grupo" }, tag: "não vale" });
  assert.deepEqual(f.nodes.find((n) => n.id === "f1"), {
    id: "f1",
    type: "fim",
    result: "desqualificado",
    name: "Fora da região",
    text: "Obrigado por conversar com a gente! Quando quiser, é só voltar aqui.",
    exit: { label: "Entrar no grupo VIP", url: "https://loja-exemplo.com.br/grupo" },
  });
  f = editarFim(f, "f1", { exit: null });
  assert.ok(!("exit" in f.nodes.find((n) => n.id === "f1")!));
  f = editarFim(f, "fim_quente", { tag: "", code: "AT-1" });
  const quente = f.nodes.find((n) => n.id === "fim_quente")!;
  assert.ok(quente.type === "fim" && !("tag" in quente) && quente.code === "AT-1");
  assert.equal(removerFim(f, "fim_familia"), f, "em uso: uma opção para nele");
  assert.equal(removerFim(f, "fim_quente"), f, "em uso: a regra leva a ele");
  assert.ok(!removerFim(f, "f1").nodes.some((n) => n.id === "f1"));
});

test("textos: rótulo e resumo do cartão, resumo do roteiro, a regra em português", () => {
  const l = paraLista(atacado())!;
  assert.equal(rotuloDoBloco(l.blocos[1].no), "Campo · nome");
  assert.equal(rotuloDoBloco(l.blocos[7].no), "Campo · WhatsApp");
  assert.equal(resumoDoBloco(l, "oi"), "só texto");
  assert.equal(resumoDoBloco(l, "nome"), "guarda em Nome");
  assert.equal(resumoDoBloco(l, "uso"), "5 opções · 4 seguem · 1 para aqui");
  assert.equal(resumoDoBloco(l, "idade"), "4 opções · todas seguem");
  assert.equal(resumoDoBloco(l, "zap"), "só para quem passou");
  assert.equal(resumoDoBloco(l, "email"), "guarda em E-mail · dá para pular");
  assert.deepEqual(resumoDaLista(l), { perguntas: 5, campos: ["nome", "whatsapp", "email"], param: 3, qualificados: 2, desqualificados: 3 });
  assert.equal(
    textoDasRegras(l),
    "Etiqueta quente quando “Quando” = Essa semana e (“Primeiro pedido” = De R$ 1.000 a R$ 2.000 ou Mais de R$ 2.000 ou “Pra quê” = Tenho loja física). Nos outros casos, morna.",
  );
  assert.equal(textoDasRegras(paraLista(modelo(1))!), null);
});

test("propriedade: nenhuma edição cria aresta, saída solta ou ciclo, e a forma continua válida", () => {
  for (const m of MODELOS) {
    const base = modelo(MODELOS.indexOf(m));
    const ids = base.nodes.map((n) => n.id);
    const edicoes: ChatFlow[] = [];
    for (const tipo of ["mensagem", "campo", "pergunta"] as const) {
      edicoes.push(inserirBloco(base, null, tipo)!.roteiro);
      for (const id of ids) {
        const r = inserirBloco(base, id, tipo);
        if (r) edicoes.push(r.roteiro);
      }
    }
    for (const id of ids) {
      edicoes.push(removerBloco(base, id), moverBloco(base, id, -1), moverBloco(base, id, 1), removerFim(base, id));
      edicoes.push(adicionarOpcao(base, id), editarBloco(base, id, { field: "email", opcional: true }));
      const no = base.nodes.find((n) => n.id === id)!;
      if (no.type === "pergunta") {
        for (const o of no.options) {
          edicoes.push(removerOpcao(base, id, o.id));
          for (const fim of base.nodes.filter((n) => n.type === "fim")) edicoes.push(mudarDestino(base, id, o.id, fim.id));
          edicoes.push(mudarDestino(base, id, o.id, null));
        }
      }
    }
    edicoes.push(novoFim(base)!.roteiro, tirarRegra(base));
    // Encadeado: tudo de uma vez a partir do anterior.
    let cadeia = base;
    for (const id of ids) cadeia = removerBloco(inserirBloco(cadeia, id, "pergunta")?.roteiro ?? cadeia, id);
    edicoes.push(cadeia, tirarRegra(cadeia));
    for (const e of edicoes) {
      assert.ok(paraLista(e), `${m.chave}: saiu da lista`);
      assert.deepEqual(estruturais(e), [], m.chave);
      assert.ok(roteiroSchema.safeParse(e).success, m.chave);
    }
  }
});
