import assert from "node:assert/strict";
import { test } from "node:test";

import { APAGAR } from "@/lib/encerramento/destinos";
import { ADMIN, servirAdmin } from "@/test/admin-falso";
import type { Linha } from "@/test/postgrest-filtrante";

/** A porta de apagar loja: quem entra, o que ela confere, e que nada sai sem o nome certo. O apagar inteiro é o apagar-loja.banco-local.test.ts. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const COM_PLANO = "22222222-2222-4222-8222-222222222222";
const COM_LETRAS = "abcdefab-cdef-4abc-8def-abcdefabcdef";
const loja = (id: string, name: string): Linha => ({ id, tenant_id: id, name, status: "canceled", closed_at: "2026-09-20T12:00:00Z" });
const mundo = servirAdmin({
  organizations: [loja(LOJA, "Loja Exemplo"), loja(COM_PLANO, "Loja com Plano"), loja(COM_LETRAS, "Loja com Letras"), loja("nao-e-uuid", "x")],
  store_deletions: [],
  subscriptions: [{ tenant_id: COM_PLANO, status: "active", metadata: {}, current_period_end: null }],
  // O que o encerramento para e quem ele procura para desligar: nada ligado.
  ...Object.fromEntries(
    ["schedules", "engine_commands", "tenant_settings", "notifications", "journey_whatsapp", "meta_ads_connections", "instances", "ig_accounts",
      "googleads_connections", "yampi_connections", "bling_connections", "custom_domains", "landing_pages", "leads"].map((t) => [t, []]),
  ),
});

async function agir(id: string, corpo: unknown) {
  const { POST } = await import("./route");
  const { NextRequest } = await import("next/server");
  const res = await mundo.comoAdmin(() => POST(new NextRequest("http://x/", { method: "POST", body: JSON.stringify(corpo) }), { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json()) as { error?: string } };
}

test("com o nome certo, apaga, responde o que saiu e registra quem pediu pelo código, sem nome nem e-mail", async (t) => {
  const contagens = [{ leads: 2, organizations: 1 }, {}];
  mundo.funcoes = {
    store_contents: () => ({ tables: APAGAR, stores: { [LOJA]: { rows: contagens.shift(), files: 0, bytes: 0, logins: 0 } } }),
    store_only_logins: () => [],
    store_file_paths: () => [],
  };
  t.after(() => void (mundo.funcoes = {}));
  assert.deepEqual(await agir(LOJA, { action: "delete", nome: "Loja Exemplo" }), {
    status: 200, corpo: { success: true, message: "Loja apagada: 3 linha(s), 0 arquivo(s) e 0 login(s).", faltou: false },
  });
  assert.deepEqual(mundo.escritas.filter((e) => e.metodo === "DELETE").map((e) => e.tabela).slice(-2), ["leads", "organizations"]);
  const registro = mundo.escritas.find((e) => e.metodo === "POST" && e.tabela === "store_deletions")!.corpo as Linha;
  assert.deepEqual([registro.tenant_id, registro.requested_by, registro.row_counts], [LOJA, ADMIN.id, { leads: 2, organizations: 1 }]);
  assert.doesNotMatch(JSON.stringify(registro), /Loja Exemplo|@/);
});

test("quem não é admin da plataforma não apaga, e o banco nem é consultado sobre a loja", async () => {
  mundo.conta = "comum";
  assert.deepEqual(await agir(LOJA, { action: "delete", nome: "Loja Exemplo" }), { status: 401, corpo: { error: "Unauthorized" } });
});

test("sem o nome digitado igual, ou digitado de outro tipo, recusa", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const nome of [undefined, "", "Loja", "loja exemplo", ["Loja Exemplo"], { $ne: 1 }, 1]) {
    const r = await agir(LOJA, { action: "delete", nome });
    assert.equal(r.status, 400, JSON.stringify(nome));
    assert.match(r.corpo.error!, /não é o desta loja/);
  }
});

test("loja com plano valendo não é apagada: pede para suspender antes", async () => {
  const r = await agir(COM_PLANO, { action: "delete", nome: "Loja com Plano" });
  assert.equal(r.status, 409);
  assert.match(r.corpo.error!, /plano valendo.*suspenda/);
});

test("suspender cancela também o plano que não tem assinatura no Stripe, nesta porta e na de várias lojas", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal((await agir(LOJA, { action: "suspend" })).status, 200);
  assert.equal((await emMassa({ ids: [LOJA], action: "suspend" })).status, 200);
  assert.deepEqual(mundo.assinaturas, [{ status: "canceled" }, { status: "canceled" }]);
});

test("loja que não existe, ou código que não é de loja: 404", async () => {
  assert.equal((await agir("33333333-3333-4333-8333-333333333333", { action: "delete", nome: "x" })).status, 404);
  assert.equal((await agir("nao-e-uuid", { action: "delete", nome: "x" })).status, 404);
});

test("código da loja em maiúsculas no endereço é a mesma loja: os arquivos dela estão numa pasta em minúsculas", async () => {
  const r = await agir(COM_LETRAS.toUpperCase(), { action: "delete", nome: "outra" });
  assert.equal(r.status, 400, "achou a loja, e recusou pelo nome");
});

test("falhou antes de começar: 502, e diz que nada foi apagado", async (t) => {
  t.mock.method(console, "error", () => {});
  // `store_contents` não existe neste banco.
  const r = await agir(LOJA, { action: "delete", nome: "Loja Exemplo" });
  assert.equal(r.status, 502);
  assert.match(r.corpo.error!, /^Nada foi apagado/);
});

async function emMassa(corpo: unknown): Promise<Response> {
  const { POST } = await import("../../bulk/route");
  const { NextRequest } = await import("next/server");
  return mundo.comoAdmin(() => POST(new NextRequest("http://x/", { method: "POST", body: JSON.stringify(corpo) })));
}

test("em massa não se apaga: a porta de várias lojas recusa a ação", async () => {
  const res = await emMassa({ ids: [LOJA], action: "delete" });
  assert.deepEqual([res.status, await res.json()], [400, { error: "Invalid action" }]);
});

test("loja sem nome não nasce: apagar pede o nome digitado, e ela nunca mais sairia", async () => {
  const { POST } = await import("../../create/route");
  const { NextRequest } = await import("next/server");
  const res = await mundo.comoAdmin(() => POST(new NextRequest("http://x/", { method: "POST", body: JSON.stringify({ name: "  ", slug: "sem-nome", ownerEmail: "a@b.test" }) })));
  assert.equal(res.status, 400);
});
