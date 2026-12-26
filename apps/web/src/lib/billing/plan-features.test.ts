import assert from "node:assert/strict";
import { test } from "node:test";

import { PLAN_CATALOG, type PlanFeature } from "./plan-catalog";
import { planFeaturesChange, SWITCHES, type Switch } from "./plan-features";

const [P, M, G] = PLAN_CATALOG;
const OFF = { journey: false, chat: false, instagram: false };
const M_LIST: PlanFeature[] = ["journey", "ads", "full_site", "chat", "yampi"];
const G_LIST: PlanFeature[] = [...M_LIST, "instagram", "bling", "audiences"];
const LIST_ONLY: PlanFeature[] = ["ads", "full_site", "yampi", "bling", "audiences"];

type State = "à mão" | "pelo plano" | "desligado";
type Expected = "liga e lista" | "segue ligado e lista" | "segue ligado, fora da lista" | "desliga" | "segue desligado";

/** Um recurso com chave, num plano que só tem (ou não tem) ele. */
function one(feature: Switch, state: State, has: "tem" | "não tem" | "cancelou", instagramAddonLive = false): Expected {
  const on = state !== "desligado";
  const { features, turnOn, turnOff } = planFeaturesChange({
    plan: has === "cancelou" ? null : { features: has === "tem" ? [feature] : [] },
    switches: { ...OFF, [feature]: on },
    // "ads" garante a lista preenchida quando o recurso está fora dela.
    current: state === "pelo plano" ? ["ads", feature] : ["ads"],
    instagramAddonLive,
  });
  const listed = features?.includes(feature) ?? false;
  if (turnOn.includes(feature)) return (assert.ok(listed && !on), "liga e lista");
  if (turnOff.includes(feature)) return (assert.ok(!listed && on), "desliga");
  if (!on) return (assert.ok(!listed), "segue desligado");
  return listed ? "segue ligado e lista" : "segue ligado, fora da lista";
}

test("Jornada e chat: a tabela inteira", () => {
  for (const f of ["journey", "chat"] as const) {
    assert.equal(one(f, "à mão", "tem"), "segue ligado, fora da lista");
    assert.equal(one(f, "à mão", "não tem"), "segue ligado, fora da lista");
    assert.equal(one(f, "à mão", "cancelou"), "segue ligado, fora da lista");
    assert.equal(one(f, "pelo plano", "tem"), "segue ligado e lista");
    assert.equal(one(f, "pelo plano", "não tem"), "desliga");
    assert.equal(one(f, "pelo plano", "cancelou"), "desliga");
    assert.equal(one(f, "desligado", "tem"), "liga e lista");
    assert.equal(one(f, "desligado", "não tem"), "segue desligado");
    assert.equal(one(f, "desligado", "cancelou"), "segue desligado");
  }
});

test("Instagram: no plano entra sempre na lista, e o add-on vivo o segura ligado", () => {
  for (const addon of [false, true]) {
    assert.equal(one("instagram", "à mão", "tem", addon), "segue ligado e lista");
    assert.equal(one("instagram", "à mão", "não tem", addon), "segue ligado, fora da lista");
    assert.equal(one("instagram", "à mão", "cancelou", addon), "segue ligado, fora da lista");
    assert.equal(one("instagram", "pelo plano", "tem", addon), "segue ligado e lista");
    assert.equal(one("instagram", "desligado", "tem", addon), "liga e lista");
    assert.equal(one("instagram", "desligado", "não tem", addon), "segue desligado");
  }
  assert.equal(one("instagram", "pelo plano", "não tem", false), "desliga");
  assert.equal(one("instagram", "pelo plano", "cancelou", false), "desliga");
  assert.equal(one("instagram", "pelo plano", "não tem", true), "segue ligado, fora da lista");
  assert.equal(one("instagram", "pelo plano", "cancelou", true), "segue ligado, fora da lista");
});

test("o add-on de Instagram não segura a Jornada nem o chat", () => {
  for (const f of ["journey", "chat"] as const) assert.equal(one(f, "pelo plano", "não tem", true), "desliga");
});

test("os recursos sem chave só entram e saem da lista", () => {
  for (const f of LIST_ONLY) {
    for (const current of [null, [], [f]]) {
      const base = { switches: OFF, current, instagramAddonLive: false };
      assert.deepEqual(planFeaturesChange({ ...base, plan: { features: [f] } }), { features: [f], turnOn: [], turnOff: [] });
      assert.deepEqual(planFeaturesChange({ ...base, plan: { features: [] } }), { features: [], turnOn: [], turnOff: [] });
    }
  }
});

test("a primeira compra de uma loja nova", () => {
  const base = { switches: OFF, current: null, instagramAddonLive: false };
  assert.deepEqual(planFeaturesChange({ ...base, plan: P }), { features: [], turnOn: [], turnOff: [] });
  assert.deepEqual(planFeaturesChange({ ...base, plan: M }), { features: M_LIST, turnOn: ["journey", "chat"], turnOff: [] });
  assert.deepEqual(planFeaturesChange({ ...base, plan: G }), { features: G_LIST, turnOn: ["journey", "chat", "instagram"], turnOff: [] });
});

test("cancelar: lista nula continua nula, com tudo como estava; lista preenchida esvazia", () => {
  const on = { journey: true, chat: true, instagram: true };
  for (const switches of [OFF, on]) {
    assert.deepEqual(planFeaturesChange({ plan: null, switches, current: null, instagramAddonLive: false }), { features: null, turnOn: [], turnOff: [] });
    assert.deepEqual(planFeaturesChange({ plan: null, switches, current: [], instagramAddonLive: false }), { features: [], turnOn: [], turnOff: [] });
  }
  assert.deepEqual(planFeaturesChange({ plan: null, switches: on, current: G_LIST, instagramAddonLive: false }), {
    features: [], turnOn: [], turnOff: ["journey", "chat", "instagram"],
  });
});

test("loja de antes que compra o M com a Jornada à mão: só o chat liga, e a Jornada atravessa P, M, G e o cancelamento", () => {
  let switches: Record<Switch, boolean> = { ...OFF, journey: true };
  let current: PlanFeature[] | null = null;
  for (const plan of [M, P, M, G, M, null, M, null]) {
    const c = planFeaturesChange({ plan, switches, current, instagramAddonLive: false });
    assert.ok(!c.features?.includes("journey") && !c.turnOff.includes("journey"));
    switches = { ...switches };
    for (const s of c.turnOn) switches[s] = true;
    for (const s of c.turnOff) switches[s] = false;
    current = c.features;
    assert.deepEqual(switches, { journey: true, chat: plan === M || plan === G, instagram: plan === G });
  }
});

test("aplicar duas vezes o mesmo plano não muda nada na segunda", () => {
  for (const plan of [P, M, G, null]) {
    for (const current of [null, [], M_LIST, G_LIST]) {
      for (const bits of [0, 1, 2, 3, 4, 5, 6, 7]) {
        const switches = Object.fromEntries(SWITCHES.map((s, i) => [s, Boolean(bits & (1 << i))])) as Record<Switch, boolean>;
        const first = planFeaturesChange({ plan, switches, current, instagramAddonLive: false });
        for (const s of first.turnOn) switches[s] = true;
        for (const s of first.turnOff) switches[s] = false;
        const second = planFeaturesChange({ plan, switches, current: first.features, instagramAddonLive: false });
        assert.deepEqual(second, { features: first.features, turnOn: [], turnOff: [] });
      }
    }
  }
});

test("nome que o catálogo não conhece sai da lista", () => {
  assert.deepEqual(planFeaturesChange({ plan: P, switches: OFF, current: ["de_outro_tempo"], instagramAddonLive: false }).features, []);
});
