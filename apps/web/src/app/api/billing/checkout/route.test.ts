import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { GET as listarPlanos } from "@/app/api/plans/route";
import { getStripePriceId } from "@/lib/billing/plans";

import { POST } from "./route";

/** O G é fechado com a gente: nem o preço do banco nem o da variável de ambiente pode abrir um checkout dele. */

const LINHA_DO_G = { id: "plano-g", code: "PERFORMANCE_MAX", name: "Operação", price_cents: 49700, stripe_price_id: "preco_g", sort_order: 3 };
const LINHA_DO_M = { id: "plano-m", code: "GROWTH", name: "Growth", price_cents: 29700, stripe_price_id: null, sort_order: 2 };
let lidas: string[] = [];

const supabase = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? "/", "http://supabase.falso");
  lidas.push(pathname);
  const banco: Record<string, unknown> = {
    "/auth/v1/user": { id: "usuario-1" },
    "/rest/v1/memberships": [{ tenant_id: "loja-a", role: "owner", modules: [] }],
    "/rest/v1/plans": [LINHA_DO_M, LINHA_DO_G],
  };
  if (!(pathname in banco)) res.statusCode = 500;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(banco[pathname] ?? { message: `inesperado: ${pathname}` }));
});

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  const { port } = supabase.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.SUPABASE_ANON_KEY = "chave-anon-falsa";
  process.env.STRIPE_PRICE_PERFORMANCE_MAX = "preco_antigo_do_g";
  process.env.STRIPE_PRICE_GROWTH = "preco_do_m";
});

after(() => {
  supabase.close();
  delete process.env.STRIPE_PRICE_PERFORMANCE_MAX;
  delete process.env.STRIPE_PRICE_GROWTH;
});

beforeEach(() => {
  lidas = [];
});

function pedir(corpo: unknown): Promise<Response> {
  return POST(
    new Request("https://app.example/api/billing/checkout", {
      method: "POST",
      headers: { authorization: "Bearer token-falso", "content-type": "application/json" },
      body: JSON.stringify(corpo),
    }),
  );
}

test("checkout do G responde 409 antes de ler preço, em qualquer grafia e com ou sem teste", async () => {
  for (const corpo of [
    { planCode: "PERFORMANCE_MAX" },
    { planCode: "performance-max" },
    { planCode: " Performance Max ", semTeste: true },
  ]) {
    const res = await pedir(corpo);
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: "O G a gente fecha com você no WhatsApp." });
  }
  assert.ok(!lidas.includes("/rest/v1/plans"));
});

test("a variável de ambiente do G deixou de valer; a dos outros continua", () => {
  assert.equal(getStripePriceId("PERFORMANCE_MAX"), null);
  assert.equal(getStripePriceId("GROWTH"), "preco_do_m");
});

test("GET /api/plans: o G sai sem preço no Stripe mesmo com um no banco", async () => {
  const planos = (await (await listarPlanos()).json()) as Array<{ code: string; stripe_price_id: string | null }>;
  assert.deepEqual(
    planos.map((p) => [p.code, p.stripe_price_id]),
    [["GROWTH", "preco_do_m"], ["PERFORMANCE_MAX", null]],
  );
});
