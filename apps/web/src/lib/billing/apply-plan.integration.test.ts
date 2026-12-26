import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { applyPlan, DEPS } from "./apply-plan";
import { PLAN_CATALOG } from "./plan-catalog";
import { tenantHasFeature } from "./tenant-features";

/** `applyPlan` no banco de verdade: o upsert, o gatilho e o tipo da coluna. Loja criada aqui e apagada no fim. */

const SKIP = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns") || !process.env.E2E_TENANT_ID;
const [P, M] = PLAN_CATALOG;
const store = randomUUID();
const deps = { ...DEPS, invalidateSite: () => {}, instagramAddonLive: async () => false };

const settings = async () => {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings").select("journey_enabled, chat_enabled, instagram_enabled, site_enabled, plan_features").eq("tenant_id", store).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
};

before(async () => {
  if (SKIP) return;
  const { error } = await getSupabaseAdmin().from("organizations").insert({ id: store, name: "Loja Exemplo", slug: `loja-exemplo-${store.slice(0, 8)}` });
  if (error) throw new Error(error.message);
});
after(async () => {
  if (SKIP) return;
  const { error } = await getSupabaseAdmin().from("organizations").delete().eq("tenant_id", store);
  if (error) throw new Error(error.message);
});

test("compra o M, desce para o P, volta e cancela", { skip: SKIP }, async () => {
  await applyPlan(store, null, deps);
  assert.equal(await settings(), null, "loja de antes: cancelar não cria nem a linha");

  const withM = { journey_enabled: true, chat_enabled: true, instagram_enabled: false, site_enabled: true, plan_features: [...M.features] };
  const withoutExtras = { ...withM, journey_enabled: false, chat_enabled: false, plan_features: [] };
  // O Checkout manda dois eventos quase juntos.
  await Promise.all([applyPlan(store, M, deps), applyPlan(store, M, deps)]);
  assert.deepEqual(await settings(), withM);
  assert.equal(await tenantHasFeature(store, "ads"), true);
  await applyPlan(store, P, deps);
  assert.deepEqual(await settings(), withoutExtras);
  assert.equal(await tenantHasFeature(store, "ads"), false);
  await applyPlan(store, M, deps);
  assert.deepEqual(await settings(), withM);
  await applyPlan(store, null, deps);
  assert.deepEqual(await settings(), withoutExtras);
});
