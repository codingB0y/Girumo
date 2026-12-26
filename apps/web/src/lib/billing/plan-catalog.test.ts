import assert from "node:assert/strict";
import { test } from "node:test";

import { CAPABILITY_LIMIT_KEY, resolveLimitCheck } from "./capability-limits";
import { PLAN_CATALOG, planByCode, planBySize, planLabel, planShortLabel } from "./plan-catalog";
import { normalizePlanCode } from "./plan-codes";

const [P, M, G] = PLAN_CATALOG;

test("são três tamanhos, do menor para o maior, com código canônico", () => {
  assert.deepEqual(PLAN_CATALOG.map(({ size }) => size), ["p", "m", "g"]);
  assert.ok(P.priceCents < M.priceCents && M.priceCents < G.priceCents);
  for (const { code } of PLAN_CATALOG) assert.equal(code, normalizePlanCode(code));
});

test("o tamanho de cima leva tudo o que o de baixo leva", () => {
  for (const [menor, maior] of [[P, M], [M, G]] as const) {
    for (const feature of menor.features) assert.ok(maior.features.includes(feature), `${feature} some do ${menor.size} para o ${maior.size}`);
    for (const key of Object.values(CAPABILITY_LIMIT_KEY)) {
      const [a, b] = [menor.limits[key], maior.limits[key]];
      assert.ok(b < 0 || (a >= 0 && a <= b), `${key} encolhe do ${menor.size} para o ${maior.size}`);
    }
  }
});

test("grupo, pessoa e campanha não têm teto em nenhum tamanho", () => {
  for (const { limits } of PLAN_CATALOG) {
    for (const capability of ["contacts:reach", "campaigns:create", "campaigns:send", "funnels:create"] as const) {
      assert.deepEqual(resolveLimitCheck(capability, limits), { kind: "allow" });
    }
  }
});

test("todo limite está escrito: chave esquecida viraria ilimitado calada", () => {
  for (const { code, limits } of PLAN_CATALOG) {
    for (const key of Object.values(CAPABILITY_LIMIT_KEY)) assert.equal(typeof limits[key], "number", `${code} não diz ${key}`);
  }
});

test("a letra da URL acha o tamanho, e lixo não acha nenhum", () => {
  assert.equal(planBySize("m"), M);
  assert.equal(planBySize(" P "), P);
  for (const lixo of ["", "mm", "growth", "ESSENCIAL", null, undefined]) assert.equal(planBySize(lixo), null);
});

test("código fora de venda não vira tamanho", () => {
  assert.equal(planByCode("GROWTH"), M);
  for (const codigo of ["FREE", "", "growth", null, undefined]) assert.equal(planByCode(codigo), null);
});

test("o nome inteiro e o curto", () => {
  assert.equal(planLabel(M), "M · Grupos e anúncio");
  assert.equal(planShortLabel(G), "plano G");
});
