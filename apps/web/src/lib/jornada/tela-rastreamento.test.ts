import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import type { LinhaDaFonte } from "./fontes";
import {
  acoesPrioritarias, chaveDoFunilNovo, consultaDosUltimos30Dias, O_QUE_CONTA, origemConhecida, TEXTO_DO_COOKIE, textoDasRespostas,
} from "./tela-rastreamento";

const fonte = (id: LinhaDaFonte["id"], situacao: LinhaDaFonte["situacao"], texto: string | null = `Arrume ${id}.`): LinhaDaFonte => ({
  id, nome: id, situacao, sinalEm: null, sinal: "", detalhe: null, acao: texto ? { texto, href: null } : null,
});

test("o que fazer primeiro: parada antes de não ligada, no máximo três, sem linha sem ação", () => {
  const acoes = acoesPrioritarias([
    fonte("site", "ok"), fonte("bio", "nao_ligada"), fonte("chat", "parada"), fonte("links", "erro"),
    fonte("yampi", "nao_ligada"), fonte("bling", "parada", null), fonte("grupos", "parada"),
  ]);
  assert.deepEqual(acoes.map((a) => a.id), ["chat", "grupos", "bio"]);
});

const relatorio = (certeza: [number, number, number, number], sem: number) => ({
  certeza: { confirmada: certeza[0], telefone: certeza[1], declarada: certeza[2], nenhuma: certeza[3] },
  tipos: [{ tipo: "pago" as const, valor: 0, pedidos: 1 }, ...(sem ? [{ tipo: "sem" as const, valor: sem, pedidos: 1 }] : [])],
});

test("origem conhecida: quem é sem origem é o tipo `sem`; o resto sem ligação é linha própria", () => {
  assert.deepEqual(origemConhecida(relatorio([580, 200, 30, 190], 100)), {
    conhecida: 90, confirmadas: 58, ligadas: 23, semLigacao: 9, sem: 10, valorSem: 100, valorSemLigacao: 90,
  });
  assert.equal(origemConhecida(relatorio([0, 0, 0, 0], 0)), null);
  const terco = origemConhecida(relatorio([1, 1, 0, 1], 1))!;
  assert.equal(terco.confirmadas + terco.ligadas + terco.semLigacao + terco.sem, 100);
  assert.equal(terco.semLigacao, 0);
});

test("os últimos 30 dias contam hoje, em Brasília", () => {
  assert.equal(consultaDosUltimos30Dias(new Date("2026-12-24T02:00:00Z")), "de=2026-11-24&ate=2026-12-23");
});

test("a chave do funil sai do nome, sem acento e sem repetir", () => {
  assert.equal(chaveDoFunilNovo("Dia das Mães!", []), "f_dia-das-maes");
  assert.equal(chaveDoFunilNovo("Dia das Mães", ["f_dia-das-maes"]), "f_dia-das-maes-2");
  assert.equal(chaveDoFunilNovo("💥", []), "f_funil");
  assert.match(chaveDoFunilNovo("x".repeat(80), []), /^f_[a-z0-9_-]{1,40}$/);
});

test("há uma frase para cada fonte, e o texto do cookie diz o que fazer", () => {
  assert.equal(Object.keys(O_QUE_CONTA).length, 10);
  assert.match(TEXTO_DO_COOKIE, /_gj/);
  assert.match(TEXTO_DO_COOKIE, /5 primeiros/);
  assert.match(TEXTO_DO_COOKIE, /parênteses/);
  assert.match(TEXTO_DO_COOKIE, /HttpOnly/);
});

test("respostas do aviso: fecha em 100 e diz quando não há nenhuma", () => {
  assert.equal(textoDasRespostas({ pode: 0, soMedir: 0, semResposta: 0 }), "Ainda sem respostas");
  assert.equal(
    textoDasRespostas({ pode: 1, soMedir: 1, semResposta: 1 }),
    "Últimos 30 dias: 34% escolheram Pode · 33% só medir · 33% sem resposta",
  );
  assert.equal(
    textoDasRespostas({ pode: 101, soMedir: 99, semResposta: 0 }),
    "Últimos 30 dias: 51% escolheram Pode · 49% só medir · 0% sem resposta",
  );
});

test("o texto do efeito do aviso diz o que ainda avisa a Meta e o Google", () => {
  const tela = readFileSync(path.join(process.cwd(), "src/components/painel/resultados/rastreamento/aviso.tsx"), "utf8");
  assert.ok(
    tela.includes(
      '"Com o aviso ligado, quem não responder deixa de virar evento de anúncio nas páginas e nos links da Girumo (Pixel, Google e envio para a Meta). O chat do site e as vendas do Bling ainda avisam a Meta e o Google como hoje. Quem chega direto pelo link do anúncio (/r/) não vê o aviso, então esse clique só conta se a pessoa já tiver respondido Pode."',
    ),
  );
});
