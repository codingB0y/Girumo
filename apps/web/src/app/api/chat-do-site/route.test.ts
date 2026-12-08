// apps/web/src/app/api/chat-do-site/route.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { MODELOS } from "@/lib/chat/modelos";
import { CHAT_DISABLED } from "@/lib/chat/painel-api";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET, POST } from "./route";

/** Lista e criação por modelo, com o dono logado por Bearer contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const LINHA = {
  id: CHAT,
  public_id: "gw_abcdefgh12345678",
  name: "Chat da Loja Exemplo",
  status: "draft",
  draft: MODELOS[1].roteiro,
  published_version: null,
  allowed_domains: [],
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};

function mundoDaLoja(o: { ligado?: boolean; total?: number } = {}): Record<string, Resposta> {
  return {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: o.ligado ?? true }],
    // Só a loja do pedido tem chat: outra loja vê lista vazia.
    "GET /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: c.url.searchParams.get("tenant_id") === "eq.loja-b" ? [LINHA] : [],
    }),
    "HEAD /rest/v1/chat_flows": () => ({ status: 200, contentRange: `*/${o.total ?? 1}` }),
    "POST /rest/v1/chat_flows": (c: Chamada) => ({
      status: 201,
      corpo: { id: CHAT, public_id: (c.corpo as { public_id: string }).public_id },
    }),
  };
}

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = mundoDaLoja();
});

const cabecalhos = (loja = "loja-b") => ({ authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" });
const listar = (loja?: string) => GET(new Request("http://girumo.test/api/chat-do-site", { headers: cabecalhos(loja) }));
const criar = (corpo: unknown, loja?: string) =>
  POST(new Request("http://girumo.test/api/chat-do-site", { method: "POST", headers: cabecalhos(loja), body: JSON.stringify(corpo) }));

test("GET: os chats da loja, no-store, com o filtro da loja", async () => {
  const r = await listar();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const { chats } = (await r.json()) as { chats: { id: string; nome: string; situacao: string; numeros: unknown }[] };
  assert.equal(chats.length, 1);
  assert.equal(chats[0].id, CHAT);
  assert.equal(chats[0].nome, "Chat da Loja Exemplo");
  assert.equal(chats[0].situacao, "draft");
  assert.equal(chats[0].numeros, null);
  const consulta = mundo.doBanco().find((c) => c.url.pathname === "/rest/v1/chat_flows");
  assert.equal(consulta?.url.searchParams.get("tenant_id"), "eq.loja-b");
});

test("GET de outra loja não traz o chat desta", async () => {
  const r = await listar("loja-c");
  assert.deepEqual(await r.json(), { chats: [] });
});

test("módulo desligado: 403 chat_disabled sem ler chat_flows", async () => {
  tabelas = mundoDaLoja({ ligado: false });
  for (const r of [await listar(), await criar({ modelo: "simples" })]) {
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), CHAT_DISABLED);
  }
  assert.ok(!mundo.doBanco().some((c) => c.url.pathname === "/rest/v1/chat_flows"));
});

test("vendedora: 403 do mapa no GET e no POST, sem consulta à loja", async () => {
  papel = "seller";
  for (const r of [await listar(), await criar({ modelo: "simples" })]) {
    assert.equal(r.status, 403);
    assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  }
  assert.deepEqual(mundo.doBanco(), []);
});

test("POST cria o rascunho com a cópia do roteiro do modelo e o nome padrão", async () => {
  const r = await criar({ modelo: "simples" });
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { id: CHAT });
  const [insert] = mundo.escritas();
  const corpo = insert.corpo as Record<string, unknown>;
  assert.equal(corpo.tenant_id, "loja-b");
  assert.equal(corpo.status, "draft");
  assert.equal(corpo.name, "Chat simples");
  assert.deepEqual(corpo.draft, MODELOS[1].roteiro);
  assert.equal(corpo.created_by, "usuario-1");
});

test("POST com nome: aparado; vazio ou acima de 80 é 400 nome", async () => {
  await criar({ modelo: "em-branco", nome: "  Chat da vitrine  " });
  assert.equal((mundo.escritas()[0].corpo as { name: string }).name, "Chat da vitrine");
  for (const nome of ["   ", "x".repeat(81)]) {
    const r = await criar({ modelo: "em-branco", nome });
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as { campo: string }).campo, "nome");
  }
});

test("POST fora do formato: modelo que não existe, chave a mais, sem corpo", async () => {
  const modelo = await criar({ modelo: "inventado" });
  assert.equal(modelo.status, 400);
  assert.deepEqual(await modelo.json(), { error: "Modelo não encontrado.", campo: "modelo" });
  const extra = await criar({ modelo: "simples", tenantId: "loja-c" });
  assert.equal(extra.status, 400);
  assert.equal(((await extra.json()) as { campo: string }).campo, "corpo");
  const vazio = await criar(null);
  assert.equal(vazio.status, 400);
  assert.deepEqual(mundo.escritas(), []);
});

test("POST com 20 chats: 409 limite sem insert", async () => {
  tabelas = mundoDaLoja({ total: 20 });
  const r = await criar({ modelo: "simples" });
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), {
    error: "Você chegou ao limite de 20 chats. Apague um rascunho para criar outro.",
    code: "limite",
  });
  assert.deepEqual(mundo.escritas(), []);
});

test("POST: 10 por minuto por loja, o 11º é 429", async () => {
  // Loja só deste teste: balde próprio. Corpo inválido, para não inserir nada.
  for (let i = 0; i < 10; i++) assert.equal((await criar({ modelo: "inventado" }, "loja-limite")).status, 400);
  const r = await criar({ modelo: "inventado" }, "loja-limite");
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { error: "Muitas tentativas. Espere um minuto." });
});

test("GET: chat publicado ganha os números de 7 dias, com a loja e o chat em cada consulta", async () => {
  tabelas = {
    ...mundoDaLoja(),
    "GET /rest/v1/chat_flows": [{ ...LINHA, status: "published", published_version: 2 }],
    "HEAD /rest/v1/chat_sessions": (c: Chamada) => ({ status: 200, contentRange: c.url.searchParams.has("status") ? "*/61" : "*/1212" }),
    "GET /rest/v1/chat_sessions": [{ created_at: "2026-12-07T14:56:00.000Z" }],
  };
  const r = await listar();
  assert.equal(r.status, 200);
  const { chats } = (await r.json()) as { chats: { numeros: unknown }[] };
  assert.deepEqual(chats[0].numeros, { conversas: 1212, qualificados: 61, ultimaConversa: "2026-12-07T14:56:00.000Z" });
  const sessoes = mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/chat_sessions");
  assert.equal(sessoes.length, 3);
  for (const c of sessoes) {
    assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-b");
    assert.equal(c.url.searchParams.get("flow_id"), `eq.${CHAT}`);
  }
});

test("GET: sem os números a lista sai igual, com numeros null", async () => {
  // Sem as chaves de chat_sessions o PostgREST falso responde 500.
  tabelas = { ...mundoDaLoja(), "GET /rest/v1/chat_flows": [{ ...LINHA, status: "published", published_version: 2 }] };
  const r = await listar();
  assert.equal(r.status, 200);
  const { chats } = (await r.json()) as { chats: { numeros: unknown }[] };
  assert.equal(chats[0].numeros, null);
});
