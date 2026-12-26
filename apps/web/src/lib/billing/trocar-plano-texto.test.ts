import assert from "node:assert/strict";
import { test } from "node:test";

import { PLAN_CATALOG } from "./plan-catalog";
import type { Previa } from "./trocar-plano";
import { ehRecusaDaTroca, frasesDoValor, oQueCabe, oQueContinua, PREVIA_VENCIDA, tituloDaTroca } from "./trocar-plano-texto";

const [P, M] = PLAN_CATALOG;
const previa = (over: Partial<Previa> = {}): Previa => ({
  fase: "ativa", quando: "2027-01-05T15:00:00.000Z", mensalCents: 29_700, diferencaCents: 4_800, totalCents: 34_500, cortesiaAte: null, ...over,
});
const dizer = (p: Previa, de = P, para = M) => frasesDoValor(p, de, para).join(" ").replace(/\u00a0/g, " ");

test("subir: a próxima conta é a mensalidade mais os dias que faltam", () => {
  assert.equal(dizer(previa()), "Hoje não cobra nada. Em 05/01 vêm R$ 297, mais R$ 48 dos dias que faltam. Depois, R$ 297 por mês.");
});

test("descer: a próxima conta desconta os dias que sobram do M", () => {
  assert.equal(
    dizer(previa({ mensalCents: 19_700, diferencaCents: -4_812, totalCents: 14_888 }), M, P),
    "Hoje não cobra nada. Em 05/01 vêm R$ 197, menos R$ 48,12 dos dias que sobram do plano M. Depois, R$ 197 por mês.",
  );
});

test("teste: nada hoje, o fim não muda, e a primeira cobrança é a do plano novo", () => {
  assert.equal(
    dizer(previa({ fase: "teste", diferencaCents: 0, totalCents: 29_700 })),
    "Hoje não cobra nada. O fim do teste não muda. Em 05/01 vêm R$ 297. Depois, R$ 297 por mês.",
  );
});

test("cortesia: os meses grátis continuam, com ou sem a data da volta", () => {
  const gratis = previa({ fase: "cortesia", diferencaCents: 0, totalCents: 0 });
  assert.equal(dizer({ ...gratis, cortesiaAte: "2027-04-05T15:00:00.000Z" }), "Hoje não cobra nada. Seus meses grátis continuam. Em 05/04 a cobrança volta: R$ 297 por mês.");
  assert.match(dizer(gratis), /Quando eles acabarem, a cobrança volta: R\$ 297 por mês\.$/);
  // O último mês grátis: a próxima conta já cobra.
  assert.match(dizer({ ...gratis, totalCents: 29_700 }), /Em 05\/01 vêm R\$ 297\. Depois/);
});

test("com desconto ou crédito que ela já tinha, a tela diz quanto a conta fica de verdade", () => {
  const frase = dizer(previa({ totalCents: 24_500 }));
  assert.match(frase, /essa cobrança fica em R\$ 245\./);
  assert.doesNotMatch(frase, /Depois/);
});

test("o que cabe e o que continua saem do catálogo", () => {
  assert.equal(oQueCabe(P), "No plano P cabem 3 pessoas na equipe e 5 GB de fotos e vídeos.");
  assert.ok(oQueContinua(P).some((l) => l.includes("passar de 3 pessoas")));
  assert.equal(tituloDaTroca(M), "Mudar para o M · Grupos e anúncio");
});

test("a tela reconhece a recusa e não confunde com erro solto", () => {
  assert.equal(ehRecusaDaTroca(PREVIA_VENCIDA), true);
  for (const outro of [null, "x", { error: "caiu" }]) assert.equal(ehRecusaDaTroca(outro), false);
});
