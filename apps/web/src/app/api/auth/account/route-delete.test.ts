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
const OUTRA_LOJA = "22222222-2222-4222-8222-222222222222";
const DONO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const GUARDA_ACESSOS = "rpc/keep_access_records";
const LOJAS_DELE = "as lojas deste login";
const OUTROS_DONOS = "os outros donos delas";

const pedidos: Pedido[] = [];
let falhaEm: string | null = null;
let papel = "owner";
let lojasDele = [LOJA];
/** Destas, as que têm também outro dono. */
let comOutroDono: string[] = [];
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

  // As duas perguntas sobre dono: as lojas deste login, e quem mais é dono delas.
  const sobreDono = caminho === "memberships" && url.searchParams.get("role") === "eq.owner";
  const oQue = !sobreDono ? caminho : url.searchParams.getAll("user_id").includes(`eq.${DONO}`) ? LOJAS_DELE : OUTROS_DONOS;
  if (oQue === falhaEm || `${req.method} ${oQue}` === falhaEm) {
    res.statusCode = 500;
    res.end(JSON.stringify({ message: `falha em ${caminho}` }));
    return;
  }
  if (caminho === "/auth/v1/user") {
    res.end(JSON.stringify({ id: DONO, email: "dono@loja.test", aud: "authenticated", app_metadata: {}, user_metadata: {} }));
    return;
  }
  if (sobreDono) {
    res.end(JSON.stringify((oQue === LOJAS_DELE ? lojasDele : comOutroDono).map((tenant_id) => ({ tenant_id }))));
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
  // Loja sem anúncios da Meta, WhatsApp do atendimento nem montagem do G: o encerramento só pergunta.
  if (caminho === "meta_ads_connections" || caminho === "journey_whatsapp" || caminho === "setup_orders") {
    res.end("[]");
    return;
  }
  if (caminho === GUARDA_ACESSOS) {
    res.end("2");
    return;
  }
  // schedules (DELETE), engine_commands e subscriptions (PATCH) e o deleteUser do Auth admin.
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
  lojasDele = [LOJA];
  comOutroDono = [];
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
    // De quais lojas só ela é dona.
    "GET memberships",
    "GET memberships",
    // As sessões caem com o login: os registros de acesso saem delas antes de tudo.
    `POST ${GUARDA_ACESSOS}`,
    // O que ela paga: o customer dela e o da assinatura.
    "GET organizations",
    "GET subscriptions",
    "DELETE schedules",
    "PATCH engine_commands",
    // O plano dado à mão não tem assinatura no Stripe: sem isto a loja encerrada seguiria com ele.
    "PATCH subscriptions",
    // A Jornada: o interruptor e os avisos dela no sino.
    "GET tenant_settings",
    "POST tenant_settings",
    "DELETE notifications",
    "DELETE notifications",
    "GET meta_ads_connections",
    "PATCH tenant_settings",
    "GET journey_whatsapp",
    // A montagem do G: nenhuma aberta, nem fechada pela metade.
    "GET setup_orders",
    "GET setup_orders",
    // O que o plano deu: loja de antes, nada a desligar.
    "GET tenant_settings",
    "GET setup_orders",
    `DELETE ${APAGA_LOGIN}`,
    "PATCH organizations",
  ]);
  // Só a ativa: a que nós suspendemos não passa a constar como encerrada pelo dono.
  const fim = pedidos.at(-1)!;
  assert.deepEqual([Object.fromEntries(fim.url.searchParams), JSON.parse(fim.corpo)], [{ id: `eq.${LOJA}`, status: "eq.active" }, { status: "canceled" }]);
  assert.deepEqual(JSON.parse(pedidos.find((p) => p.caminho === GUARDA_ACESSOS)!.corpo), { p_tenant: LOJA, p_users: [DONO], p_ip: "203.0.113.7" });
  // A loja encerrada é a de quem pediu, não outra.
  for (const p of pedidos.filter((x) => ["schedules", "engine_commands", "subscriptions"].includes(x.caminho))) {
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

test("DELETE: sem saber de quais lojas ela é dona, ou sem guardar os registros de acesso, nada muda: nem o login, nem a cobrança, nem a loja", async (t) => {
  t.mock.method(console, "error", () => {});
  falhaEm = GUARDA_ACESSOS;
  assert.equal((await rota.DELETE(apagar())).status, 500);
  assert.deepEqual(pedidos.filter((p) => p.metodo !== "GET").map((p) => p.caminho), [GUARDA_ACESSOS]);

  for (falhaEm of [LOJAS_DELE, OUTROS_DONOS]) {
    pedidos.length = 0;
    assert.equal((await rota.DELETE(apagar())).status, 500, falhaEm);
    assert.equal(pedidos.some((p) => p.metodo !== "GET"), false, falhaEm);
  }
});

const encerradas = () => pedidos.filter((p) => p.metodo === "DELETE" && p.caminho === "schedules").map((p) => p.url.searchParams.get("tenant_id"));
const canceladas = () => pedidos.filter((p) => p.metodo === "PATCH" && p.caminho === "organizations").map((p) => p.url.searchParams.get("id"));

test("DELETE de quem é dono de duas lojas: a outra também para de cobrar e encerra, senão ficaria sem ninguém para cancelar", async () => {
  lojasDele = [LOJA, OUTRA_LOJA];
  assert.equal((await rota.DELETE(apagar())).status, 200);
  assert.deepEqual([encerradas(), canceladas()], [[`eq.${LOJA}`, `eq.${OUTRA_LOJA}`], [`eq.${LOJA}`, `eq.${OUTRA_LOJA}`]]);
  assert.ok(pedidos.findLastIndex((p) => p.caminho === "schedules") < pedidos.findIndex((p) => p.caminho === APAGA_LOGIN), "o login saiu antes da segunda loja");

  // A que tem outro dono segue com ele.
  pedidos.length = 0;
  comOutroDono = [OUTRA_LOJA];
  assert.equal((await rota.DELETE(apagar())).status, 200);
  assert.deepEqual([encerradas(), canceladas()], [[`eq.${LOJA}`], [`eq.${LOJA}`]]);
  const outros = pedidos.filter((p) => p.caminho === "memberships").at(-1)!.url.searchParams;
  assert.deepEqual([outros.getAll("user_id"), outros.get("accepted_at"), outros.get("tenant_id")], [["not.is.null", `neq.${DONO}`], "not.is.null", `in.(${LOJA},${OUTRA_LOJA})`]);
});

test("DELETE por um admin da Girumo no lugar da pessoa: recusado, e nada muda; a marca forjada pela pessoa não esconde o acesso dela", async () => {
  const { SESSION_COOKIE, signSession } = await import("@/lib/auth");
  const comCookie = async (cookie: string) => {
    const pedido = apagar(cookie);
    pedido.headers.delete("authorization");
    return rota.DELETE(pedido);
  };
  const recusa = await comCookie(`${SESSION_COOKIE}=${await signSession(DONO, { impersonatedBy: "o-admin", tenantId: LOJA })}`);
  assert.equal(recusa.status, 403);
  assert.match(((await recusa.json()) as { error: string }).error, /Voltar ao Admin/);
  assert.deepEqual(pedidos.filter((p) => p.metodo !== "GET"), []);

  assert.equal((await comCookie(`${SESSION_COOKIE}=${await signSession(DONO)}; dz_impersonate=forjado`)).status, 200);
  assert.equal(JSON.parse(pedidos.find((p) => p.caminho === GUARDA_ACESSOS)!.corpo).p_ip, "203.0.113.7");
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

test("DELETE de um dos donos: com outro dono na loja, ela continua ativa, pagando e postando", async () => {
  comOutroDono = [LOJA];
  assert.equal((await rota.DELETE(apagar())).status, 200);
  assert.deepEqual(pedidos.filter((p) => p.metodo !== "GET").map((p) => `${p.metodo} ${p.caminho}`), [`POST ${GUARDA_ACESSOS}`, `DELETE ${APAGA_LOGIN}`]);
});
