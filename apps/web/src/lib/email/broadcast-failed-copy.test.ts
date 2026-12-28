import { test } from "node:test";
import assert from "node:assert/strict";
import { SEM_CONFIRMACAO } from "@/lib/campaigns/dispatch-view";
import { broadcastFailedCopy, broadcastFailedNotice, falhasParaAvisar, falhasPorLoja } from "./broadcast-failed-copy";

test("um envio falho fala no singular", () => {
  const c = broadcastFailedCopy("Igor Toledo", ["Promo de sexta"]);
  assert.equal(c.subject, "Sua mensagem não chegou nos grupos");
  assert.equal(c.headline, "Uma mensagem não saiu");
  assert.equal(c.lista, "Promo de sexta");
});

test("vários envios falhos falam no plural e contam", () => {
  const c = broadcastFailedCopy("Igor", ["A", "B"]);
  assert.equal(c.subject, "2 mensagens não chegaram nos seus grupos");
  assert.equal(c.headline, "2 mensagens não saíram");
  assert.equal(c.lista, "A, B");
});

test("o texto do lojista não usa o termo aposentado", () => {
  // "disparo" é vocabulário interno (entidade broadcast, rota /painel/disparos).
  // O guard-rail de marca cobre templates.ts; este módulo fica fora do alcance
  // dele, então a regra precisa de um teste próprio — senão o termo volta por aqui.
  for (const [falharam, semConfirmacao] of [[["A", "B"], []], [[], ["A"]], [[], ["A", "B"]], [["A"], ["B"]]]) {
    const c = broadcastFailedCopy("Igor", falharam, semConfirmacao);
    const aviso = broadcastFailedNotice(falharam.length, semConfirmacao.length);
    for (const texto of [c.subject, c.headline, aviso.title, aviso.body]) assert.doesNotMatch(texto, /disparos?/i, texto);
  }
});

test("lista no máximo 3 nomes e resume o resto", () => {
  // Sem o corte, um tenant com 40 disparos falhos geraria um parágrafo ilegível.
  const c = broadcastFailedCopy("Igor", ["A", "B", "C", "D", "E"]);
  assert.equal(c.lista, "A, B, C e mais 2");
});

test("exatamente 3 nomes não ganha sufixo", () => {
  // Limite: "e mais 0" seria um bug visível na caixa de entrada.
  const c = broadcastFailedCopy("Igor", ["A", "B", "C"]);
  assert.equal(c.lista, "A, B, C");
});

test("usa só o primeiro nome, e cai pra 'lojista' quando não tem nome", () => {
  assert.equal(broadcastFailedCopy("Igor Toledo Silva", ["X"]).firstName, "Igor");
  assert.equal(broadcastFailedCopy("", ["X"]).firstName, "lojista");
});

test("o aviso do feed segue a mesma regra de plural do e-mail", () => {
  assert.equal(broadcastFailedNotice(1, 0).title, "Uma mensagem não saiu");
  assert.equal(broadcastFailedNotice(4, 0).title, "4 mensagens não saíram");
  assert.equal(broadcastFailedNotice(4, 0).body, "Ninguém nos seus grupos recebeu. Abra a tela pra ver o motivo e reenviar.");
});

test("só mensagem sem confirmação: não diz que não chegou nem manda reenviar", () => {
  const uma = broadcastFailedCopy("Igor", [], ["Promo de sexta"]);
  assert.equal(uma.subject, "Não deu para confirmar sua mensagem nos grupos");
  assert.equal(uma.headline, "Uma mensagem sem confirmação");
  assert.equal(uma.lista, "");
  assert.equal(uma.listaSemConfirmacao, "Promo de sexta");
  const duas = broadcastFailedCopy("Igor", [], ["A", "B"]);
  assert.equal(duas.subject, "Não deu para confirmar 2 mensagens nos seus grupos");
  assert.equal(duas.headline, "2 mensagens sem confirmação");

  assert.deepEqual(broadcastFailedNotice(0, 1), {
    title: "Uma mensagem sem confirmação",
    body: "O WhatsApp não confirmou se chegou. Olhe no grupo antes de enviar de novo.",
  });
  assert.deepEqual(broadcastFailedNotice(0, 2), {
    title: "2 mensagens sem confirmação",
    body: "O WhatsApp não confirmou se chegaram. Olhe no grupo antes de enviar de novo.",
  });
});

test("as duas coisas no mesmo dia: conta cada uma na sua lista", () => {
  const c = broadcastFailedCopy("Igor", ["A"], ["B", "C"]);
  assert.equal(c.subject, "Sua mensagem não chegou nos grupos");
  assert.equal(c.lista, "A");
  assert.equal(c.listaSemConfirmacao, "B, C");
  assert.deepEqual(broadcastFailedNotice(1, 2), {
    title: "Uma mensagem não saiu",
    body: "Ninguém nos seus grupos recebeu. Abra a tela pra ver o motivo e reenviar. Outras 2 ficaram sem confirmação: olhe no grupo antes de enviar de novo.",
  });
  assert.match(broadcastFailedNotice(3, 1).body, /Outra ficou sem confirmação: olhe no grupo/);
});

const post = (tenant_id: string, name: string | null, error: string | null, updated_at = "2026-12-28T13:51:55.12+00:00") => ({ tenant_id, name, error, updated_at });

test("separa, por loja, o que falhou do que o WhatsApp não confirmou", () => {
  const lojas = falhasPorLoja([
    post("a", "Promo", "Nenhuma mensagem foi entregue."),
    post("a", "Oferta", SEM_CONFIRMACAO),
    post("b", null, null),
  ]);
  assert.deepEqual([...lojas].map(([loja, posts]) => [loja, falhasParaAvisar(posts)]), [
    ["a", { falharam: ["Promo"], semConfirmacao: ["Oferta"] }],
    ["b", { falharam: ["mensagem sem nome"], semConfirmacao: [] }],
  ]);
});

test("o que o último aviso já contou fica de fora do próximo", () => {
  const posts = [post("a", "Manhã", null), post("a", "Tarde", null, "2026-12-28T18:10:00+00:00")];
  // O PostgREST responde com "+00:00" e o aviso é gravado com "Z": a comparação é de hora, não de texto.
  assert.deepEqual(falhasParaAvisar(posts, "2026-12-28T14:07:35.300Z").falharam, ["Tarde"]);
  assert.deepEqual(falhasParaAvisar(posts, "2026-12-28T18:10:00.000Z").falharam, []);
});
