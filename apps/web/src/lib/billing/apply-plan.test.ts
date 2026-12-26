import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type { ApplyPlanDeps } from "./apply-plan";
import { PLAN_CATALOG } from "./plan-catalog";

/** PostgREST falso com uma linha só de `tenant_settings`: a query é a de produção, só a rede é trocada. */

const [P, M, G] = PLAN_CATALOG;
const STORE = "loja-exemplo";
const NEW_STORE = { journey_enabled: false, chat_enabled: false, instagram_enabled: false, instagram_disabled_at: null, plan_features: null };

let row: Record<string, unknown> | null = null;
let writes: Record<string, unknown>[] = [];
let failOn: "GET" | "POST" | null = null;
const postgrest = createServer((req, res) => {
  const parts: Buffer[] = [];
  req.on("data", (p: Buffer) => parts.push(p));
  req.on("end", () => {
    res.setHeader("Content-Type", "application/json");
    const url = new URL(req.url ?? "/", "http://postgrest.falso");
    if (url.pathname === "/rest/v1/plans") {
      const code = { "eq.plan_m": "GROWTH", "eq.plan_free": "FREE" }[url.searchParams.get("id") ?? ""];
      return void res.writeHead(failOn === "GET" ? 500 : 200).end(JSON.stringify(failOn === "GET" ? { message: "banco fora" } : code ? [{ code }] : []));
    }
    assert.equal(url.pathname, "/rest/v1/tenant_settings");
    if (req.method === failOn) return void res.writeHead(500).end(JSON.stringify({ code: "XX000", message: "banco fora" }));
    if (req.method === "GET") {
      assert.equal(url.searchParams.get("tenant_id"), `eq.${STORE}`);
      return void res.writeHead(200).end(JSON.stringify(row ? [row] : []));
    }
    assert.equal(url.searchParams.get("on_conflict"), "tenant_id");
    const patch = JSON.parse(Buffer.concat(parts).toString()) as Record<string, unknown>;
    writes.push(patch);
    row = { ...(row ?? NEW_STORE), ...patch };
    res.writeHead(201).end();
  });
});

let applyPlan: typeof import("./apply-plan").applyPlan;
let applyPlanById: typeof import("./apply-plan").applyPlanById;
let planGivesInstagram: typeof import("./tenant-features").planGivesInstagram;
let tenantHasFeature: typeof import("./tenant-features").tenantHasFeature;
before(async () => {
  await new Promise<void>((ready) => postgrest.listen(0, "127.0.0.1", ready));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  ({ applyPlan, applyPlanById } = await import("./apply-plan"));
  ({ tenantHasFeature, planGivesInstagram } = await import("./tenant-features"));
});
after(() => void postgrest.close());
beforeEach(() => {
  row = null;
  writes = [];
  failOn = null;
});

function fakeDeps(over: Partial<ApplyPlanDeps> = {}): { calls: string[]; deps: ApplyPlanDeps } {
  const calls: string[] = [];
  const note = <T>(name: string, value: T) => async (tenantId: string): Promise<T> => {
    assert.equal(tenantId, STORE);
    calls.push(name);
    return value;
  };
  return {
    calls,
    deps: {
      setupOpen: async () => false,
      instagramAddonLive: note("addon?", false),
      forgetJourney: () => void calls.push("esquece"),
      invalidateSite: () => void calls.push("invalida"),
      clearSourceAlerts: note("avisos", undefined),
      disconnectMeta: note("meta", true),
      logMetaLeftBehind: note("log", undefined),
      disconnectWhatsapp: note("whatsapp", true),
      pauseLiveFlows: note("pausa", undefined),
      stopActiveRuns: note("para", undefined),
      later: () => void calls.push("depois"),
      zernioWaitMs: 1_000,
      ...over,
    },
  };
}

const M_LIST = [...M.features];

test("loja nova compra o M: chaves e lista no mesmo upsert, e nada de fora é desligado", async () => {
  const { calls, deps } = fakeDeps();
  const change = await applyPlan(STORE, M, deps);
  assert.deepEqual(change.turnOn, ["journey", "chat"]);
  assert.equal(writes.length, 1);
  const { updated_at, ...patch } = writes[0];
  assert.ok(!Number.isNaN(Date.parse(String(updated_at))));
  assert.deepEqual(patch, { tenant_id: STORE, plan_features: M_LIST, site_enabled: true, journey_enabled: true, chat_enabled: true });
  assert.deepEqual(calls, ["esquece", "invalida"]);
});

test("o upsert só leva a chave que muda: a do admin não é reescrita", async () => {
  row = { ...NEW_STORE, journey_enabled: true };
  await applyPlan(STORE, M, fakeDeps().deps);
  assert.ok(!("journey_enabled" in writes[0]) && !("instagram_enabled" in writes[0]));
  assert.deepEqual(writes[0].plan_features, M_LIST.filter((f) => f !== "journey"));
});

test("cancelar loja de antes: nem grava nem chama ninguém", async () => {
  for (const before of [null, { ...NEW_STORE, journey_enabled: true, chat_enabled: true, instagram_enabled: true }]) {
    row = before;
    const { calls, deps } = fakeDeps();
    assert.deepEqual(await applyPlan(STORE, null, deps), { features: null, turnOn: [], turnOff: [], leftOn: before ? ["journey", "chat", "instagram"] : [] });
    assert.deepEqual([writes, calls], [[], []]);
  }
});

test("loja de antes que desce do G com o Instagram ligado: nada desliga, e diz que ele ficou, uma vez só", async () => {
  row = { ...NEW_STORE, instagram_enabled: true };
  assert.deepEqual((await applyPlan(STORE, M, fakeDeps().deps)).leftOn, ["instagram"]);
  assert.equal(row?.instagram_enabled, true);
  assert.equal((await applyPlan(STORE, M, fakeDeps().deps)).leftOn, undefined);

  row = { ...NEW_STORE, instagram_enabled: true };
  assert.equal((await applyPlan(STORE, M, fakeDeps({ instagramAddonLive: async () => true }).deps)).leftOn, undefined, "o add-on paga");
  row = { ...NEW_STORE, instagram_enabled: true };
  assert.equal((await applyPlan(STORE, G, fakeDeps().deps)).leftOn, undefined, "o G inclui");

  row = { ...NEW_STORE, instagram_enabled: true };
  const noStripe = fakeDeps({ instagramAddonLive: async () => { throw new Error("stripe fora"); } }).deps;
  assert.deepEqual((await applyPlan(STORE, M, noStripe)).leftOn, ["instagram"], "o aviso não segura a compra");
  assert.deepEqual(row?.plan_features, M_LIST);
});

test("montagem do G aberta em loja de antes: o Instagram fica pela lista quando o add-on acaba, e nenhum aviso sai", async () => {
  row = { ...NEW_STORE, instagram_enabled: true };
  const open = () => fakeDeps({ setupOpen: async () => true, instagramAddonLive: async () => assert.fail("com a montagem aberta o Stripe não decide nada") }).deps;
  for (const plan of [P, M, null]) {
    assert.equal((await applyPlan(STORE, plan, open())).leftOn, undefined);
    assert.equal(row?.instagram_enabled, true);
    assert.ok(await planGivesInstagram(STORE), "é o que o fim do add-on pergunta");
  }
});

test("cancelar o M: desliga, solta as conexões, e não mexe em site_enabled", async () => {
  row = { ...NEW_STORE, journey_enabled: true, chat_enabled: true, plan_features: M_LIST };
  const { calls, deps } = fakeDeps();
  await applyPlan(STORE, null, deps);
  const { updated_at, ...patch } = writes[0];
  assert.ok(updated_at);
  assert.deepEqual(patch, { tenant_id: STORE, plan_features: [], journey_enabled: false, chat_enabled: false });
  assert.deepEqual(calls, ["esquece", "invalida", "pausa", "para", "avisos", "meta", "whatsapp"]);
});

test("do G para o M: o Instagram sai com o carimbo dos 30 dias, e a Jornada fica como está", async () => {
  row = { ...NEW_STORE, journey_enabled: true, chat_enabled: true, instagram_enabled: true, plan_features: [...G.features] };
  const { calls, deps } = fakeDeps();
  await applyPlan(STORE, M, deps);
  assert.equal(writes[0].instagram_enabled, false);
  assert.equal(writes[0].instagram_disabled_at, writes[0].updated_at);
  assert.deepEqual(calls, ["addon?", "esquece", "invalida", "pausa", "para"]);
});

test("o carimbo que já existe não reinicia, e religar limpa", async () => {
  const old = "2026-10-01T00:00:00+00:00";
  row = { ...NEW_STORE, instagram_enabled: true, instagram_disabled_at: old, plan_features: ["instagram"] };
  await applyPlan(STORE, P, fakeDeps().deps);
  assert.equal(writes[0].instagram_disabled_at, old);
  await applyPlan(STORE, G, fakeDeps().deps);
  assert.equal(writes[1].instagram_enabled, true);
  assert.equal(writes[1].instagram_disabled_at, null);
});

test("add-on de Instagram vivo: sai da lista e continua ligado", async () => {
  row = { ...NEW_STORE, instagram_enabled: true, plan_features: ["instagram"] };
  const { calls, deps } = fakeDeps({ instagramAddonLive: async () => true });
  await applyPlan(STORE, P, deps);
  assert.ok(!("instagram_enabled" in writes[0]) && !("instagram_disabled_at" in writes[0]));
  assert.deepEqual(writes[0].plan_features, []);
  assert.ok(!calls.includes("pausa"));
});

test("não deu para ler o banco ou o Stripe, ou gravar: lança, sem efeito nenhum", async () => {
  row = { ...NEW_STORE, instagram_enabled: true, plan_features: ["instagram"] };
  const { calls, deps } = fakeDeps();
  failOn = "GET";
  await assert.rejects(applyPlan(STORE, P, deps), /banco fora/);
  await assert.rejects(tenantHasFeature(STORE, "bling"), /banco fora/);
  failOn = "POST";
  await assert.rejects(applyPlan(STORE, P, deps), /banco fora/);
  failOn = null;
  await assert.rejects(applyPlan(STORE, P, { ...deps, instagramAddonLive: async () => { throw new Error("stripe fora"); } }), /stripe fora/);
  assert.deepEqual([writes, calls], [[], ["addon?"]]);
});

test("morreu depois de gravar: o reenvio termina de pausar e de soltar", async () => {
  row = { ...NEW_STORE, journey_enabled: true, chat_enabled: true, instagram_enabled: true, plan_features: [...G.features] };
  await assert.rejects(applyPlan(STORE, P, fakeDeps({ pauseLiveFlows: async () => { throw new Error("caiu"); } }).deps), /caiu/);
  const stamp = row?.instagram_disabled_at;
  const { calls, deps } = fakeDeps();
  await applyPlan(STORE, P, deps);
  assert.deepEqual(calls, ["esquece", "invalida", "pausa", "para", "avisos", "meta", "whatsapp"]);
  assert.equal(row?.instagram_disabled_at, stamp);
});

test("a Meta não desligou: fica no log, e o plano vale assim mesmo", async () => {
  row = { ...NEW_STORE, journey_enabled: true, plan_features: ["journey"] };
  const { calls, deps } = fakeDeps({ disconnectMeta: async () => false });
  await applyPlan(STORE, null, deps);
  assert.ok(calls.includes("log"));
  assert.equal(row?.journey_enabled, false);
});

test("a Zernio demora: a resposta não espera, e a tarefa fica para depois", async () => {
  row = { ...NEW_STORE, journey_enabled: true, plan_features: ["journey"] };
  let finish: (v: boolean) => void = () => {};
  const { calls, deps } = fakeDeps({ zernioWaitMs: 5, disconnectMeta: () => new Promise<boolean>((r) => (finish = r)) });
  await applyPlan(STORE, null, deps);
  assert.equal(calls.at(-1), "depois");
  finish(false);
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.at(-1), "log", "a falha tardia também aparece");
});

test("applyPlanById: acha o plano pelo id, e o que o catálogo não tem nunca vira cancelamento", async () => {
  assert.equal((await applyPlanById(STORE, "plan_m", fakeDeps().deps)).unknownCode, null);
  assert.deepEqual(row?.plan_features, M_LIST);
  assert.deepEqual(await applyPlanById(STORE, "plan_free", fakeDeps().deps), { unknownCode: "FREE" });
  assert.deepEqual(await applyPlanById(STORE, "sumiu", fakeDeps().deps), { unknownCode: "sem código" });
  assert.equal(writes.length, 1);
  failOn = "GET";
  await assert.rejects(applyPlanById(STORE, "plan_m", fakeDeps().deps), /banco fora/);
});

test("tenantHasFeature: sem linha e lista nula liberam; lista preenchida só o que está nela", async () => {
  assert.equal(await tenantHasFeature(STORE, "bling"), true);
  row = { plan_features: null };
  assert.equal(await tenantHasFeature(STORE, "bling"), true);
  row = { plan_features: [] };
  assert.equal(await tenantHasFeature(STORE, "bling"), false);
  row = { plan_features: ["bling"] };
  assert.equal(await tenantHasFeature(STORE, "bling"), true);
  assert.equal(await tenantHasFeature(STORE, "ads"), false);
});
