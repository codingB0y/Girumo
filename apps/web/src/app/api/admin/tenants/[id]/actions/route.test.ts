import assert from "node:assert/strict";
import { test } from "node:test";

import { APAGAR } from "@/lib/encerramento/destinos";
import { ADMIN, servirAdmin } from "@/test/admin-falso";
import type { Linha } from "@/test/postgrest-filtrante";

/** A porta de apagar loja: quem entra, o que ela confere, e que nada sai sem o nome certo. O apagar inteiro é o apagar-loja.banco-local.test.ts. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const COM_PLANO = "22222222-2222-4222-8222-222222222222";
const COM_PLANO_DADO = "44444444-4444-4444-8444-444444444444";
const COM_BLING = "55555555-5555-4555-8555-555555555555";
const COM_LETRAS = "abcdefab-cdef-4abc-8def-abcdefabcdef";
const ATIVA = "66666666-6666-4666-8666-666666666666";
const NENHUMA = "33333333-3333-4333-8333-333333333333";
const loja = (id: string, name: string): Linha => ({ id, tenant_id: id, name, status: "canceled", closed_at: "2026-09-20T12:00:00Z" });
const mundo = servirAdmin({
  organizations: [
    loja(LOJA, "Loja Exemplo"), loja(COM_PLANO, "Loja com Plano"), loja(COM_PLANO_DADO, "Loja Parceira"), loja(COM_BLING, "Loja com Bling"), loja(COM_LETRAS, "Loja com Letras"),
    loja("nao-e-uuid", "x"), { ...loja(ATIVA, "Loja Ativa"), status: "active", closed_at: null },
  ],
  store_deletions: [],
  subscriptions: [
    { tenant_id: COM_PLANO, status: "active", metadata: {}, current_period_end: null },
    { tenant_id: COM_PLANO_DADO, status: "active", metadata: { manual_grant: { granted_at: "2026-12-01T12:00:00Z" } }, current_period_end: null },
  ],
  // O que o encerramento para e quem ele procura para desligar: nada ligado.
  ...Object.fromEntries(
    ["schedules", "engine_commands", "tenant_settings", "notifications", "journey_whatsapp", "meta_ads_connections", "instances", "ig_accounts",
      "googleads_connections", "yampi_connections", "custom_domains", "landing_pages", "leads"].map((t) => [t, []]),
  ),
  // Cifra que não abre: o acesso fica liberado lá.
  bling_connections: [{ tenant_id: COM_BLING, status: "ativa", token_version: 1, refresh_token_enc: "lixo" }],
});

async function agir(id: string, corpo: unknown) {
  const { POST } = await import("./route");
  const { NextRequest } = await import("next/server");
  const res = await mundo.comoAdmin(() => POST(new NextRequest("http://x/", { method: "POST", body: JSON.stringify(corpo) }), { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json()) as { error?: string; message?: string } };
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

test("loja com plano valendo não é apagada: diz como tirar o plano", async (t) => {
  t.after(() => void (mundo.funcoes = {}));
  mundo.funcoes = { store_contents: () => ({ tables: [], stores: { [COM_PLANO]: { rows: {}, files: 0, bytes: 0, logins: 0 } } }) };
  const r = await agir(COM_PLANO, { action: "delete", nome: "Loja com Plano" });
  assert.equal(r.status, 409);
  assert.match(r.corpo.error!, /plano valendo\. Revogue o plano/);
});

test("loja ativa só sai se a página disse que ela estava ativa: sem isso, ou de outro tipo, recusa e nada muda", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const ativa of [undefined, false, "true", 1, null]) {
    const r = await agir(ATIVA, { action: "delete", nome: "Loja Ativa", ativa });
    assert.equal(r.status, 409, JSON.stringify(ativa));
    assert.match(r.corpo.error!, /Atualize a página e confira\. Nada foi apagado\.$/);
  }
  // Com ela, passa daqui e só para no banco, que não tem a função de contar.
  assert.equal((await agir(ATIVA, { action: "delete", nome: "Loja Ativa", ativa: true })).status, 502);
  assert.deepEqual(mundo.escritas, []);
});

test("suspender cancela também o plano que não tem assinatura no Stripe, nesta porta e na de várias lojas", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal((await agir(LOJA, { action: "suspend" })).status, 200);
  assert.equal((await emMassa({ ids: [LOJA], action: "suspend" })).status, 200);
  assert.deepEqual(mundo.assinaturas, [{ status: "canceled" }, { status: "canceled" }]);
});

test("suspender avisa que o plano dado à mão acabou, nesta porta e na de várias lojas", async () => {
  const uma = await agir(COM_PLANO_DADO, { action: "suspend" });
  assert.match(uma.corpo.message!, /suspenso\. Canceladas: .* O plano dado à mão também acabou: se reativar a loja, dê de novo\.$/);
  assert.doesNotMatch((await agir(LOJA, { action: "suspend" })).corpo.message!, /à mão/);
  const varias = await emMassa({ ids: [LOJA, COM_PLANO_DADO], action: "suspend" });
  assert.deepEqual(await varias.json(), { success: true, affected: 2, message: "2 tenant(s) suspenso(s). 1 tinha(m) plano dado à mão, que também acabou: se reativar, dê de novo." });
});

test("a loja que começou a ser apagada não volta: 409 e o que fazer; em massa, as outras voltam", async () => {
  mundo.recusar = ({ metodo, tabela, url }) =>
    metodo === "PATCH" && tabela === "organizations" && url.searchParams.get("id") === `eq.${LOJA}` && { code: "EN002", message: "loja sendo apagada: nao volta a active" };
  assert.deepEqual(await agir(LOJA, { action: "activate" }), {
    status: 409, corpo: { error: "Esta loja começou a ser apagada, e o que saiu não volta. Exclua de novo para terminar." },
  });
  mundo.escritas.length = 0;
  const res = await emMassa({ ids: [LOJA, COM_PLANO, COM_LETRAS], action: "activate" });
  assert.deepEqual([res.status, await res.json()], [409, {
    error: `2 tenant(s) processado(s); 1 não: ${LOJA}: Esta loja começou a ser apagada, e o que saiu não volta. Exclua de novo para terminar.`, affected: 2,
  }]);
  assert.deepEqual(mundo.escritas.map((e) => [e.tabela, e.corpo]), Array(2).fill(["organizations", { status: "active", suspended_at: null }]));

  mundo.recusar = null;
  assert.deepEqual(await agir(LOJA, { action: "activate" }), { status: 200, corpo: { success: true, message: 'Tenant "Loja Exemplo" reativado.' } });
  mundo.recusar = ({ metodo }) => metodo === "PATCH" && { code: "XX000", message: "fora" };
  assert.deepEqual(await agir(LOJA, { action: "activate" }), { status: 500, corpo: { error: "fora" } });
});

test("loja que não existe, ou código que não é de loja: 404", async () => {
  assert.equal((await agir(NENHUMA, { action: "delete", nome: "x" })).status, 404);
  assert.equal((await agir("nao-e-uuid", { action: "delete", nome: "x" })).status, 404);
  // Apagada em outra aba: reativar não pode responder que ela voltou.
  const res = await emMassa({ ids: [LOJA, NENHUMA], action: "activate" });
  assert.deepEqual([res.status, await res.json()], [409, { error: `1 tenant(s) processado(s); 1 não: ${NENHUMA}: Loja não encontrada.`, affected: 1 }]);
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

test("um parceiro não desligou: a resposta diz qual, saindo a loja ou parando no meio, porque na próxima vez ninguém mais saberia", async (t) => {
  for (const nivel of ["error", "warn"] as const) t.mock.method(console, nivel, () => {});
  const contagens = [{ organizations: 1 }, { organizations: 1 }, {}];
  const contar = () => ({ tables: APAGAR, stores: { [COM_BLING]: { rows: contagens.shift(), files: 0, bytes: 0, logins: 0 } } });
  t.after(() => void (mundo.funcoes = {}));
  // `store_only_logins` não existe neste banco: para logo depois de abrir o registro.
  mundo.funcoes = { store_contents: contar };
  const parou = await agir(COM_BLING, { action: "delete", nome: "Loja com Bling" });
  assert.equal(parou.status, 502);
  assert.match(parou.corpo.error!, /^A exclusão parou no meio.* Não consegui desligar o Bling: confira por lá\.$/);
  mundo.funcoes = { store_contents: contar, store_only_logins: () => [], store_file_paths: () => [] };
  assert.deepEqual(await agir(COM_BLING, { action: "delete", nome: "Loja com Bling" }), {
    status: 200,
    corpo: { success: true, message: "Loja apagada: 1 linha(s), 0 arquivo(s) e 0 login(s). Não consegui desligar o Bling: confira por lá.", faltou: true },
  });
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
