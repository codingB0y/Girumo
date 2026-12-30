import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import { soAsPedidas } from "@/test/postgrest-filtrante";

import type { GET as CodeGet } from "../jornada/codigo/[codigo]/route";
import type { POST as OriginPost } from "./[id]/origem/route";
import type { GET as SalesGet, POST as SalesPost } from "./route";

/**
 * A origem da venda de ponta a ponta: handlers reais, guard real e cliente real do Supabase contra um GoTrue e um
 * PostgREST de mentira que filtra de verdade (um filtro de loja esquecido aparece no resultado). Cada teste usa lojas
 * novas: o cache da liberação e os baldes de rate limit são do processo.
 */

type Row = Record<string, unknown>;
type Seen = { method: string; url: URL; body: unknown };
type Reply = { status: number; body?: unknown; contentRange?: string };

const USERS: Record<string, { id: string; tenant: string; role: string }> = {};
const db: Record<string, Row[]> = {};
const seen: Seen[] = [];
let quebrada: string | null = null;

const table = (name: string): Row[] => (db[name] ??= []);

function valor(texto: string): string {
  return texto.replace(/^"|"$/g, "");
}

function passa(row: Row, column: string, expression: string): boolean {
  const [op, ...rest] = expression.split(".");
  const raw = rest.join(".");
  const atual = row[column] ?? null;
  if (op === "not") return !passa(row, column, raw);
  if (op === "is") return raw === "null" ? atual === null : String(atual) === raw;
  if (op === "in") return atual !== null && raw.slice(1, -1).split(",").map(valor).includes(String(atual));
  if (atual === null) return false;
  if (op === "eq") return String(atual) === raw;
  if (op === "neq") return String(atual) !== raw;
  if (op === "gt") return String(atual) > raw;
  if (op === "gte") return String(atual) >= raw;
  if (op === "lt") return String(atual) < raw;
  if (op === "lte") return String(atual) <= raw;
  throw new Error(`operador sem suporte no falso: ${op}`);
}

function filtrar(rows: Row[], url: URL): Row[] {
  let out = rows.filter((row) =>
    [...url.searchParams].every(([column, expression]) => {
      if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(column)) return true;
      if (column !== "or") return passa(row, column, expression);
      return expression.slice(1, -1).split(",").some((parte) => {
        const [c, ...e] = parte.split(".");
        return passa(row, c, e.join("."));
      });
    }),
  );
  const order = url.searchParams.get("order");
  if (order) {
    const keys = order.split(",").map((parte) => parte.split("."));
    out = [...out].sort((a, b) => {
      for (const [column, dir] of keys) {
        const diff = String(a[column] ?? "").localeCompare(String(b[column] ?? ""));
        if (diff !== 0) return dir === "desc" ? -diff : diff;
      }
      return 0;
    });
  }
  const limit = url.searchParams.get("limit");
  return limit ? out.slice(0, Number(limit)) : out;
}

function rpc(name: string, body: Record<string, unknown>): Reply {
  const tenant = (body.p_tenant ?? body.p_tenant_id) as string;
  if (name === "create_order_with_items") {
    const order = {
      id: randomUUID(), tenant_id: tenant, phone: body.p_phone, lead_id: body.p_lead_id, group_name: body.p_group_name,
      campaign_id: null, value: 59.9, created_at: new Date().toISOString(), created_by: body.p_created_by, source: "manual",
      order_items: [],
    };
    table("orders").push(order);
    return { status: 200, body: order };
  }
  if (name === "upsert_lead") {
    const lead = { id: randomUUID(), tenant_id: body.target_tenant_id, phone: body.target_phone, name: body.target_name };
    table("leads").push(lead);
    return { status: 200, body: lead };
  }
  if (name === "journey_sale_upsert") {
    const venda = body.p_venda as Row;
    let row = table("journey_sales").find((r) => r.tenant_id === tenant && r.order_id === venda.order_id);
    if (!row) {
      if (venda.status === undefined) return { status: 200, body: null };
      row = {
        id: randomUUID(), tenant_id: tenant, person_id: null, forgotten_at: null, declared: null, visitor_id: null,
        visitor_via: null, first_purchase: null, credited_at: null, bling_order_id: null, yampi_order_id: null,
        updated_at: new Date().toISOString(),
      };
      table("journey_sales").push(row);
    }
    for (const [key, v] of Object.entries(venda)) if (v !== null && v !== undefined) row[key] = v;
    row.credited_at = null;
    return { status: 200, body: row.id };
  }
  if (name === "journey_identify") return { status: 200, body: randomUUID() };
  if (name === "journey_sales_in_group") return { status: 200, body: [] };
  if (name === "journey_credit_save") {
    const creditos = body.p_creditos as { sale_id: string; credits: Row[] }[];
    for (const c of creditos) {
      db.journey_sale_credits = table("journey_sale_credits").filter((r) => r.sale_id !== c.sale_id);
      db.journey_sale_credits.push(...c.credits.map((x) => ({ ...x, sale_id: c.sale_id, tenant_id: tenant })));
    }
    return { status: 200, body: creditos.length };
  }
  return { status: 500, body: { message: `rpc sem falso: ${name}` } };
}

function answer(req: IncomingMessage, request: Seen): Reply {
  const path = request.url.pathname;
  if (path === "/auth/v1/user") {
    const token = String(req.headers.authorization ?? "").replace(/^Bearer /i, "");
    const user = USERS[token];
    return user
      ? { status: 200, body: { id: user.id, email: "pessoa@loja.test", aud: "authenticated", role: "authenticated" } }
      : { status: 401, body: { message: "invalid JWT" } };
  }
  if (path === "/rest/v1/memberships") {
    const userId = request.url.searchParams.get("user_id")?.replace(/^eq\./, "");
    const user = Object.values(USERS).find((candidate) => candidate.id === userId);
    return { status: 200, body: user ? [{ tenant_id: user.tenant, role: user.role, modules: [] }] : [] };
  }
  seen.push(request);
  if (path.startsWith("/rest/v1/rpc/")) return rpc(path.slice("/rest/v1/rpc/".length), request.body as Record<string, unknown>);
  const name = path.slice("/rest/v1/".length);
  if (name === quebrada) return { status: 500, body: { code: "XX000", message: "segredo-do-banco" } };
  const rows = filtrar(table(name), request.url);
  if (request.method === "PATCH") for (const row of rows) Object.assign(row, request.body as Row);
  if (request.method === "POST") return { status: 201, body: [] };
  return { status: 200, body: soAsPedidas(rows, request.url), contentRange: `*/${rows.length}` };
}

const server = createServer((req, res) => {
  let text = "";
  req.on("data", (chunk) => (text += chunk));
  req.on("end", () => {
    const request: Seen = {
      method: req.method ?? "",
      url: new URL(req.url ?? "/", "http://supabase.falso"),
      body: text ? JSON.parse(text) : undefined,
    };
    const { status, body, contentRange } = answer(req, request);
    const single = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
    const payload = single && Array.isArray(body) ? body[0] : body;
    if (contentRange) res.setHeader("Content-Range", contentRange);
    if (payload !== undefined) res.setHeader("Content-Type", "application/json");
    res.statusCode = status;
    res.end(payload === undefined || req.method === "HEAD" ? undefined : JSON.stringify(payload));
  });
});

let codeGet: typeof CodeGet;
let originPost: typeof OriginPost;
let salesGet: typeof SalesGet;
let salesPost: typeof SalesPost;

before(async () => {
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const { port } = server.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.SUPABASE_ANON_KEY = "chave-anon-do-gotrue-falso";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  ({ GET: codeGet } = await import("../jornada/codigo/[codigo]/route"));
  ({ POST: originPost } = await import("./[id]/origem/route"));
  ({ GET: salesGet, POST: salesPost } = await import("./route"));
});

after(() => {
  server.close();
});

beforeEach(() => {
  seen.length = 0;
  quebrada = null;
  for (const name of Object.keys(db)) delete db[name];
});

type Loja = { id: string; vendedora: string; dono: string; operador: string; vendedoraId: string };

function loja(ligada = true): Loja {
  const id = randomUUID();
  const pessoa = (role: string) => {
    const token = `token-${randomUUID()}`;
    USERS[token] = { id: randomUUID(), tenant: id, role };
    return token;
  };
  const vendedora = pessoa("seller");
  table("tenant_settings").push({ tenant_id: id, journey_enabled: ligada });
  table("journey_sites").push({
    tenant_id: id, site_key: "gs_0000000000000000", allowed_domains: [], checkout_hosts: [], consent: {},
    own_keys: ["1133334444"], window_days: 90, custom_funnels: [], muted_alerts: {},
  });
  return { id, vendedora, dono: pessoa("owner"), operador: pessoa("operator"), vendedoraId: USERS[vendedora].id };
}

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

function pedido(l: Loja, extra: Row = {}): string {
  const id = randomUUID();
  table("orders").push({
    id, tenant_id: l.id, source: "manual", created_by: l.vendedoraId, created_at: hoursAgo(1), value: 59.9,
    phone: "5511900000000", lead_id: null, order_items: [], ...extra,
  });
  return id;
}

/** Um navegador com uma visita por canal informado, da mais nova para a mais antiga. */
function visitante(l: Loja, chave: string, canais: (string | null)[] = ["Instagram"], extra: Row = {}) {
  const id = randomUUID();
  table("journey_visitors").push({
    id, tenant_id: l.id, visitor_key: chave.padEnd(26, "0"), code: chave.slice(0, 5).toUpperCase(), person_id: null,
    first_seen_at: hoursAgo(100), last_seen_at: hoursAgo(2), ...extra,
  });
  canais.forEach((canal, i) =>
    table("journey_visits").push({
      id: randomUUID(), tenant_id: l.id, visitor_id: id, visit_key: randomUUID(), person_id: null, person_via: null,
      started_at: hoursAgo(3 + i * 24), last_at: hoursAgo(2 + i * 24), whatsapp_at: null,
      kind: canal === null ? null : "organico", channel: canal, campaign: canal ? "verao" : null, adset: null, ad: null,
      ad_id: null, keyword: null, landing_host: "lojaexemplo.test", landing_path: "/saia",
      products: Array.from({ length: 12 }, (_, n) => `Peça ${n}`), pages: ["lojaexemplo.test/saia"],
      did: ["pagina", "produto", "clique", "whatsapp", "form_inicio"],
      phone: "5511911111111", city: "Cidade Secreta", fbclid: "clique-secreto",
    }),
  );
  return id;
}

function call(method: string, path: string, token: string, body?: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const ver = (codigo: string, token: string) =>
  codeGet(call("GET", `/api/jornada/codigo/${encodeURIComponent(codigo)}`, token), { params: Promise.resolve({ codigo }) });
const marcar = (id: string, token: string, body: unknown) =>
  originPost(call("POST", `/api/vendas/${id}/origem`, token, body), { params: Promise.resolve({ id }) });
const registrar = (token: string, extra: Row) =>
  salesPost(call("POST", "/api/vendas", token, {
    telefone: "11900000000", nome: "Cliente Exemplo", itens: [{ nome: "Saia", quantidade: 1, valorUnitario: "59,90" }], ...extra,
  }));

const sale = (orderId: string) => table("journey_sales").find((r) => r.order_id === orderId);
const writes = () => seen.filter((r) => r.method !== "GET" && r.method !== "HEAD");
const NAO_ACHEI = { error: "Não achei esse código." };
const SEM_TENANT = ["/rest/v1/tenant_settings"];

function sempreNaLoja(l: Loja) {
  for (const r of seen) {
    if (r.url.pathname.startsWith("/rest/v1/rpc/") || r.method === "POST" || SEM_TENANT.includes(r.url.pathname)) continue;
    assert.equal(r.url.searchParams.get("tenant_id"), `eq.${l.id}`, r.url.pathname);
  }
}

test("ver o código: vendedora, dono e operador; só a origem, sem telefone, nome, id ou gasto", async () => {
  const l = loja();
  visitante(l, "7k3f2", ["Instagram", null, "Google"]);

  for (const token of [l.vendedora, l.dono, l.operador]) {
    const res = await ver("7K3F2", token);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    const text = await res.text();
    const body = JSON.parse(text);
    assert.deepEqual(Object.keys(body).sort(), ["antes", "ultima"]);
    assert.deepEqual(body.ultima, {
      quando: body.ultima.quando, pagina: "lojaexemplo.test/saia", tipo: "organico", canal: "Instagram",
      anuncio: null, produtos: Array.from({ length: 10 }, (_, n) => `Peça ${n}`), acoes: ["produto", "whatsapp"], deGrupo: false,
    });
    assert.deepEqual(body.antes, { quando: body.antes.quando, canal: "Direto", tipo: "direto", deGrupo: false });
    for (const proibido of ["5511911111111", "Cidade Secreta", "clique-secreto", "59.9", "visitor", "person", "utm_"]) {
      assert.ok(!text.includes(proibido), proibido);
    }
  }
  sempreNaLoja(l);
  assert.equal(writes().length, 0);
});

test("ver o código de quem abriu o link no WhatsApp: é de grupo só quando a marca do link diz", async () => {
  const l = loja();
  const gid = visitante(l, "7k3f2", ["WhatsApp", "WhatsApp"]);
  const [conversa, grupo] = table("journey_visits").filter((v) => v.visitor_id === gid);
  Object.assign(conversa, { kind: "grupo", utm_source: "wa", utm_medium: null });
  Object.assign(grupo, { kind: "grupo", utm_source: "grupo-ofertas", utm_medium: null });

  const primeiro = await (await ver("7K3F2", l.vendedora)).json();
  assert.deepEqual([primeiro.ultima.tipo, primeiro.ultima.deGrupo, primeiro.antes.deGrupo], ["grupo", false, true]);

  Object.assign(conversa, { utm_source: "whatsapp", utm_medium: "grupo" });
  Object.assign(grupo, { kind: "pago", utm_source: "grupo-ofertas", utm_medium: "paid" });
  const segundo = await (await ver("7K3F2", l.vendedora)).json();
  assert.deepEqual([segundo.ultima.deGrupo, segundo.antes.deGrupo], [true, false]);
  sempreNaLoja(l);
});

test("código digitado com O no lugar de zero acha; visita de outra pessoa fica de fora", async () => {
  const l = loja();
  const id = visitante(l, "70k2f", ["Instagram"]);
  table("journey_visits").push({
    tenant_id: l.id, visitor_id: id, person_id: randomUUID(), started_at: hoursAgo(1), last_at: hoursAgo(50 * 24),
    whatsapp_at: null, kind: "pago", channel: "De outra pessoa", products: [], pages: [], did: [],
  });

  const res = await ver("7OK2F", l.vendedora);

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ultima.canal, "Instagram");
  assert.equal(body.antes, null);
});

test("código de outra loja responde igual a código inexistente e a código torto", async () => {
  const l = loja();
  visitante(loja(), "7k3f2");

  for (const codigo of ["7K3F2", "9Z9Z9", "xx"]) {
    const res = await ver(codigo, l.vendedora);
    assert.equal(res.status, 404, codigo);
    assert.deepEqual(await res.json(), NAO_ACHEI, codigo);
  }
  sempreNaLoja(l);
});

test("loja sem a Jornada: nada de código, origem ou rastro", async () => {
  const l = loja(false);
  visitante(l, "7k3f2");
  const id = pedido(l);

  const got = await ver("7K3F2", l.dono);
  assert.equal(got.status, 404);
  assert.deepEqual(await got.json(), { error: "Não encontrado." });
  const posted = await marcar(id, l.dono, { declarada: "google" });
  assert.equal(posted.status, 404);
  const sold = await registrar(l.vendedora, { codigo: "7K3F2" });
  // A venda não se perde: o código é ignorado.
  assert.equal(sold.status, 201);
  assert.equal("codigo" in (await sold.json()), false);
  assert.equal(seen.some((r) => r.url.pathname.includes("journey_")), false);

  const list = await (await salesGet(call("GET", "/api/vendas", l.vendedora))).json();
  assert.equal("jornada" in list, false);
  assert.equal("rastro" in list.vendas[0], false);
});

test("liberação ilegível vale como desligada, e a lista sai como hoje", async () => {
  const l = loja();
  pedido(l);
  quebrada = "tenant_settings";
  const log = mock.method(console, "error", () => {});
  try {
    assert.equal((await ver("7K3F2", l.dono)).status, 404);
    const list = await salesGet(call("GET", "/api/vendas", l.vendedora));
    assert.equal(list.status, 200);
    assert.equal("jornada" in (await list.json()), false);
  } finally {
    log.mock.restore();
  }
});

test("20 buscas por minuto por pessoa, 60 por loja, no mesmo balde do POST", async () => {
  const l = loja();
  const id = pedido(l);
  for (let i = 0; i < 20; i += 1) assert.equal((await ver("9Z9Z9", l.vendedora)).status, 404, `busca ${i}`);
  const frase = { error: "Muitas buscas de código. Espere um minuto e tente de novo." };
  const got = await ver("9Z9Z9", l.vendedora);
  assert.equal(got.status, 429);
  assert.deepEqual(await got.json(), frase);
  const posted = await marcar(id, l.vendedora, { codigo: "9Z9Z9" });
  assert.equal(posted.status, 429);
  assert.deepEqual(await posted.json(), frase);
  // Marcar o que a cliente contou não é busca de código.
  assert.equal((await marcar(id, l.vendedora, { declarada: "google" })).status, 200);

  for (let i = 0; i < 20; i += 1) assert.equal((await ver("9Z9Z9", l.dono)).status, 404);
  for (let i = 0; i < 20; i += 1) assert.equal((await ver("9Z9Z9", l.operador)).status, 404);
  const outro = `token-${randomUUID()}`;
  USERS[outro] = { id: randomUUID(), tenant: l.id, role: "seller" };
  assert.equal((await ver("9Z9Z9", outro)).status, 429, "61ª da loja");
});

test("vendedora liga o código na própria venda: linha criada, quem marcou, pessoa e texto", async () => {
  const l = loja();
  const visitanteId = visitante(l, "7k3f2");
  // Oito dígitos iguais no fim são telefone de enfeite, que não identifica ninguém.
  const id = pedido(l, { phone: "5511912345678" });

  const res = await marcar(id, l.vendedora, { codigo: "(CAT·7k3f2)" });

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, rastro: { texto: "Veio de Instagram", declarada: null, podeMarcar: true } });
  const row = sale(id);
  assert.equal(row?.visitor_id, visitanteId);
  assert.equal(row?.visitor_via, "codigo");
  assert.equal(row?.declared_by, l.vendedoraId);
  assert.ok(row?.declared_at);
  assert.equal(row?.declared, null);
  const identified = seen.filter((r) => r.url.pathname === "/rest/v1/rpc/journey_identify").map((r) => r.body as Row);
  assert.equal(identified.at(-1)?.p_via, "codigo");
  assert.equal(identified.at(-1)?.p_visitante, "7k3f2".padEnd(26, "0"));
  assert.deepEqual(identified.at(-1)?.p_chaves, [{ tipo: "telefone", valor: "1112345678" }]);
  sempreNaLoja(l);
});

test("visitante que já é de uma pessoa nunca é identificado; telefone da loja também não", async () => {
  const l = loja();
  visitante(l, "7k3f2", ["Instagram"], { person_id: randomUUID() });
  visitante(l, "8m4g3", ["Google"]);
  const byVisitor = () =>
    seen.filter((r) => r.url.pathname === "/rest/v1/rpc/journey_identify" && (r.body as Row).p_visitante !== null);

  assert.equal((await marcar(pedido(l, { phone: "5511912345678" }), l.dono, { codigo: "7K3F2" })).status, 200);
  assert.equal((await marcar(pedido(l, { phone: "551133334444" }), l.dono, { codigo: "8M4G3" })).status, 200);
  assert.equal(byVisitor().length, 0);
});

test("vendedora não marca venda de outra pessoa, do Bling, de outra loja nem depois de 24h", async () => {
  const l = loja();
  visitante(l, "7k3f2");
  const outra = loja();
  const casos: Array<[string, number, string]> = [
    [pedido(l, { created_by: USERS[l.dono].id }), 404, "Venda não encontrada."],
    [pedido(l, { source: "bling", created_by: null }), 404, "Venda não encontrada."],
    [pedido(outra), 404, "Venda não encontrada."],
    ["123", 404, "Venda não encontrada."],
    [pedido(l, { created_at: hoursAgo(25) }), 403, "Passou de 24 horas: só o dono da loja corrige."],
  ];
  for (const [id, status, error] of casos) {
    for (const body of [{ codigo: "7K3F2" }, { declarada: "google" }]) {
      const res = await marcar(id, l.vendedora, body);
      assert.equal(res.status, status, error);
      assert.deepEqual(await res.json(), { error });
    }
  }
  assert.equal(writes().length, 0);
});

test("dono e operador marcam qualquer venda da loja, também a do Bling e antiga; outra loja não", async () => {
  const l = loja();
  const antiga = pedido(l, { created_at: hoursAgo(24 * 40) });
  const doBling = pedido(l, { source: "bling", created_by: null });
  for (const [token, id] of [[l.dono, antiga], [l.operador, doBling]] as const) {
    const res = await marcar(id, token, { declarada: "indicacao" });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      ok: true, rastro: { texto: "Contada pela cliente: Indicação", declarada: "indicacao", podeMarcar: true },
    });
    assert.equal(sale(id)?.declared, "indicacao");
    assert.equal(sale(id)?.declared_by, USERS[token].id);
  }
  assert.equal((await marcar(pedido(loja()), l.dono, { declarada: "google" })).status, 404);
});

test("venda do Bling com pedido no Bling: a linha nasce com o id do Bling", async () => {
  const l = loja();
  const id = pedido(l, { source: "bling", created_by: null });
  table("bling_orders").push({
    tenant_id: l.id, bling_order_id: 77, order_id: id, kind: "venda", situacao_id: null, order_date: null, total: 59.9,
    bling_contact_id: null, first_seen_at: hoursAgo(1), sale_at: hoursAgo(1), updated_at: hoursAgo(1),
  });

  assert.equal((await marcar(id, l.dono, { declarada: "google" })).status, 200);

  const [upsert] = seen.filter((r) => r.url.pathname === "/rest/v1/rpc/journey_sale_upsert").map((r) => (r.body as { p_venda: Row }).p_venda);
  assert.equal(upsert.bling_order_id, 77);
  assert.equal(upsert.order_id, id);
});

test("corpo com os dois campos, nenhum ou a mais → 400, sem ir ao banco da venda", async () => {
  const l = loja();
  const id = pedido(l);
  const bodies = [
    { codigo: "7K3F2", declarada: "google" }, {}, { declarada: "radio" }, { codigo: "x".repeat(41) },
    { codigo: "7K3F2", extra: 1 }, null,
  ];
  for (const body of bodies) {
    const res = await marcar(id, l.dono, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.deepEqual(await res.json(), { error: "Dados inválidos. Recarregue a página e tente de novo." });
  }
  assert.equal(seen.some((r) => r.url.pathname === "/rest/v1/orders"), false);
});

test("código desconhecido ou de outra loja → 404 e nada é escrito", async () => {
  const l = loja();
  visitante(loja(), "7k3f2");
  const id = pedido(l);
  for (const codigo of ["7K3F2", "9Z9Z9", "zz"]) {
    const res = await marcar(id, l.vendedora, { codigo });
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), NAO_ACHEI);
  }
  assert.equal(writes().length, 0);
});

test("visita depois do dia da venda não serve de origem", async () => {
  const l = loja();
  visitante(l, "7k3f2");
  const res = await marcar(pedido(l, { created_at: hoursAgo(24 * 10) }), l.dono, { codigo: "7K3F2" });
  assert.equal(res.status, 409);
  assert.equal(writes().length, 0);
});

test("visita de depois da compra, no mesmo dia, não serve de origem: vale a hora da venda ou a do pagamento, a que vier antes", async () => {
  const l = loja();
  // A visita começou há 3 horas.
  visitante(l, "7k3f2");
  const paga = (paid_at: string | null) => {
    const id = pedido(l, { source: "bling", created_by: null, created_at: hoursAgo(1) });
    table("journey_sales").push({ id: randomUUID(), tenant_id: l.id, order_id: id, person_id: null, forgotten_at: null, paid_at });
    return id;
  };
  for (const id of [pedido(l, { created_at: hoursAgo(5) }), paga(hoursAgo(4))]) {
    const res = await marcar(id, l.dono, { codigo: "7K3F2" });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: "Essa visita é de depois da venda: não foi ela que trouxe essa compra." });
  }
  assert.equal(writes().length, 0);
  // Paga depois da visita, ou sem a hora do pagamento: liga.
  for (const id of [paga(hoursAgo(2)), paga(null)]) assert.equal((await marcar(id, l.dono, { codigo: "7K3F2" })).status, 200);
  sempreNaLoja(l);
});

test("venda que só tem o dia (12:00 em ponto de São Paulo) aceita a visita da noite desse dia, e não a do dia seguinte", async () => {
  const l = loja();
  const dia = (n: number) => new Date(Date.now() - n * 24 * 3_600_000 - 3 * 3_600_000).toISOString().slice(0, 10);
  const as = (d: string, hora: string) => new Date(`${d}T${hora}-03:00`).toISOString();
  const id = visitante(l, "7k3f2");
  for (const v of table("journey_visits")) if (v.visitor_id === id) Object.assign(v, { started_at: as(dia(2), "20:00:00"), last_at: as(dia(2), "20:10:00") });

  assert.equal((await marcar(pedido(l, { created_at: as(dia(3), "12:00:00") }), l.dono, { codigo: "7K3F2" })).status, 409);
  assert.equal(writes().length, 0);
  assert.equal((await marcar(pedido(l, { created_at: as(dia(2), "12:00:00") }), l.dono, { codigo: "7K3F2" })).status, 200);
});

test("código de outro cadastro não vira \"ligado\": 409 e nada é escrito na venda", async () => {
  const l = loja();
  const id = visitante(l, "7k3f2");
  const outra = randomUUID();
  for (const v of table("journey_visits")) if (v.visitor_id === id) v.person_id = outra;
  for (const v of table("journey_visitors")) if (v.id === id) v.person_id = outra;
  const venda = pedido(l);
  table("journey_sales").push({ id: randomUUID(), tenant_id: l.id, order_id: venda, person_id: randomUUID(), forgotten_at: null });

  const res = await marcar(venda, l.dono, { codigo: "7K3F2" });

  assert.equal(res.status, 409);
  assert.equal(writes().length, 0);
});

test("dono e operador veem as vendas das vendedoras; vendedora só as dela", async () => {
  const l = loja();
  const dela = pedido(l);
  const daColega = pedido(l, { created_by: randomUUID() });
  const ids = async (token: string) =>
    ((await (await salesGet(call("GET", "/api/vendas", token))).json()).vendas as { id: string }[]).map((v) => v.id).sort();

  assert.deepEqual(await ids(l.dono), [dela, daColega].sort());
  assert.deepEqual(await ids(l.operador), [dela, daColega].sort());
  assert.deepEqual(await ids(l.vendedora), [dela]);
});

test("telefone escrito no nome do anúncio não chega a quem vende", async () => {
  const l = loja();
  const id = visitante(l, "7k3f2");
  for (const v of table("journey_visits")) if (v.visitor_id === id) Object.assign(v, { ad: "Pix 11 90000-0000", channel: "a@b.com" });

  const text = await (await ver("7K3F2", l.vendedora)).text();

  assert.ok(!text.includes("90000"), text);
  assert.ok(!text.includes("a@b.com"), text);
});

test("venda do Bling sem pessoa: liga o código sem identificar ninguém pelo telefone do pedido", async () => {
  const l = loja();
  visitante(l, "7k3f2");
  const venda = pedido(l, { source: "bling", created_by: null, phone: "5511912345678" });
  // A linha que o cron já gravou sem dona: contato esquecido ou consumidor final.
  table("journey_sales").push({ id: randomUUID(), tenant_id: l.id, order_id: venda, person_id: null, forgotten_at: null });
  const res = await marcar(venda, l.dono, { codigo: "7K3F2" });

  assert.equal(res.status, 200);
  const comVisitante = seen.filter((r) => r.url.pathname === "/rest/v1/rpc/journey_identify" && (r.body as Row).p_visitante !== null);
  assert.equal(comVisitante.length, 0);
});

test("cliente esquecida → 409 e nada é escrito", async () => {
  const l = loja();
  visitante(l, "7k3f2");
  const id = pedido(l);
  table("journey_sales").push({ id: randomUUID(), tenant_id: l.id, order_id: id, person_id: null, forgotten_at: hoursAgo(1) });
  const doBling = pedido(l, { source: "bling", created_by: null });
  table("bling_orders").push({ tenant_id: l.id, bling_order_id: 88, order_id: doBling });
  table("journey_sales").push({ id: randomUUID(), tenant_id: l.id, order_id: null, bling_order_id: 88, forgotten_at: hoursAgo(1) });

  for (const alvo of [id, doBling]) {
    for (const body of [{ codigo: "7K3F2" }, { declarada: "google" }]) {
      const res = await marcar(alvo, l.dono, body);
      assert.equal(res.status, 409);
    }
  }
  assert.equal(writes().length, 0);
});

test("registrar venda com código: ligado ou não achei, e a venda nunca se perde", async () => {
  const l = loja();
  visitante(l, "7k3f2");

  const ok = await registrar(l.vendedora, { codigo: "7K3F2" });
  assert.equal(ok.status, 201);
  const okBody = await ok.json();
  assert.equal(okBody.codigo, "ligado");
  assert.ok(sale(okBody.id)?.visitor_id);

  const missing = await (await registrar(l.vendedora, { codigo: "9Z9Z9" })).json();
  assert.equal(missing.codigo, "nao_achei");

  const sem = await (await registrar(l.vendedora, {})).json();
  assert.equal("codigo" in sem, false);

  quebrada = "journey_visitors";
  const log = mock.method(console, "error", () => {});
  try {
    const broken = await registrar(l.vendedora, { codigo: "7K3F2" });
    assert.equal(broken.status, 201);
    assert.equal((await broken.json()).codigo, "nao_ligado");
    const logged = JSON.stringify(log.mock.calls.map((c) => c.arguments.map(String)));
    assert.ok(log.mock.calls.length > 0);
    for (const proibido of ["7K3F2", "11900000000", "segredo-do-banco"]) assert.ok(!logged.includes(proibido), proibido);
  } finally {
    log.mock.restore();
  }
  assert.equal(table("orders").length, 4);
});

test("a lista traz o rastro de cada venda, com quem pode marcar", async () => {
  const l = loja();
  const credito = (orderId: string, extra: Row, saleExtra: Row = {}) => {
    const id = randomUUID();
    table("journey_sales").push({ id, tenant_id: l.id, order_id: orderId, declared: null, forgotten_at: null, ...saleExtra });
    table("journey_sale_credits").push({ tenant_id: l.id, sale_id: id, model: "ultimo", ad: null, kind: "organico", ...extra });
  };
  const anuncio = pedido(l, { created_at: hoursAgo(1) });
  credito(anuncio, { via: "visita", channel: "Meta", ad: "Saia de linho", kind: "pago" });
  const recompra = pedido(l, { created_at: hoursAgo(2) });
  credito(recompra, { via: "recompra", channel: "Instagram" });
  const antiga = pedido(l, { created_at: hoursAgo(2) });
  credito(antiga, { via: "recompra", channel: "Já era cliente", kind: "indefinido" });
  const grupo = pedido(l, { created_at: hoursAgo(3) });
  credito(grupo, { via: "grupo", channel: "WhatsApp", kind: "grupo" });
  const nenhuma = pedido(l, { created_at: hoursAgo(4) });
  credito(nenhuma, { via: "nenhuma", channel: null, kind: null });
  const semLinha = pedido(l, { created_at: hoursAgo(30) });
  const doBling = pedido(l, { source: "bling", created_by: null, created_at: hoursAgo(5) });

  const dono = await (await salesGet(call("GET", "/api/vendas", l.operador))).json();
  const vendedora = await (await salesGet(call("GET", "/api/vendas", l.vendedora))).json();

  assert.equal(vendedora.jornada, true);
  const porId = Object.fromEntries(vendedora.vendas.map((v: { id: string; rastro: unknown }) => [v.id, v.rastro]));
  const nada = { texto: null, declarada: null, podeMarcar: true };
  assert.deepEqual(porId[anuncio], { ...nada, texto: "Veio do anúncio “Saia de linho” (Meta)" });
  assert.deepEqual(porId[recompra], { ...nada, texto: "Recompra: veio de Instagram" });
  assert.deepEqual(porId[antiga], { ...nada, texto: "Recompra: já era cliente" });
  assert.deepEqual(porId[grupo], { ...nada, texto: "Veio de um grupo do WhatsApp" });
  assert.deepEqual(porId[nenhuma], nada);
  assert.equal(porId[doBling], undefined);
  // Perto da virada do mês a venda de 30h atrás cai no mês anterior.
  if (porId[semLinha]) assert.deepEqual(porId[semLinha], { ...nada, podeMarcar: false });
  assert.deepEqual(dono.vendas.find((v: { id: string }) => v.id === doBling)?.rastro, nada);
  sempreNaLoja(l);
});

test("a lista só fala em grupo pela lista de membros ou pela marca do link", async () => {
  const l = loja();
  const esperado = new Map<string, string>();
  const venda = (texto: string, credito: Row, marca: Row | null = null, dona = l.id) => {
    const id = pedido(l, { created_at: hoursAgo(1) });
    const [saleId, visitId] = [randomUUID(), marca && randomUUID()];
    if (marca) table("journey_visits").push({ id: visitId, tenant_id: dona, utm_source: null, utm_medium: null, ...marca });
    table("journey_sales").push({ id: saleId, tenant_id: l.id, order_id: id, declared: null, forgotten_at: null });
    table("journey_sale_credits").push({
      tenant_id: l.id, sale_id: saleId, model: "ultimo", via: "visita", channel: "WhatsApp", kind: "grupo", campaign: null, ad: null,
      visit_id: visitId, landing: "lojaexemplo.test/saia", ...credito,
    });
    esperado.set(id, texto);
    return visitId;
  };
  const membro = { landing: null };
  venda("Veio de um grupo do WhatsApp", { via: "grupo", ...membro });
  venda("Veio de um grupo do WhatsApp", {}, { utm_source: "grupo-ofertas" });
  venda("Veio de um grupo do Facebook", { channel: "Facebook" }, { utm_source: "facebook", utm_medium: "grupo" });
  venda("Veio do WhatsApp", {}, { utm_source: "wa" });
  venda("Veio do WhatsApp", { ad: "post de sexta" }, { utm_source: "whatsapp", utm_medium: "privado" });
  // A visita já saiu do banco: sobra o que o crédito guardou.
  venda("Veio do WhatsApp", {});
  venda("Veio do WhatsApp", {}, { utm_source: "grupo-ofertas" }, loja().id);
  venda("Recompra: veio de um grupo do WhatsApp", { via: "recompra", ...membro });
  venda("Recompra: veio do WhatsApp", { via: "recompra" });
  const deOutroCanal = venda("Veio de Instagram", { channel: "Instagram", kind: "organico" }, { utm_source: "bio" });

  const { vendas } = await (await salesGet(call("GET", "/api/vendas", l.vendedora))).json();

  const lido = new Map(vendas.map((v: { id: string; rastro: { texto: string } }) => [v.id, v.rastro.texto]));
  for (const [id, texto] of esperado) assert.equal(lido.get(id), texto);
  assert.equal(lido.size, esperado.size);
  // Uma leitura das marcas para a lista inteira, e só das visitas em que ela muda a frase.
  const leituras = seen.filter((r) => r.url.pathname === "/rest/v1/journey_visits").map((r) => r.url.searchParams.get("id") ?? "");
  assert.equal(leituras.length, 1);
  assert.ok(!leituras[0].includes(String(deOutroCanal)));
  sempreNaLoja(l);
});

test("falha ao ler o rastro não muda a lista", async () => {
  const l = loja();
  pedido(l);
  quebrada = "journey_sales";
  const log = mock.method(console, "error", () => {});
  try {
    const res = await salesGet(call("GET", "/api/vendas", l.vendedora));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal("jornada" in body, false);
    assert.equal("rastro" in body.vendas[0], false);
  } finally {
    log.mock.restore();
  }
});

// --- Código fixo do anúncio que abre o WhatsApp (W0) ---------------------------------------------

function codigoDeAnuncio(l: Loja, code: string, extra: Row = {}) {
  table("journey_ad_codes").push({
    tenant_id: l.id, code, platform: "meta", campaign: "Inverno", adset: null, ad: "Vídeo (11) 90000-0001", ad_id: "123",
    message: null, created_at: hoursAgo(100), archived_at: null, ...extra,
  });
}

test("prévia do código de anúncio: canal, campanha e nome, também arquivado; de outra loja, igual a inexistente", async () => {
  const l = loja();
  codigoDeAnuncio(l, "9M4P1", { archived_at: hoursAgo(1) });
  codigoDeAnuncio(loja(), "8N5Q2");

  const res = await ver("9M4P1", l.vendedora);
  assert.equal(res.status, 200);
  const corpo = await res.json();
  assert.deepEqual(Object.keys(corpo), ["anuncio"]);
  assert.deepEqual([corpo.anuncio.canal, corpo.anuncio.campanha], ["Meta", "Inverno"]);
  assert.doesNotMatch(corpo.anuncio.nome, /90000/);

  const outra = await ver("8N5Q2", l.vendedora);
  assert.deepEqual([outra.status, await outra.json()], [404, NAO_ACHEI]);
  sempreNaLoja(l);
});

test("ligar o código de anúncio: a venda fica com o anúncio, na lista também", async () => {
  const l = loja();
  codigoDeAnuncio(l, "9M4P1");
  const id = pedido(l);

  const res = await marcar(id, l.vendedora, { codigo: "(9M4P1)" });

  assert.equal(res.status, 200);
  assert.equal(sale(id)!.ad_code, "9M4P1");
  assert.equal(sale(id)!.visitor_id, null);
  const [ultimo] = table("journey_sale_credits").filter((c) => c.model === "ultimo");
  assert.deepEqual([ultimo.via, ultimo.certainty, ultimo.kind, ultimo.channel, ultimo.campaign, ultimo.visit_id],
    ["anuncio", "confirmada", "pago", "Meta", "Inverno", null]);
  const { rastro } = await res.json();
  assert.match(rastro.texto, /^Veio do anúncio “Vídeo/);
  assert.doesNotMatch(rastro.texto, /90000/);
});

test("código de visita depois do de anúncio tira o anúncio; o de anúncio depois da visita não a apaga", async () => {
  const l = loja();
  codigoDeAnuncio(l, "9M4P1");
  const visitanteId = visitante(l, "7k3f2");
  const id = pedido(l);

  assert.equal((await marcar(id, l.dono, { codigo: "9M4P1" })).status, 200);
  assert.equal((await marcar(id, l.dono, { codigo: "7K3F2" })).status, 200);
  assert.deepEqual([sale(id)!.ad_code, sale(id)!.visitor_id], [null, visitanteId]);
  assert.equal(table("journey_sale_credits").find((c) => c.model === "ultimo")!.via, "visita");

  assert.equal((await marcar(id, l.dono, { codigo: "9M4P1" })).status, 200);
  assert.deepEqual([sale(id)!.ad_code, sale(id)!.visitor_id], ["9M4P1", visitanteId]);
  assert.equal(table("journey_sale_credits").find((c) => c.model === "ultimo")!.via, "anuncio");
});

test("venda nova com o código do anúncio sai ligada", async () => {
  const l = loja();
  codigoDeAnuncio(l, "9M4P1");

  const res = await registrar(l.vendedora, { codigo: "9M4P1" });

  assert.equal(res.status, 201);
  assert.equal((await res.json()).codigo, "ligado");
  assert.equal(table("journey_sales")[0].ad_code, "9M4P1");
});

test("navegador com o mesmo código do anúncio (chave vem de fora): vale o anúncio, na prévia e na venda", async () => {
  const l = loja();
  codigoDeAnuncio(l, "9M4P1");
  visitante(l, "9m4p1");
  const id = pedido(l);

  assert.deepEqual(Object.keys(await (await ver("9M4P1", l.vendedora)).json()), ["anuncio"]);
  assert.equal((await marcar(id, l.dono, { codigo: "9M4P1" })).status, 200);
  assert.deepEqual([sale(id)!.ad_code, sale(id)!.visitor_id], ["9M4P1", null]);
});

test("aparelho de duas pessoas: a prévia mostra só a parte que não é de ninguém", async () => {
  const l = loja();
  const gid = visitante(l, "7k3f2", ["Instagram", "Google", "Bing"]);
  const [dela, outra, anonima] = table("journey_visits").filter((v) => v.visitor_id === gid);
  Object.assign(dela, { person_id: randomUUID() });
  Object.assign(outra, { person_id: randomUUID() });
  Object.assign(anonima, { products: ["Peça anônima"], did: ["sacola"] });
  const corpo = await (await ver("7K3F2", l.vendedora)).json();
  assert.equal(corpo.ultima.canal, "Bing");
  assert.deepEqual(corpo.ultima.produtos, ["Peça anônima"]);
  assert.deepEqual(corpo.ultima.acoes, ["sacola"]);
  assert.equal(corpo.antes, null);
  assert.doesNotMatch(JSON.stringify(corpo), /Instagram|Google/);
  sempreNaLoja(l);
});

test("aparelho dividido pela venda e sem nada anônimo: diz que é dividido, sem origem de ninguém", async () => {
  const l = loja();
  const gid = visitante(l, "8m4g3", ["Instagram"], { person_id: randomUUID() });
  table("journey_visits").filter((v) => v.visitor_id === gid).forEach((v) => Object.assign(v, { person_id: randomUUID() }));
  table("journey_sales").push({ id: randomUUID(), tenant_id: l.id, visitor_id: gid, person_id: randomUUID(), forgotten_at: null });
  const res = await ver("8M4G3", l.vendedora);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { aparelhoDividido: true });
  sempreNaLoja(l);
});

test("navegador de quem pediu para ser esquecido: a prévia não mostra nada, como o \"Quem é?\"", async () => {
  const l = loja();
  // O `journey_forget` troca a chave por uma em hexadecimal.
  visitante(l, "abc12", ["Instagram"]);
  const res = await ver("ABC12", l.vendedora);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), NAO_ACHEI);
});
