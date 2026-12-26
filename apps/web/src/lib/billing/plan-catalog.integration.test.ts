import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { assertPlanLimit } from "./entitlements";
import { PLAN_CATALOG, planLabel } from "./plan-catalog";

/** O catálogo no banco depois da migração, e a loja no P que passou de 2.000 contatos e continua postando. */

const SKIP = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns") || !process.env.E2E_TENANT_ID;
const loja = randomUUID();

const semErro = ({ error }: { error: { message: string } | null }) => {
  if (error) throw new Error(error.message);
};

before(async () => {
  if (SKIP) return;
  const db = getSupabaseAdmin();
  semErro(await db.from("organizations").insert({ id: loja, name: "Loja Exemplo", slug: `loja-exemplo-${loja.slice(0, 8)}` }));
  const { data: plano, error } = await db.from("plans").select("id").eq("code", "ESSENCIAL").single();
  if (error) throw new Error(error.message);
  semErro(await db.from("subscriptions").insert({ tenant_id: loja, plan_id: plano.id, status: "active" }));
  const contatos = Array.from({ length: 2001 }, (_, i) => ({ tenant_id: loja, phone: `+55119${String(i).padStart(8, "0")}` }));
  semErro(await db.from("leads").insert(contatos));
});
after(async () => {
  if (SKIP) return;
  const db = getSupabaseAdmin();
  semErro(await db.from("leads").delete().eq("tenant_id", loja));
  semErro(await db.from("organizations").delete().eq("tenant_id", loja));
});

test("as três linhas de plans são as do catálogo, e o G não tem preço no Stripe", { skip: SKIP }, async () => {
  const codes = PLAN_CATALOG.map((p) => p.code);
  const { data, error } = await getSupabaseAdmin()
    .from("plans").select("code, name, price_cents, limits, stripe_price_id").in("code", codes).order("sort_order");
  if (error) throw new Error(error.message);
  assert.deepEqual(
    data.map(({ code, name, price_cents, limits }) => ({ code, name, price_cents, limits })),
    PLAN_CATALOG.map((p) => ({ code: p.code, name: planLabel(p), price_cents: p.priceCents, limits: { ...p.limits } })),
  );
  assert.equal(data.find((p) => p.code === "PERFORMANCE_MAX")?.stripe_price_id, null);
});

test("com 2.001 contatos no P, post e campanha passam", { skip: SKIP }, async () => {
  const { count } = await getSupabaseAdmin().from("leads").select("id", { count: "exact", head: true }).eq("tenant_id", loja);
  assert.equal(count, 2001);
  for (const recurso of ["contacts:reach", "campaigns:send", "campaigns:create"] as const) await assertPlanLimit(loja, recurso);
});
