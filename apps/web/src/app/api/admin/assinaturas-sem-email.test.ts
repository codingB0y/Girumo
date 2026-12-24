import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { before, test } from "node:test";

import { ADMIN, servirAdmin } from "@/test/admin-falso";
import type { Linha } from "@/test/postgrest-filtrante";

/**
 * A loja lê a própria linha de `subscriptions` (policy `subscriptions_select_owner_admin` e `GET /api/subscription`): o e-mail
 * de quem administra a Girumo não pode estar lá. Quem concedeu ou revogou um plano à mão fica pelo id, em
 * `metadata.manual_grant`.
 */

const LOJA = "11111111-1111-4111-8111-111111111111";
const PLANO = "22222222-2222-4222-8222-222222222222";
const QUANDO = "2026-10-01T00:00:00.000Z";
const assinatura = { id: "55555555-5555-4555-8555-555555555555", tenant_id: LOJA, stripe_subscription_id: null, metadata: {} as Linha };
const mundo = servirAdmin({
  organizations: [{ id: LOJA, tenant_id: LOJA, name: "Loja", stripe_customer_id: null }],
  plans: [{ id: PLANO, code: "GROWTH", name: "Growth" }],
  subscriptions: [assinatura],
  // `encerrarLoja` cancela o que está na fila antes de suspender.
  schedules: [],
  engine_commands: [],
  // ...e desliga a Jornada (interruptor e avisos dela no sino).
  tenant_settings: [],
  notifications: [],
});

type Rota = { POST: (req?: Request, props?: { params: Promise<{ id: string }> }) => Promise<Response> };
type Gravar = (corpo?: unknown) => Promise<Linha[]>;
let pedir: (corpo?: unknown) => Request;

before(async () => {
  const { NextRequest } = await import("next/server");
  pedir = (corpo) => new NextRequest("http://girumo.test/api/admin", { method: "POST", body: JSON.stringify(corpo) });
  process.env.DEV_ADMIN_EMAIL = ADMIN.email;
});

const comCaso = new Set<string>();

/** `gravar` chama a rota como admin e devolve o que ela mandou para `subscriptions`, já conferido: nenhum `@`. */
function caso(arquivo: string, nome: string, conferir: (gravar: Gravar) => Promise<unknown>) {
  comCaso.add(arquivo);
  test(`${arquivo}: ${nome} sem e-mail`, async () => {
    const rota = (await import(`./${arquivo}`)) as Rota;
    await conferir(async (corpo) => {
      const res = await mundo.comoAdmin(() => rota.POST(pedir(corpo), { params: Promise.resolve({ id: LOJA }) }));
      assert.equal(res.status, 200, await res.clone().text());
      const linhas = mundo.assinaturas.splice(0);
      assert.ok(linhas.length > 0, "a rota não gravou em subscriptions");
      for (const linha of linhas) assert.doesNotMatch(JSON.stringify(linha), /@/);
      return linhas;
    });
  });
}

const rastro = (linha: Linha) => (linha.metadata as { manual_grant: Linha }).manual_grant;

caso("tenants/[id]/plan/route.ts", "concessão e revogação", async (gravar) => {
  assinatura.metadata = {};
  const [concedida] = await gravar({ action: "grant", planId: PLANO, reason: "parceria" });
  assert.equal(rastro(concedida).granted_by, ADMIN.id);

  assinatura.metadata = concedida.metadata as Linha;
  const [revogada] = await gravar({ action: "revoke" });
  const { revoked_by, revoked_at, ...resto } = rastro(revogada);
  assert.equal(revoked_by, ADMIN.id);
  assert.ok(revoked_at);
  assert.deepEqual(resto, rastro(concedida), "a revogação perdeu o rastro da concessão");
});

caso("tenants/[id]/plan/route.ts", "revogação e nova concessão sobre um rastro antigo", async (gravar) => {
  assinatura.metadata = { manual_grant: { granted_by: ADMIN.email, granted_at: QUANDO, reason: "parceria" } };
  const [revogada] = await gravar({ action: "revoke" });
  const { revoked_at, ...resto } = rastro(revogada);
  assert.ok(revoked_at);
  assert.deepEqual(resto, { granted_at: QUANDO, reason: "parceria", revoked_by: ADMIN.id });

  const [concedida] = await gravar({ action: "grant", planId: PLANO });
  assert.equal(rastro(concedida).granted_by, ADMIN.id);
});

caso("tenants/[id]/actions/route.ts", "suspensão", (gravar) => gravar({ action: "suspend" }));
caso("tenants/bulk/route.ts", "suspensão em lote", (gravar) => gravar({ ids: [LOJA], action: "suspend" }));
caso("seed/route.ts", "seed", (gravar) => gravar());
caso("seed/dev/route.ts", "seed de desenvolvimento", (gravar) => gravar());

test("toda rota de admin que grava em subscriptions tem caso aqui", () => {
  const raiz = join(process.cwd(), "src", "app", "api", "admin");
  const grava = /from\(["'`]subscriptions["'`]\)\s*\.(insert|update|upsert)\(/;
  const gravam = readdirSync(raiz, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && grava.test(readFileSync(join(raiz, f), "utf8")))
    .map((f) => f.split(sep).join("/"));
  assert.deepEqual(gravam.sort(), [...comCaso].sort());
});
