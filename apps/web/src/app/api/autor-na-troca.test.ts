import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import { noPedido } from "@/test/pedido-do-next";
import { filtrar, type Linha } from "@/test/postgrest-filtrante";

/**
 * Quem fica como autor do que o admin da Girumo faz no lugar da loja: ele, e não a pessoa. As rotas são as de verdade, contra um
 * Supabase e uma Evolution de mentira. O que decide acesso ou identidade continua com a pessoa.
 */

const ADMIN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const DONA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LOJA_DO_ADMIN = "11111111-1111-4111-8111-111111111111";
const LOJA = "22222222-2222-4222-8222-222222222222";
const ID = "33333333-3333-4333-8333-333333333333";
const VENDEDORA = "44444444-4444-4444-8444-444444444444";
const ANTES = "2026-01-01T00:00:00Z";
const HOJE = new Date().toISOString();

const membro = (user_id: string, tenant_id: string): Linha => ({ id: user_id, user_id, tenant_id, role: "owner", modules: [], accepted_at: ANTES, created_at: ANTES });
const INSTANCIA = { id: ID, tenant_id: LOJA, name: "Número 1", phone: "5511999990000", purpose: "grupos", status: "connected", provider: "evolution", provider_instance_id: "gr_1", metadata: {}, created_at: ANTES };
const PEDIDO = { id: ID, tenant_id: LOJA, source: "manual", created_by: DONA, created_at: HOJE, value: 10, phone: "5511999990001", lead_id: null };

const CHAT = {
  id: ID, tenant_id: LOJA, public_id: "gw_abcdefgh12345678", name: "Chat Exemplo", status: "draft", draft: MODELOS[1].roteiro, published_version: null, appearance: {},
  settings: { destino: { tipo: "whatsapp", numero: "+5511900000000" } }, allowed_domains: ["loja-exemplo.com.br"], campaign_id: null, rev: 7, created_at: ANTES, updated_at: ANTES,
};

let tabelas: Record<string, Linha[]> = {};
const inicial = (): Record<string, Linha[]> => ({
  memberships: [membro(ADMIN, LOJA_DO_ADMIN), membro(DONA, LOJA), { ...membro(VENDEDORA, LOJA), role: "seller" }],
  platform_admins: [{ auth_user_id: ADMIN }],
  users: [{ id: "u1", tenant_id: LOJA, auth_user_id: DONA, name: "Pessoa Exemplo", email: "pessoa@exemplo.test" }],
  organizations: [{ id: LOJA, tenant_id: LOJA, name: "Loja Exemplo", status: "active" }],
  plans: [{ id: ID, code: "PERFORMANCE_MAX", name: "G", active: true, limits: {}, features: [] }],
  subscriptions: [{ id: ID, tenant_id: LOJA, plan_id: ID, status: "active", created_at: ANTES, plans: { code: "PERFORMANCE_MAX", limits: {} }, plan: { code: "PERFORMANCE_MAX", limits: {} } }],
  tenant_settings: [{ tenant_id: LOJA, journey_enabled: true, chat_enabled: true, site_enabled: true, meta_ads_enabled: true, whatsapp_api_enabled: true }],
  instances: [INSTANCIA],
  orders: [PEDIDO],
  journey_sales: [{ id: ID, tenant_id: LOJA, order_id: ID, person_id: null, forgotten_at: null, declared: null }],
  journey_sites: [{ tenant_id: LOJA, site_key: "gs_exemplo000000000", allowed_domains: [], checkout_hosts: [], consent: { declarado_em: ANTES, termos_google_em: ANTES }, own_keys: [], window_days: 90, custom_funnels: [], muted_alerts: {} }],
  googleads_connections: [{ tenant_id: LOJA, status: "ativa", refresh_token_enc: "v1.selado", customer_id: "1000000001" }],
  audiences: [{ id: ID, tenant_id: LOJA, preset: "no_grupo", name: "Já está no grupo", rule: { base: "no_grupo", dias: 1 }, use: "fora", active: true, people_count: 1, allowed_count: 1, counted_at: ANTES }],
});
/** Toda escrita, na ordem: tabela ou `rpc/função`. */
let escritas: { onde: string; corpo: Linha }[] = [];
let emails: string[] = [];

const servidor = createServer((req, res) => {
  const partes: Buffer[] = [];
  req.on("data", (p: Buffer) => partes.push(p));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://falso");
    const bruto = Buffer.concat(partes).toString("utf8");
    const responder = (corpo: unknown, status = 200) => {
      const umSo = Array.isArray(corpo) && String(req.headers.accept).includes("vnd.pgrst.object");
      res.writeHead(umSo && corpo.length === 0 ? 406 : status, { "Content-Type": "application/json", "Content-Range": "*/0" });
      res.end(JSON.stringify(umSo ? (corpo[0] ?? { code: "PGRST116", details: "0 rows", message: "nenhuma" }) : corpo));
    };
    const pessoa = (id: string) => ({ id, aud: "authenticated", email: `${id.slice(0, 4)}@loja.test`, app_metadata: {}, user_metadata: {} });
    // O token do teste é o próprio código da pessoa.
    if (url.pathname === "/auth/v1/user") return responder(pessoa(String(req.headers.authorization).replace("Bearer ", "")));
    if (url.pathname.startsWith("/auth/v1/admin/users/")) return responder(pessoa(url.pathname.split("/").at(-1) ?? ""));
    if (url.pathname.startsWith("/group/fetchAllGroups/")) {
      const nos = { id: "5511999990000@s.whatsapp.net", phoneNumber: "5511999990000@s.whatsapp.net", admin: "superadmin" };
      return responder([{ id: "g1@g.us", subject: "Grupo Exemplo", size: 10, participants: [nos] }]);
    }
    if (!url.pathname.startsWith("/rest/v1/")) return responder({});
    const onde = url.pathname.replace("/rest/v1/", "");
    const corpo = bruto ? (JSON.parse(bruto) as unknown) : null;
    if (onde.startsWith("rpc/")) {
      escritas.push({ onde, corpo: corpo as Linha });
      if (onde === "rpc/create_order_with_items") return responder(PEDIDO);
      if (onde === "rpc/chat_publicar") return responder(1);
      return responder(onde === "rpc/record_access" ? null : [], 200);
    }
    const linhas = (tabelas[onde] ??= []);
    if (req.method === "GET" || req.method === "HEAD") return responder(filtrar(linhas, url));
    if (req.method !== "DELETE") for (const linha of [corpo].flat() as Linha[]) escritas.push({ onde, corpo: linha });
    if (req.method === "POST") {
      const novas = ([corpo].flat() as Linha[]).map((l) => ({ id: ID, created_at: HOJE, ...l }));
      linhas.push(...novas);
      return responder(novas, 201);
    }
    responder(filtrar(linhas, url));
  });
});

let auth: typeof import("@/lib/auth");
before(async () => {
  await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  Object.assign(process.env, {
    SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: "service-role-do-falso", SUPABASE_ANON_KEY: "anon-do-falso", HUBFLOW_USE_SUPABASE: "1",
    EVOLUTION_API_URL: base, EVOLUTION_API_KEY: "chave-falsa", NEXT_PUBLIC_APP_URL: "http://girumo.test", RESEND_API_KEY: "re_" + "falsa", BLING_CLIENT_ID: "app-falso", BLING_CLIENT_SECRET: "falso",
    INTEGRATIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  });
  process.env.AUTH_SECRET ??= "segredo-do-teste";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  auth = await import("@/lib/auth");
});
after(() => {
  servidor.closeAllConnections();
  servidor.close();
});
beforeEach(() => {
  tabelas = inicial();
  escritas = [];
  emails = [];
  mock.method(console, "error", () => {});
  mock.method(console, "warn", () => {});
});

type Quem = { nome: string; sessao: string; token?: string; autor: string };
/** Os dois jeitos do painel, na troca e fora dela. */
async function quatroJeitos(): Promise<Quem[]> {
  const troca = await auth.signSession(DONA, { impersonatedBy: ADMIN, tenantId: LOJA });
  const pessoa = await auth.signSession(DONA);
  return [
    { nome: "troca, só o cookie", sessao: troca, autor: ADMIN },
    { nome: "troca, token do admin e cookie", sessao: troca, token: ADMIN, autor: ADMIN },
    { nome: "a pessoa, só o cookie", sessao: pessoa, autor: DONA },
    { nome: "a pessoa, token e cookie", sessao: pessoa, token: DONA, autor: DONA },
  ];
}

function pedido(quem: Quem, metodo: string, caminho: string, corpo?: unknown): Request {
  const headers = new Headers({ cookie: `dz_session=${quem.sessao}` });
  if (quem.token) headers.set("authorization", `Bearer ${quem.token}`);
  const form = corpo instanceof FormData;
  if (!form) headers.set("content-type", "application/json");
  return new Request(`http://girumo.test${caminho}`, { method: metodo, headers, ...(corpo === undefined ? {} : { body: form ? corpo : JSON.stringify(corpo) }) });
}

type Caso = {
  nome: string;
  rota: () => Promise<unknown>;
  metodo: string;
  caminho: string;
  corpo?: () => unknown;
  id?: boolean;
  /** O que falta ou sobra no banco para esta rota. */
  banco?: (t: Record<string, Linha[]>) => void;
  /** As colunas de autoria que ela grava. */
  colunas: [onde: string, coluna: string][];
};
const autores = (onde: string, coluna: string) =>
  escritas.filter((e) => e.onde === onde && coluna.split(".")[0] in e.corpo).map((e) => coluna.split(".").reduce<unknown>((v, c) => (v as Linha)?.[c], e.corpo));

async function chamar(caso: Caso, quem: Quem): Promise<Response> {
  tabelas = inicial();
  caso.banco?.(tabelas);
  escritas = [];
  const rota = (await caso.rota()) as Record<string, (req: Request, props: unknown) => Promise<Response>>;
  const req = pedido(quem, caso.metodo, caso.caminho, caso.corpo?.());
  const { r, depois } = await noPedido(req.headers, () => rota[caso.metodo](req, { params: Promise.resolve({ id: ID }) }));
  await depois();
  return r;
}

const logs: [string, string][] = [["logs", "actor_user_id"]];
const midia = () => {
  const form = new FormData();
  form.set("file", new File([new Uint8Array([1, 2, 3])], "foto.png", { type: "image/png" }));
  return form;
};

const SO_REGISTRA: Caso[] = [
  { nome: "convidar para a equipe", rota: () => import("./members/route"), metodo: "POST", caminho: "/api/members", corpo: () => ({ email: "convidada@exemplo.test", role: "operator" }), colunas: [...logs, ["memberships", "invited_by"]] },
  { nome: "mudar o acesso da vendedora", rota: () => import("./members/route"), metodo: "PATCH", caminho: "/api/members", corpo: () => ({ id: VENDEDORA, modules: [] }), colunas: logs },
  { nome: "remover da equipe", rota: () => import("./members/route"), metodo: "DELETE", caminho: `/api/members?id=${VENDEDORA}`, colunas: logs },
  { nome: "criar o número", rota: () => import("./instances/route"), metodo: "POST", caminho: "/api/instances", corpo: () => ({}), banco: (t) => void (t.instances = []), colunas: logs },
  { nome: "desconectar o número", rota: () => import("./instances/[id]/actions/route"), metodo: "POST", caminho: `/api/instances/${ID}/actions`, corpo: () => ({ action: "disconnect" }), colunas: logs },
  { nome: "sincronizar os grupos", rota: () => import("./groups/sync/route"), metodo: "POST", caminho: "/api/groups/sync", corpo: () => ({}), colunas: logs },
  { nome: "lançar gasto", rota: () => import("./anuncios/gasto/route"), metodo: "POST", caminho: "/api/anuncios/gasto", corpo: () => ({ utm_campaign: "Campanha Exemplo", starts_on: "2026-12-01", ends_on: "2026-12-02", amount: 10 }), colunas: [["ad_spend", "created_by"]] },
  { nome: "criar código de anúncio", rota: () => import("./jornada/codigos-de-anuncio/route"), metodo: "POST", caminho: "/api/jornada/codigos-de-anuncio", corpo: () => ({ plataforma: "meta", campanha: "Campanha Exemplo" }), colunas: [["journey_ad_codes", "created_by"]] },
  { nome: "marcar a origem da venda", rota: () => import("./vendas/[id]/origem/route"), metodo: "POST", caminho: `/api/vendas/${ID}/origem`, corpo: () => ({ declarada: "indicacao" }), colunas: [["journey_sales", "declared_by"]] },
  { nome: "criar chat do site", rota: () => import("./chat-do-site/route"), metodo: "POST", caminho: "/api/chat-do-site", corpo: () => ({ modelo: "simples" }), colunas: [["chat_flows", "created_by"]] },
  { nome: "publicar chat do site", rota: () => import("./chat-do-site/[id]/publicar/route"), metodo: "POST", caminho: `/api/chat-do-site/${ID}/publicar`, corpo: () => ({ rev: 7 }), banco: (t) => void (t.chat_flows = [CHAT]), colunas: [["rpc/chat_publicar", "p_por"]] },
  { nome: "enviar mídia", rota: () => import("./media/route"), metodo: "POST", caminho: "/api/media", corpo: midia, colunas: [["uploads", "created_by"]] },
  { nome: "declarar a lista de clientes", rota: () => import("./jornada/ajustes/route"), metodo: "PATCH", caminho: "/api/jornada/ajustes", corpo: () => ({ aviso: { lista: true, termosDoGoogle: true } }), banco: (t) => void (t.journey_sites[0].consent = {}), colunas: [["journey_sites", "consent.declarado_por"], ["journey_sites", "consent.termos_google_por"]] },
  { nome: "ligar um público", rota: () => import("./jornada/publicos/route"), metodo: "PATCH", caminho: "/api/jornada/publicos", corpo: () => ({ id: ID, plataforma: "google", ligado: true }), colunas: [["audience_syncs", "enabled_by"]] },
];

for (const caso of SO_REGISTRA) {
  test(`${caso.nome}: na troca o autor é o admin; fora dela, a pessoa`, async () => {
    for (const quem of await quatroJeitos()) {
      const res = await chamar(caso, quem);
      assert.ok(res.status < 300, `${quem.nome}: ${res.status} ${await res.clone().text()}`);
      for (const [onde, coluna] of caso.colunas) {
        const vistos = autores(onde, coluna);
        assert.ok(vistos.length > 0, `${quem.nome}: nada gravado em ${onde}.${coluna}: ${JSON.stringify(escritas)}`);
        for (const visto of vistos) assert.equal(visto, quem.autor, `${quem.nome}: ${onde}.${coluna}`);
      }
      assert.doesNotMatch(JSON.stringify(escritas), new RegExp(`${ADMIN.slice(0, 4)}@`), "o e-mail do admin foi gravado");
    }
  });
}

const DA_PESSOA: Caso[] = [
  { nome: "registrar venda", rota: () => import("./vendas/route"), metodo: "POST", caminho: "/api/vendas", corpo: () => ({ telefone: "11999990001", itens: [{ nome: "Item Exemplo", quantidade: 1, valorUnitario: 10 }] }), colunas: [["rpc/create_order_with_items", "p_created_by"]] },
  { nome: "conectar o Bling", rota: () => import("./integracoes/bling/conectar/route"), metodo: "POST", caminho: "/api/integracoes/bling/conectar", colunas: [["bling_oauth_states", "user_id"]] },
  { nome: "o marco do primeiro grupo", rota: () => import("./groups/sync/route"), metodo: "POST", caminho: "/api/groups/sync", corpo: () => ({}), colunas: [["funnel_events", "user_id"]] },
];

for (const caso of DA_PESSOA) {
  test(`${caso.nome}: continua com a pessoa, também na troca`, async () => {
    for (const quem of await quatroJeitos()) {
      const res = await chamar(caso, quem);
      assert.ok(res.status < 300, `${quem.nome}: ${res.status} ${await res.clone().text()}`);
      // O marco do funil sai sem ninguém esperar por ele.
      for (let i = 0; i < 50 && caso.colunas.some(([o, c]) => autores(o, c).length === 0); i++) await new Promise((r) => setTimeout(r, 5));
      for (const [onde, coluna] of caso.colunas) assert.deepEqual(autores(onde, coluna), [DONA], `${quem.nome}: ${onde}.${coluna} ${JSON.stringify(escritas)}`);
    }
  });
}

test("na troca, a pessoa continua sem poder se remover da equipe", async () => {
  const caso: Caso = { nome: "", rota: () => import("./members/route"), metodo: "DELETE", caminho: `/api/members?id=${DONA}`, colunas: [] };
  const [naTroca, , daPessoa] = await quatroJeitos();
  const [a, b] = [await chamar(caso, naTroca), await chamar(caso, daPessoa)];
  assert.ok(a.status >= 400);
  assert.deepEqual([a.status, await a.json()], [b.status, await b.json()]);
});

test("quem prepara o pedido para gravar depois entrega o admin na troca, e a conexão do Google Ads continua com a pessoa", async () => {
  const { lojaDoSite } = await import("@/lib/modelos/painel-api");
  const { lojaDoChatNoPainel } = await import("@/lib/chat/painel-api");
  const { contextoDeQuemConecta } = await import("@/lib/jornada/conversa/rotas");
  const { contextoDoGasto } = await import("@/lib/resultados/contexto-do-gasto");
  const { lojaDoDono } = await import("@/lib/google-ads/rotas");
  const { getRouteTenantContext } = await import("@/lib/route-tenant-context");
  for (const quem of await quatroJeitos()) {
    const em = async <T>(caminho: string, fn: (req: Request) => Promise<T>): Promise<Linha> => {
      const req = pedido(quem, "POST", caminho, {});
      const { r } = await noPedido(req.headers, () => fn(req));
      assert.ok(!(r instanceof Response), `${quem.nome} ${caminho}: ${r instanceof Response ? r.status : ""}`);
      return r as Linha;
    };
    assert.equal((await em("/api/site/paginas", lojaDoSite)).autor, quem.autor, quem.nome);
    assert.equal((await em("/api/jornada/whatsapp", contextoDeQuemConecta)).autor, quem.autor, quem.nome);
    assert.equal((await em("/api/anuncios/meta/conectar", (r) => contextoDoGasto(r, "teste"))).autor, quem.autor, quem.nome);
    const chat = await em("/api/chat-do-site", (r) => lojaDoChatNoPainel(r, "editar"));
    assert.deepEqual([chat.userId, chat.actorUserId], [DONA, quem.autor], quem.nome);
    const google = await em("/api/integracoes/google-ads/conectar", (r) => lojaDoDono(r, { contexto: (q) => getRouteTenantContext(q, { allowEngine: false }) }));
    assert.equal(google.userId, DONA, quem.nome);
  }
});

test("o convite na troca não diz que foi a pessoa quem convidou", async (t) => {
  const deVerdade = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (async (alvo: string | URL | Request, init?: RequestInit) => {
    const url = String(alvo instanceof Request ? alvo.url : alvo);
    if (!url.includes("resend.com")) return deVerdade(alvo, init);
    emails.push(String(init?.body));
    return Response.json({ id: "email-falso" });
  }) as typeof fetch);
  const convite = SO_REGISTRA[0];
  for (const quem of await quatroJeitos()) {
    emails = [];
    await chamar(convite, quem);
    assert.equal(emails.length, 1, quem.nome);
    assert.equal(emails[0].includes("Pessoa convidou você"), quem.autor === DONA, quem.nome);
    assert.equal(emails[0].includes("Alguém convidou você"), quem.autor === ADMIN, quem.nome);
  }
});

test("na troca, o depoimento é recusado e nada é gravado; fora dela, sai com o nome da pessoa", async () => {
  const caso: Caso = { nome: "", rota: () => import("./testimonials/route"), metodo: "POST", caminho: "/api/testimonials", corpo: () => ({ quote: "Texto de exemplo do depoimento", rating: 5, consentPublic: true }), colunas: [] };
  for (const quem of await quatroJeitos()) {
    const res = await chamar(caso, quem);
    const gravado = escritas.filter((e) => e.onde === "testimonials");
    if (quem.autor === ADMIN) {
      assert.equal(res.status, 403, quem.nome);
      assert.deepEqual(await res.json(), { error: "Você está no lugar da loja: o depoimento é da pessoa, e só ela manda." });
      assert.deepEqual(gravado, []);
    } else {
      assert.equal(res.status, 201, quem.nome);
      assert.equal(gravado[0].corpo.name, "Pessoa Exemplo");
    }
  }
});
