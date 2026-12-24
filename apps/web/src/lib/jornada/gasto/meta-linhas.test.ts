import assert from "node:assert/strict";
import { test } from "node:test";

import { linhaDaCampanha, linhaDaConta, linhaDoAnuncio, LinhaRuim, linhasDaMeta } from "./meta-linhas";

const base = { date_start: "2026-12-20", date_stop: "2026-12-20", campaign_id: "120000000001", campaign_name: "Campanha Exemplo" };
const anuncio = (id: string, extra: Record<string, unknown> = {}) => ({
  ...base, adset_id: "120000000002", adset_name: "Conjunto", ad_id: id, ad_name: "Anúncio", spend: "10.01", impressions: "100", clicks: "5", ...extra,
});

test("valor em texto ou número vira milionésimos inteiros", () => {
  assert.equal(linhaDoAnuncio(anuncio("1")).custoMicros, 10_010_000);
  assert.deepEqual(
    linhaDaCampanha({ ...base, spend: 12.5, impressions: 7, clicks: 1 }),
    { dia: "2026-12-20", campanha: { id: "120000000001", nome: "Campanha Exemplo", situacao: null }, custoMicros: 12_500_000, impressoes: 7, cliques: 1, conversas: 0 },
  );
});

test("sem spend vale zero só quando também não houve impressão", () => {
  assert.equal(linhaDaCampanha({ ...base }).custoMicros, 0);
  assert.equal(linhaDaCampanha({ ...base, impressions: "0" }).custoMicros, 0);
  assert.throws(() => linhaDaCampanha({ ...base, impressions: "3" }), LinhaRuim);
});

test("linha sem dia, sem campanha, sem conjunto ou anúncio, ou com número estragado: lança, nada é pulado", () => {
  for (const ruim of [
    anuncio("1", { date_start: undefined }), anuncio("1", { campaign_id: undefined }), anuncio("1", { adset_id: undefined }),
    anuncio("1", { ad_id: undefined }), anuncio("1", { spend: "1,5" }), anuncio("1", { spend: "-1" }), anuncio("1", { clicks: "1.5" }), null,
  ]) {
    assert.throws(() => linhaDoAnuncio(ruim), LinhaRuim);
  }
});

test("o erro traz só os NOMES dos campos que vieram, nunca o valor", () => {
  assert.throws(
    () => linhaDoAnuncio({ outro_campo: "valor-secreto" }),
    (e: LinhaRuim) => e.campos.join() === "outro_campo" && !e.message.includes("valor-secreto"),
  );
});

test("a diferença entre a linha da campanha e a soma dos anúncios vai na linha da campanha", () => {
  const linhas = linhasDaMeta(
    [linhaDoAnuncio(anuncio("1")), linhaDoAnuncio(anuncio("2", { spend: "0.99", impressions: "1", clicks: "0" }))],
    [linhaDaCampanha({ ...base, spend: "11.05", impressions: "101", clicks: "5" })],
  );
  assert.deepEqual(linhas.map((l) => [l.anuncio?.id ?? null, l.custo]), [["1", 10.01], ["2", 0.99], [null, 0.05]]);
});

test("3 mil anúncios somam exato", () => {
  const n = 3000;
  const linhas = linhasDaMeta(
    Array.from({ length: n }, (_, i) => linhaDoAnuncio(anuncio(String(i), { spend: "0.33" }))),
    [linhaDaCampanha({ ...base, spend: "990.00", impressions: String(n * 100), clicks: String(n * 5) })],
  );
  assert.equal(linhas.length, n);
  assert.equal(Math.round(linhas.reduce((s, l) => s + l.custo, 0) * 100), 99_000);
});

test("linha da conta: dia e gasto, sem campanha", () => {
  assert.deepEqual(linhaDaConta({ date_start: "2026-12-20", spend: "1.5" }), { dia: "2026-12-20", custoMicros: 1_500_000 });
  assert.throws(() => linhaDaConta({ spend: "1" }), LinhaRuim);
});

const CONVERSA = "onsite_conversion.messaging_conversation_started_7d";
const comConversas = (value: unknown) => [{ action_type: CONVERSA, value }];

test("conversas iniciadas: ausente, vazio ou só outros tipos valem zero", () => {
  for (const actions of [undefined, null, [], [{ action_type: "onsite_conversion.messaging_first_reply", value: "9" }, { action_type: "link_click", value: "x" }]]) {
    assert.equal(linhaDoAnuncio(anuncio("1", { actions })).conversas, 0);
    assert.equal(linhaDaCampanha({ ...base, actions }).conversas, 0);
  }
});

test("conversas iniciadas: valor em texto ou número, entre outros tipos", () => {
  for (const [value, esperado] of [["12", 12], [7, 7], ["0", 0], ["999999999", 999_999_999]] as const) {
    const actions = [{ action_type: "link_click", value: "3" }, ...comConversas(value)];
    assert.equal(linhaDoAnuncio(anuncio("1", { actions })).conversas, esperado);
    assert.equal(linhaDaCampanha({ ...base, actions }).conversas, esperado);
  }
});

test("conversas em formato inesperado: ficam desconhecidas, o gasto entra, e o aviso leva só nomes de campos", () => {
  const ruins = [
    "segredo", 5, {}, ["segredo"], [null], [[]], [...comConversas("1"), 3], [{ action_type: CONVERSA }],
    ...[null, "", -1, "-1", 1.5, "1.5", "segredo", "1000000000", 1_000_000_000, Number.NaN].map(comConversas),
  ];
  for (const actions of ruins) {
    const avisos: string[][] = [];
    const linha = linhaDoAnuncio(anuncio("1", { actions }), (campos) => void avisos.push(campos));
    assert.deepEqual([linha.conversas, linha.custoMicros], [null, 10_010_000], JSON.stringify(actions));
    assert.equal(avisos.length, 1);
    assert.ok(avisos[0].includes("actions") && avisos[0].includes("spend"));
    assert.doesNotMatch(avisos[0].join(), /segredo|10\.01/);
    assert.equal(linhaDaCampanha({ ...base, actions }, () => {}).conversas, null);
    assert.equal(linhaDaCampanha({ ...base, actions }).conversas, null);
  }
});

test("soma de conversas acima do que o banco guarda: desconhecida, e o gasto entra", () => {
  const um = { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "999999999" };
  const l = linhaDoAnuncio(anuncio("1", { actions: [um, um, um] }));
  assert.deepEqual([l.conversas, l.custoMicros], [null, 10_010_000]);
});
