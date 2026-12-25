import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

/**
 * O DELETE de verdade — getTenantContext, encerrarLoja, supabase-js — contra um
 * Supabase falso em 127.0.0.1 (padrão de `api/members/members.test.ts`). Prova a
 * ordem que importa: a loja é encerrada ANTES de o login sumir, e se o
 * encerramento falha o login fica — sem login ninguém abre o portal para cancelar.
 *
 * A loja daqui não tem customer no Stripe, então o Stripe de verdade nunca é
 * criado; o caminho com assinatura está em `lib/billing/encerrar-loja.test.ts`.
 */

type Pedido = { metodo: string; caminho: string; url: URL; corpo: string };
type Rota = typeof import("./route");

const LOJA = "11111111-1111-4111-8111-111111111111";
const DONO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const GUARDA_ACESSOS = "rpc/keep_access_records";

const pedidos: Pedido[] = [];
let falhaEm: string | null = null;
let papel = "owner";
let outroDono = false;
let rota: Rota;

function lerCorpo(req: IncomingMessage): Promise<string> {
  return new Promise((pronto) => {
    let bruto = "";
    req.on("data", (pedaco) => (bruto += pedaco));
    req.on("end", () => pronto(bruto));
  });
}

const supabase = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://supabase.falso");
  const corpo = await lerCorpo(req);
  const caminho = url.pathname.replace("/rest/v1/", "");
  pedidos.push({ metodo: req.method ?? "", caminho, url, corpo });
  res.setHeader("Content-Type", "application/json");

  if (caminho === falhaEm || `${req.method} ${caminho}` === falhaEm) {
    res.statusCode = 500;
    res.end(JSON.stringify({ message: `falha em ${caminho}` }));
    return;
  }
  if (caminho === "/auth/v1/user") {
    res.end(JSON.stringify({ id: DONO, email: "dono@loja.test", aud: "authenticated", app_metadata: {}, user_metadata: {} }));
    return;
  }
  if (caminho === "memberships" && url.searchParams.get("role") === "eq.owner") {
    res.end(JSON.stringify(outroDono ? [{ user_id: "outro" }] : []));
    return;
  }
  if (caminho === "memberships") {
    res.end(JSON.stringify([{ tenant_id: LOJA, role: papel, modules: [] }]));
    return;
  }
  if (caminho === "organizations") {
    res.end(JSON.stringify({ stripe_customer_id: null }));
    return;
  }
  // Loja sem anúncios da Meta nem WhatsApp do atendimento ligados: o encerramento só pergunta.
  if (caminho === "meta_ads_connections" || caminho === "journey_whatsapp") {
    res.end("[]");
    return;
  }
  if (caminho === GUARDA_ACESSOS) {
    res.end("2");
    return;
  }
  // schedules (DELETE), engine_commands (PATCH) e o deleteUser do Auth admin.
  res.end(JSON.stringify(caminho.startsWith("/auth/") ? {} : [{ id: "linha-1" }]));
});

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  const { port } = supabase.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.SUPABASE_ANON_KEY = "anon-do-falso";
  process.env.AUTH_SECRET ??= "segredo-do-teste";
  rota = await import("./route");
});

after(() => {
  supabase.close();
});

beforeEach(() => {
  pedidos.length = 0;
  falhaEm = null;
  papel = "owner";
  outroDono = false;
});

function apagar(cookie = ""): Request {
  return new Request("http://localhost/api/auth/account", {
    method: "DELETE",
    headers: { authorization: "Bearer token-do-dono", "x-forwarded-for": "203.0.113.7, 10.0.0.1", ...(cookie && { cookie }) },
  });
}

const APAGA_LOGIN = `/auth/v1/admin/users/${DONO}`;

test("DELETE do dono: encerra a loja (agendamentos e fila) antes de apagar o login", async () => {
  const res = await rota.DELETE(apagar());
  assert.equal(res.status, 200);

  const ordem = pedidos.map((p) => `${p.metodo} ${p.caminho}`);
  assert.deepEqual(ordem.slice(2), [
    // As sessões caem com o login: os registros de acesso saem delas antes de tudo.
    `POST ${GUARDA_ACESSOS}`,
    "GET organizations",
    "DELETE schedules",
    "PATCH engine_commands",
    // A Jornada: o interruptor e os avisos dela no sino.
    "POST tenant_settings",
    "DELETE notifications",
    "DELETE notifications",
    "GET meta_ads_connections",
    "PATCH tenant_settings",
    "GET journey_whatsapp",
    `DELETE ${APAGA_LOGIN}`,
    "GET memberships",
    "PATCH organizations",
  ]);
  const fim = pedidos.at(-1)!;
  assert.deepEqual([fim.url.searchParams.get("id"), JSON.parse(fim.corpo)], [`eq.${LOJA}`, { status: "canceled" }]);
  assert.deepEqual(JSON.parse(pedidos.find((p) => p.caminho === GUARDA_ACESSOS)!.corpo), { p_tenant: LOJA, p_users: [DONO], p_ip: "203.0.113.7" });
  // A loja encerrada é a de quem pediu, não outra.
  for (const p of pedidos.filter((x) => x.caminho === "schedules" || x.caminho === "engine_commands")) {
    assert.equal(p.url.searchParams.get("tenant_id"), `eq.${LOJA}`);
  }
});

test("DELETE do dono: desliga a Jornada da loja", async () => {
  const res = await rota.DELETE(apagar());
  assert.equal(res.status, 200);

  const [gravada] = pedidos.filter((p) => p.metodo === "POST" && p.caminho === "tenant_settings");
  assert.ok(gravada, "não gravou em tenant_settings");
  const { tenant_id, journey_enabled } = JSON.parse(gravada.corpo) as Record<string, unknown>;
  assert.deepEqual({ tenant_id, journey_enabled }, { tenant_id: LOJA, journey_enabled: false });
});

test("DELETE do dono: se encerrar a loja falha, o login fica e a resposta diz o que houve", async () => {
  falhaEm = "engine_commands";
  const res = await rota.DELETE(apagar());

  assert.equal(res.status, 502);
  const corpo = (await res.json()) as { error: string };
  assert.match(corpo.error, /não foi apagada/i);
  assert.equal(
    pedidos.some((p) => p.caminho === APAGA_LOGIN),
    false,
    "apagou o login com a loja ainda ativa",
  );
});

test("DELETE: se os registros de acesso não foram guardados, nada muda: nem o login, nem a cobrança, nem a loja", async (t) => {
  t.mock.method(console, "error", () => {});
  falhaEm = GUARDA_ACESSOS;
  const res = await rota.DELETE(apagar());

  assert.equal(res.status, 500);
  assert.deepEqual(pedidos.filter((p) => p.metodo !== "GET").map((p) => p.caminho), [GUARDA_ACESSOS]);
});

test("DELETE por um admin da Girumo no lugar da pessoa: o IP dele não vira acesso dela", async () => {
  assert.equal((await rota.DELETE(apagar("outro=1; dz_impersonate=assinado"))).status, 200);
  assert.equal(JSON.parse(pedidos.find((p) => p.caminho === GUARDA_ACESSOS)!.corpo).p_ip, null);
});

test("DELETE do dono: o login não saiu, ou a loja não gravou o fim: a loja fica ativa, e a exclusão não volta atrás", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  falhaEm = APAGA_LOGIN;
  assert.equal((await rota.DELETE(apagar())).status, 500);
  assert.equal(pedidos.some((p) => p.metodo === "PATCH" && p.caminho === "organizations"), false);

  falhaEm = "PATCH organizations";
  assert.equal((await rota.DELETE(apagar())).status, 200);
  assert.ok(erros.mock.calls.some((c) => c.arguments.join(" ").includes(LOJA)));
});

test("DELETE de quem não é dono: recusado, e a loja não muda", async () => {
  papel = "admin";
  const recusa = await rota.DELETE(apagar()).then((r) => r.status, () => "lançou");
  assert.notEqual(recusa, 200);
  assert.equal(pedidos.some((p) => p.metodo !== "GET"), false);
});

test("DELETE de um dos donos: com outro dono na loja, ela continua ativa", async () => {
  outroDono = true;
  assert.equal((await rota.DELETE(apagar())).status, 200);
  assert.equal(pedidos.some((p) => p.metodo === "PATCH" && p.caminho === "organizations"), false);
});
