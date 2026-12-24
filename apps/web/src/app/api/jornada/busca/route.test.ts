import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { VARIAVEL_DA_CONTA } from "@/lib/google/conta-de-servico";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET, POST } from "./route";

/** A busca de graça na tela, contra um PostgREST e um Google de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const { doBanco, escritas } = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const HOST = "loja-exemplo.com.br";
const EMAIL = "girumo-exemplo@projeto-exemplo.iam.gserviceaccount.com";
const PEM = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const CONTA = JSON.stringify({ client_email: EMAIL, private_key: PEM });

/** Endereços pedidos ao Search Console (o do token não conta). */
let google: string[] = [];
/** A resposta a cada propriedade pedida; sem nada, 403. */
let propriedades: Record<string, () => Response> = {};
const tem = () => Response.json({ permissionLevel: "siteRestrictedUser" });

const fetchDeVerdade = globalThis.fetch;
before(() => {
  globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    if (!url.startsWith("https://")) return fetchDeVerdade(entrada, init);
    if (url === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "token-de-teste", expires_in: 3600 });
    google.push(url);
    const propriedade = decodeURIComponent(url.split("/sites/")[1] ?? "");
    return propriedades[propriedade]?.() ?? Response.json({ error: {} }, { status: 403 });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = fetchDeVerdade;
});

let dominios: string[] = [];
let conferencia: Record<string, string> = {};
let ligada: unknown[] = [];

// O teto é por minuto e por loja: cada teste cai numa janela própria.
const relogio = Date.now;
let janela = 0;
beforeEach(() => {
  const salto = ++janela * 61_000;
  Date.now = () => relogio() + salto;
  process.env[VARIAVEL_DA_CONTA] = CONTA;
  chamadas.length = 0;
  papel = "owner";
  google = [];
  propriedades = {};
  dominios = [HOST];
  conferencia = {};
  ligada = [];
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    "GET /rest/v1/journey_sites": () => ({ status: 200, corpo: [{ allowed_domains: dominios }] }),
    "GET /rest/v1/organic_properties": () => ({ status: 200, corpo: ligada }),
    "POST /rest/v1/rpc/journey_search_check": (c: Chamada) => ({ status: 200, corpo: conferencia[(c.corpo as { p_host: string }).p_host] ?? "ok" }),
    "POST /rest/v1/rpc/journey_search_claim": () => ({ status: 200, corpo: "ok" }),
    "GET /rest/v1/notifications": [],
    "DELETE /rest/v1/notifications": [],
  };
});

const pedir = (corpo?: unknown) =>
  new Request("http://painel.test/api/jornada/busca", {
    method: corpo === undefined ? "GET" : "POST",
    headers: { authorization: "Bearer sessao", "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const testar = async (corpo: unknown = {}) => {
  const r = await POST(pedir(corpo));
  return { status: r.status, corpo: (await r.json()) as Record<string, string | boolean> };
};
const rpc = (nome: string) => doBanco().filter((c) => c.url.pathname.endsWith(`/rpc/${nome}`)).map((c) => c.corpo as Record<string, string>);

test("GET: o e-mail, os sites sem www e a conexão, sempre da loja da sessão", async () => {
  dominios = [`www.${HOST}`, HOST, "shop.loja-exemplo.com.br"];
  ligada = [{ property: `https://www.${HOST}/`, host: HOST, status: "ativa", last_sync_at: "2026-12-20T10:00:00Z", last_error: null }];
  const r = await GET(pedir());
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), {
    disponivel: true, email: EMAIL, podeMudar: true, sites: [HOST, "shop.loja-exemplo.com.br"],
    conexao: { endereco: HOST, tipo: "prefixo", status: "ativa", lidaEm: "2026-12-20T10:00:00Z", aviso: null },
  });
  for (const c of doBanco()) assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-b", c.url.pathname);
  assert.deepEqual([google, escritas()], [[], []]);
});

test("quem não muda a conexão: GET sem o e-mail e POST 403", async () => {
  papel = "operator";
  const corpo = await (await GET(pedir())).text();
  assert.ok(!corpo.includes(EMAIL) && !corpo.includes("iam.gserviceaccount"));
  assert.deepEqual([JSON.parse(corpo).email, JSON.parse(corpo).podeMudar], [null, false]);
  chamadas.length = 0;
  assert.equal((await POST(pedir({}))).status, 403);
  assert.deepEqual([doBanco(), google], [[], []]);
});

test("Jornada desligada: 403 nas duas", async () => {
  tabelas["GET /rest/v1/tenant_settings"] = [];
  assert.equal((await GET(pedir())).status, 403);
  assert.equal((await POST(pedir({}))).status, 403);
  assert.deepEqual(google, []);
});

test("sem a conta de serviço: indisponível, sem e-mail e sem falar com o Google", async () => {
  delete process.env[VARIAVEL_DA_CONTA];
  const g = (await (await GET(pedir())).json()) as Record<string, unknown>;
  assert.deepEqual([g.disponivel, g.email], [false, null]);
  assert.deepEqual((await testar()).corpo, { ok: false, motivo: "indisponivel", texto: "Ainda não disponível." });
  assert.deepEqual([google, rpc("journey_search_claim")], [[], []]);
});

test("loja B com o domínio da loja A: nenhuma chamada ao Google e nada ligado", async () => {
  conferencia[HOST] = "outra_loja";
  propriedades[`sc-domain:${HOST}`] = tem;
  const r = await testar();
  assert.deepEqual([r.status, r.corpo], [200, { ok: false, motivo: "outra_loja", texto: "Esse endereço já está em outra loja. Se é seu, fale com o suporte." }]);
  assert.deepEqual([google, rpc("journey_search_claim")], [[], []]);
});

test("sem site declarado: pede o cadastro, sem Google", async () => {
  dominios = [];
  const r = await testar();
  assert.equal(r.corpo.motivo, "sem_site");
  assert.match(String(r.corpo.texto), /Endereços/);
  assert.deepEqual(google, []);
});

test("domínio e prefixo respondem: fica o domínio, e o aviso do sino sai", async () => {
  propriedades = { [`sc-domain:${HOST}`]: tem, [`https://www.${HOST}/`]: tem };
  assert.deepEqual((await testar()).corpo, { ok: true, endereco: HOST, tipo: "dominio" });
  assert.equal(google.length, 1);
  assert.deepEqual(rpc("journey_search_claim"), [{ p_tenant: "loja-b", p_property: `sc-domain:${HOST}`, p_host: HOST }]);
  assert.ok(doBanco().some((c) => c.metodo === "DELETE" && c.url.pathname.endsWith("/notifications")));
});

test("só o prefixo: tenta na ordem, uma propriedade por pedido, nunca a lista", async () => {
  propriedades = { [`https://${HOST}/`]: tem };
  assert.deepEqual((await testar()).corpo, { ok: true, endereco: HOST, tipo: "prefixo" });
  assert.deepEqual(
    google,
    [`sc-domain:${HOST}`, `https://www.${HOST}/`, `https://${HOST}/`].map((p) => `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(p)}`),
  );
});

test("o corpo do pedido é ignorado: só os sites da loja", async () => {
  propriedades = { "sc-domain:outraloja.com.br": tem };
  const r = await testar({ host: "outraloja.com.br", sites: ["outraloja.com.br"], propriedade: "sc-domain:outraloja.com.br" });
  assert.equal(r.corpo.motivo, "sem_acesso");
  assert.match(String(r.corpo.texto), /loja-exemplo\.com\.br.*"Restrito"/);
  assert.ok(google.every((u) => !u.includes("outraloja")));
  assert.deepEqual(rpc("journey_search_check").map((c) => c.p_host), [HOST]);
});

test("o ligado vai na frente, no máximo cinco, e o motivo mais útil ganha", async () => {
  dominios = ["a.com.br", "b.com.br", "c.com.br", "d.com.br", "e.com.br", "f.com.br"];
  ligada = [{ property: "sc-domain:c.com.br", host: "c.com.br", status: "reautorizar", last_sync_at: null, last_error: null }];
  conferencia = { "c.com.br": "sem_visita", "a.com.br": "outra_loja" };
  const r = await testar();
  assert.equal(r.corpo.motivo, "sem_acesso");
  assert.match(String(r.corpo.texto), /b\.com\.br/);
  assert.deepEqual(rpc("journey_search_check").map((c) => c.p_host), ["c.com.br", "a.com.br", "b.com.br", "d.com.br", "e.com.br"]);
  assert.ok(google.every((u) => !u.includes("c.com.br") && !u.includes("a.com.br")));
});

test("sem visita ganha de sem site", async () => {
  dominios = ["a.com.br", "b.com.br"];
  conferencia = { "a.com.br": "sem_site", "b.com.br": "sem_visita" };
  const r = await testar();
  assert.equal(r.corpo.motivo, "sem_visita");
  assert.match(String(r.corpo.texto), /b\.com\.br/);
});

test("a ligação ainda pode recusar", async () => {
  propriedades = { [`sc-domain:${HOST}`]: tem };
  tabelas["POST /rest/v1/rpc/journey_search_claim"] = () => ({ status: 200, corpo: "outra_loja" });
  assert.equal((await testar()).corpo.motivo, "outra_loja");
});

test("API desligada, limite e Google fora param na hora", async () => {
  dominios = ["a.com.br", "b.com.br"];
  const casos: [string, number, object][] = [
    ["api_desligada", 403, { errors: [{ reason: "accessNotConfigured" }] }],
    ["limite", 429, {}],
    ["google_fora", 503, {}],
  ];
  for (const [motivo, status, error] of casos) {
    Date.now = () => relogio() + ++janela * 61_000;
    google = [];
    propriedades = { "sc-domain:a.com.br": () => Response.json({ error }, { status }) };
    assert.equal((await testar()).corpo.motivo, motivo);
    assert.equal(google.length, 1, motivo);
  }
});

test("teto de cinco testes por minuto; erro do banco não vaza", async (t) => {
  const agora = Date.now();
  Date.now = () => agora;
  for (let i = 0; i < 5; i++) assert.equal((await testar()).status, 200);
  assert.equal((await testar()).status, 429);
  Date.now = () => agora + 61_000;
  t.mock.method(console, "error", () => {});
  tabelas["POST /rest/v1/rpc/journey_search_check"] = () => ({ status: 500, corpo: { message: "Failing row (segredo)" } });
  const r = await testar();
  assert.equal(r.status, 500);
  assert.ok(!JSON.stringify(r.corpo).includes("segredo"));
});
