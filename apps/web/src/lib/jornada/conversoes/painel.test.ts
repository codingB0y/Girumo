import assert from "node:assert/strict";
import { test } from "node:test";

import { AVISOS_DO_ENVIO, fraseDoProblema, resumirLinhas, type LinhaDaTela } from "./painel";

/** A tabela "O que a tela (C5) diz de cada linha" (system/jornada/C2a.md). Dados inventados. */

const linha = (muda: Partial<LinhaDaTela>): LinhaDaTela => ({
  event: "venda", platform: "google", status: "enviado", reason: null, value: 100, last_error: null, occurred_at: "2026-12-24T10:00:00Z", ...muda,
});
const de = (muda: Partial<LinhaDaTela>) => {
  const r = resumirLinhas([linha(muda)]);
  return { contagens: r.avisos.find((a) => a.evento === (muda.event ?? "venda"))![muda.platform ?? "google"], fora: r.naoForam[0], ultima: r.ultimas[0] };
};

test("os quatro eventos sempre vêm, mesmo sem linha nenhuma", () => {
  const r = resumirLinhas([]);
  assert.deepEqual(r.avisos.map((a) => a.evento), ["contato", "contato_bom", "pedido", "venda"]);
  assert.deepEqual(r.avisos[0].meta, { aceitas: 0, aguardando: 0, fora: 0 });
  assert.deepEqual([r.naoForam, r.ultimas], [[], []]);
});

test("enviado é aceita e pendente é aguardando, sem entrar no que não foi", () => {
  assert.deepEqual([de({}).contagens, de({}).fora, de({}).ultima.frase], [{ aceitas: 1, aguardando: 0, fora: 0 }, undefined, "O Google aceitou."]);
  assert.deepEqual([de({ platform: "meta" }).ultima.frase, de({ status: "pendente", last_error: "meta 190" }).contagens.aguardando], ["A Meta recebeu.", 1]);
  assert.equal(de({ status: "pendente" }).fora, undefined);
});

test("pedido cancelado nunca é erro", () => {
  const casos: [Partial<LinhaDaTela>, string, RegExp, { aceitas: number; fora: number }][] = [
    [{ reason: "cancelada", value: 0 }, "valor_retirado", /o valor saiu.*contagem continua/, { aceitas: 1, fora: 0 }],
    [{ reason: "cancelada", value: "0.00" as unknown as number }, "valor_retirado", /o valor saiu/, { aceitas: 1, fora: 0 }],
    [{ reason: "cancelada", value: 50, platform: "meta" }, "sem_desfazer", /A Meta não deixa desfazer/, { aceitas: 1, fora: 0 }],
    [{ reason: "cancelada", value: 50 }, "sem_desfazer", /não permite mandar mais nada/, { aceitas: 1, fora: 0 }],
    [{ status: "falhou", reason: "cancelada", last_error: "google EVENT_TOO_OLD" }, "correcao_recusada", /O Google recusou a correção: o valor continua lá/, { aceitas: 1, fora: 0 }],
    [{ status: "pulado", reason: "cancelada" }, "cancelada", /antes de sair: nada foi mandado/, { aceitas: 0, fora: 1 }],
  ];
  for (const [muda, motivo, frase, contagens] of casos) {
    const r = de(muda);
    assert.deepEqual([r.fora.motivo, r.fora.erro, r.fora.quantas], [motivo, false, 1], motivo);
    assert.match(r.fora.frase, frase);
    assert.equal(r.ultima.frase, r.fora.frase);
    assert.deepEqual({ aceitas: r.contagens.aceitas, fora: r.contagens.fora }, contagens, motivo);
  }
});

test("cada motivo de pulado tem frase, e o que fazer quando há", () => {
  const casos: [string, boolean, boolean][] = [
    ["sem_permissao", true, false], ["sem_dado", true, false], ["sem_conta", true, true], ["ja_avisado_pela_yampi", false, false],
    ["velho", false, false], ["descadastro", false, false], ["desligado", true, false],
  ];
  for (const [reason, temFazer, erro] of casos) {
    const r = de({ status: "pulado", reason });
    assert.deepEqual([r.fora.motivo, r.fora.fazer !== null, r.fora.erro, r.contagens.fora], [reason, temFazer, erro, 1], reason);
    assert.ok(r.fora.frase.length > 10);
  }
});

test("falhou: a plataforma, o código e nada além do código", () => {
  const meta = de({ platform: "meta", status: "falhou", last_error: "meta 100/2804050" });
  assert.deepEqual([meta.fora.motivo, meta.fora.erro, meta.fora.frase], ["recusada", true, "A Meta recusou (meta 100/2804050)."]);
  assert.ok(meta.fora.fazer);
  assert.equal(de({ status: "falhou", last_error: "google sem resposta" }).fora.frase, "O Google não respondeu, e paramos de tentar.");
  assert.equal(de({ status: "falhou", last_error: "fulano@exemplo.com recusado" }).fora.frase, "O Google recusou.");
});

test("o que não foi junta por plataforma, motivo e código, com os erros primeiro", () => {
  const r = resumirLinhas([
    linha({ status: "pulado", reason: "velho" }), linha({ status: "pulado", reason: "velho" }),
    linha({ status: "falhou", last_error: "google A_B" }), linha({ status: "falhou", last_error: "google C_D" }),
    linha({ status: "pulado", reason: "velho", platform: "meta" }),
  ]);
  assert.deepEqual(r.naoForam.map((n) => [n.plataforma, n.motivo, n.quantas]), [["google", "recusada", 1], ["google", "recusada", 1], ["google", "velho", 2], ["meta", "velho", 1]]);
});

test("as últimas são as 20 primeiras, com valor em número", () => {
  const r = resumirLinhas(Array.from({ length: 25 }, (_, i) => linha({ value: (i === 0 ? "12.50" : null) as unknown as number })));
  assert.equal(r.ultimas.length, 20);
  assert.deepEqual(r.ultimas[0], { quando: "2026-12-24T10:00:00Z", evento: "venda", plataforma: "google", valor: 12.5, frase: "O Google aceitou." });
  assert.equal(r.ultimas[1].valor, null);
});

test("problema: só as nossas frases passam", () => {
  assert.equal(fraseDoProblema(null), null);
  assert.equal(fraseDoProblema(`${AVISOS_DO_ENVIO.meta} ${AVISOS_DO_ENVIO.google}`), `${AVISOS_DO_ENVIO.meta} ${AVISOS_DO_ENVIO.google}`);
  assert.equal(fraseDoProblema("conversion_outbox: 57014"), "O último envio falhou. A Girumo tenta de novo sozinha.");
});
