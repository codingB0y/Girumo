import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { MODELOS } from "@/lib/chat/modelos";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { POST } from "./route";

/** "Testar conexão" do Google Ads contra um PostgREST de mentira e um Google de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const EMAIL = "girumo-teste@projeto-exemplo.iam.gserviceaccount.com";
const GCLID = "Cj0KCQexemplo";
const EVENTO = "3f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const CONTA_SALVA = "1234567890";
const CONVERSAO_SALVA = "987654321";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const CHAVE = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

function chat(googleAds: { conta: string | null; conversao: string | null }) {
  return {
    id: CHAT,
    public_id: "gw_abcdefgh12345678",
    name: "Chat da Loja Exemplo",
    status: "published",
    draft: MODELOS[1].roteiro,
    published_version: 1,
    appearance: {},
    settings: { googleAds },
    allowed_domains: ["loja-exemplo.com.br"],
    campaign_id: null,
    rev: 7,
    created_at: "2026-12-01T12:00:00.000Z",
    updated_at: "2026-12-01T12:00:00.000Z",
  };
}

// Cada teste usa uma loja própria: o limite por minuto é por loja.
let loja = "loja-b";
let contador = 0;
const daLoja = (c: Chamada) => c.url.searchParams.get("tenant_id") === `eq.${loja}`;
function mundoDaLoja(o: { googleAds?: { conta: string | null; conversao: string | null }; conversa?: boolean } = {}): Record<string, Resposta> {
  return {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: true }],
    "GET /rest/v1/googleads_connections": [],
    "GET /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [chat(o.googleAds ?? { conta: CONTA_SALVA, conversao: CONVERSAO_SALVA })] : [],
    }),
    "GET /rest/v1/chat_sessions": (c: Chamada) => ({
      status: 200,
      corpo: (o.conversa ?? true) && daLoja(c) && c.url.searchParams.get("flow_id") === `eq.${CHAT}` ? [{ event_id: EVENTO, gclid: GCLID }] : [],
    }),
  };
}

type PedidoAoGoogle = { url: string; corpo: Record<string, unknown> };
let google: PedidoAoGoogle[] = [];
let respostaDoGoogle: () => Response = () => Response.json({ requestId: "req-1" });
let tokenOk = true;
const fetchOriginal = globalThis.fetch;
const credencialAntes = process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON;

beforeEach(() => {
  chamadas.length = 0;
  loja = `loja-t${++contador}`;
  papel = "owner";
  tabelas = mundoDaLoja();
  google = [];
  respostaDoGoogle = () => Response.json({ requestId: "req-1" });
  tokenOk = true;
  process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: EMAIL, private_key: CHAVE });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    if (url.startsWith("https://oauth2.googleapis.com/")) {
      return tokenOk ? Response.json({ access_token: "token-falso", expires_in: 3600 }) : new Response("{}", { status: 400 });
    }
    if (url.startsWith("https://datamanager.googleapis.com/")) {
      google.push({ url, corpo: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return respostaDoGoogle();
    }
    return fetchOriginal(entrada, init);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  if (credencialAntes === undefined) delete process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON;
  else process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON = credencialAntes;
});

const pedir = (o: { id?: string; loja?: string; corpo?: unknown; semLogin?: boolean } = {}) =>
  POST(
    new Request(`http://app.girumo.test/api/chat-do-site/${o.id ?? CHAT}/google-ads/teste`, {
      method: "POST",
      headers: o.semLogin
        ? { "content-type": "application/json" }
        : { authorization: "Bearer token-falso", "x-tenant-id": o.loja ?? loja, "content-type": "application/json" },
      body: o.corpo === undefined ? undefined : JSON.stringify(o.corpo),
    }),
    { params: Promise.resolve({ id: o.id ?? CHAT }) },
  );
const resultado = async (r: Response) => ((await r.json()) as { resultado: string; texto: string }).resultado;

test("ok: confere no Google com validateOnly, usa a conta salva e não grava nada", async () => {
  const r = await pedir();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { resultado: "ok", texto: "Tudo certo. O Google aceitou o teste. Nada foi gravado." });
  assert.equal(google.length, 1);
  const corpo = google[0].corpo as { validateOnly: boolean; destinations: { operatingAccount: { accountId: string }; productDestinationId: string }[]; events: { transactionId: string }[] };
  assert.equal(corpo.validateOnly, true);
  assert.equal(corpo.destinations[0].operatingAccount.accountId, CONTA_SALVA);
  assert.equal(corpo.destinations[0].productDestinationId, CONVERSAO_SALVA);
  assert.equal(corpo.events[0].transactionId, EVENTO);
  assert.deepEqual(mundo.escritas(), [], "não carimba gads_sent_at nem grava nada");
  for (const c of mundo.doBanco().filter((x) => x.url.pathname === "/rest/v1/chat_sessions")) {
    assert.equal(c.url.searchParams.get("tenant_id"), `eq.${loja}`);
    assert.equal(c.url.searchParams.get("flow_id"), `eq.${CHAT}`);
  }
});

test("a conta do corpo do pedido é ignorada: vale a do chat salvo", async () => {
  await pedir({ corpo: { conta: "5555555555", conversao: "1", googleAds: { conta: "5555555555", conversao: "1" } } });
  const corpo = google[0].corpo as { destinations: { operatingAccount: { accountId: string }; productDestinationId: string }[] };
  assert.equal(corpo.destinations[0].operatingAccount.accountId, CONTA_SALVA);
  assert.equal(corpo.destinations[0].productDestinationId, CONVERSAO_SALVA);
});

test("sem conta salva, sem credencial, sem conversa: nada sai para o Google", async () => {
  tabelas = mundoDaLoja({ googleAds: { conta: null, conversao: null } });
  assert.equal(await resultado(await pedir()), "sem_conta");
  tabelas = mundoDaLoja({ googleAds: { conta: CONTA_SALVA, conversao: null } });
  assert.equal(await resultado(await pedir()), "sem_conta");
  tabelas = mundoDaLoja({ conversa: false });
  assert.equal(await resultado(await pedir()), "sem_conversa");
  delete process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON;
  tabelas = mundoDaLoja();
  assert.equal(await resultado(await pedir()), "sem_credencial");
  assert.deepEqual(google, []);
});

test("Google recusa: 403 → sem_acesso, outro erro → recusou com a mensagem sem o clique", async () => {
  respostaDoGoogle = () => new Response(JSON.stringify({ error: { message: "sem permissão" } }), { status: 403 });
  assert.equal(await resultado(await pedir()), "sem_acesso");
  respostaDoGoogle = () => new Response(JSON.stringify({ error: { message: `conversão inválida para ${GCLID}` } }), { status: 400 });
  const r = await (await pedir()).json() as { resultado: string; texto: string };
  assert.equal(r.resultado, "recusou");
  assert.ok(r.texto.startsWith("O Google respondeu: "));
  assert.ok(!r.texto.includes(GCLID));
});

test("chat de outra loja ou id malformado → 404 sem consultar conversa nem falar com o Google", async () => {
  for (const r of [await pedir({ loja: "loja-c" }), await pedir({ id: "1" })]) {
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { error: "Chat não encontrado." });
  }
  assert.deepEqual(mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/chat_sessions"), []);
  assert.deepEqual(google, []);
});

test("sem login: recusa antes de qualquer leitura; vendedora leva o 403 do mapa", async () => {
  const r = await pedir({ semLogin: true });
  assert.ok(r.status === 401 || r.status === 403);
  assert.deepEqual(mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/chat_flows"), []);
  papel = "seller";
  const v = await pedir();
  assert.equal(v.status, 403);
  assert.equal(await v.text(), MENSAGEM_BLOQUEIO);
  assert.deepEqual(google, []);
});

test("6 por minuto por loja, o 7º é 429", async () => {
  for (let i = 0; i < 6; i++) assert.equal((await pedir({ loja: "loja-limite" })).status, 404);
  const r = await pedir({ loja: "loja-limite" });
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { error: "Muitas tentativas. Espere um minuto." });
});
