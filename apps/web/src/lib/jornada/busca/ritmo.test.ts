import assert from "node:assert/strict";
import { test } from "node:test";

import { somarDias } from "@/lib/resultados/periodo-anuncios";

import { diasDaBusca } from "./ritmo";

const PROP = "sc-domain:loja-exemplo.com.br";
const HOJE = "2026-12-24";
const ALVO = somarDias(HOJE, -480);
const dias = (s: unknown, hoje = HOJE, prop = PROP) => diasDaBusca(s, prop, hoje).map((d) => d.dia);

test("primeira vez: de ontem para trás até 480 dias; estado torto ou de outra propriedade recomeça", () => {
  const r = diasDaBusca({}, PROP, HOJE);
  assert.equal(r.length, 480);
  assert.deepEqual(r[0], { dia: "2026-12-23", depois: { propriedade: PROP, ultimo: "2026-12-19", historico: "2026-12-23", alvo: ALVO } });
  assert.deepEqual(r.at(-1), { dia: ALVO, depois: { propriedade: PROP, ultimo: "2026-12-19", historico: ALVO, alvo: ALVO } });
  const feito = { propriedade: PROP, ultimo: "2026-12-23", historico: ALVO, alvo: ALVO };
  assert.equal(dias(feito).length, 5);
  for (const torto of [null, "x", { ...feito, ultimo: "2026-02-30" }, { ...feito, alvo: undefined }]) assert.equal(dias(torto).length, 480);
  assert.equal(dias(feito, HOJE, "https://loja-exemplo.com.br/").length, 480);
});

test("depois: os 5 últimos dias de novo, o que faltou desde a parada e o histórico que sobrou", () => {
  const s = { propriedade: PROP, ultimo: "2026-12-10", historico: "2026-09-01", alvo: "2026-08-29" };
  assert.deepEqual(dias(s), [
    ...Array.from({ length: 13 }, (_, i) => somarDias("2026-12-11", i)),
    "2026-08-31", "2026-08-30", "2026-08-29",
  ]);
  assert.deepEqual(dias({ ...s, ultimo: "2026-12-23", historico: "2026-08-29" }), ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"]);
  // A parada nunca passa do alvo.
  assert.equal(dias({ ...s, ultimo: "2026-01-01", historico: "2026-12-20", alvo: "2026-12-20" })[0], "2026-12-20");
});

test("dia lido antes de o Google fechar volta, mesmo depois de dias parada", () => {
  // A rodada de 10/12 leu até 09/12; 06 a 09 ainda podiam estar abertos no Google.
  const depois = diasDaBusca({}, PROP, "2026-12-10").at(-1)!.depois;
  assert.equal(dias(depois, "2026-12-20")[0], "2026-12-06");
  // Na recuperação, o marco anda a cada dia já fechado, e nunca passa de 5 dias atrás.
  const volta = diasDaBusca(depois, PROP, "2026-12-20").filter((d) => d.dia >= "2026-12-06");
  assert.deepEqual([volta[0].depois.ultimo, volta.at(-1)!.depois.ultimo], ["2026-12-06", "2026-12-15"]);
});

test("parar depois de qualquer dia e recomeçar do `depois` não pula dia", () => {
  const inicio = { propriedade: PROP, ultimo: "2026-12-01", historico: "2026-11-25", alvo: "2026-11-20" };
  const todos = dias(inicio);
  for (const [i, d] of diasDaBusca(inicio, PROP, HOJE).entries()) {
    const lidos = new Set([...todos.slice(0, i + 1), ...dias(d.depois)]);
    assert.ok(todos.every((x) => lidos.has(x)), `parou em ${d.dia}`);
  }
});
