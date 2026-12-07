// apps/web/src/app/api/chat-do-site/[id]/teste/route.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { getPublicSiteUrl } from "@/lib/brand";
import { MODELOS } from "@/lib/chat/modelos";
import { lerToken } from "@/lib/chat/token";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { POST } from "./route";

/** O link da conversa de teste contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const PUBLICO = "gw_abcdefgh12345678";
const LINHA = {
  id: CHAT,
  public_id: PUBLICO,
  name: "Chat da Loja Exemplo",
  status: "draft",
  draft: MODELOS[2].roteiro,
  published_version: null,
  appearance: {},
  settings: {},
  allowed_domains: [],
  campaign_id: null,
  rev: 1,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: true }],
    "GET /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: c.url.searchParams.get("tenant_id") === "eq.loja-b" && c.url.searchParams.get("id") === `eq.${CHAT}` ? [LINHA] : [],
    }),
  };
});

const pedir = (o: { id?: string; loja?: string } = {}) =>
  POST(
    new Request(`http://app.girumo.test/api/chat-do-site/${o.id ?? CHAT}/teste`, {
      method: "POST",
      headers: { authorization: "Bearer token-falso", "x-tenant-id": o.loja ?? "loja-b" },
    }),
    { params: Promise.resolve({ id: o.id ?? CHAT }) },
  );

test("devolve o link do www com token de teste de 30 min, sem gravar nada", async () => {
  const antes = Date.now();
  const r = await pedir();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const { url } = (await r.json()) as { url: string };
  const u = new URL(url);
  assert.equal(`${u.origin}${u.pathname}`, `${getPublicSiteUrl()}/chat/${PUBLICO}`);
  assert.doesNotMatch(url, /app\.girumo/);
  const token = u.searchParams.get("teste") ?? "";
  assert.deepEqual(lerToken(token), { chat: PUBLICO, versao: 0, teste: true });
  assert.ok(lerToken(token, new Date(antes + 29 * 60_000)), "vale por 29 min");
  assert.equal(lerToken(token, new Date(Date.now() + 31 * 60_000)), null, "venceu em 31 min");
  assert.deepEqual(mundo.escritas(), []);
});

test("chat de outra loja e id fora do formato → 404 sem link", async () => {
  const outra = await pedir({ loja: "loja-c" });
  assert.equal(outra.status, 404);
  assert.deepEqual(await outra.json(), { error: "Chat não encontrado." });
  assert.equal((await pedir({ id: "nao-e-uuid" })).status, 404);
});

test("operador pede o link; vendedora leva o 403 do mapa", async () => {
  papel = "operator";
  assert.equal((await pedir()).status, 200);
  papel = "seller";
  const r = await pedir();
  assert.equal(r.status, 403);
  assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
});

test("30 por minuto por loja, o 31º é 429", async () => {
  // Loja só deste teste: balde próprio (chat de outra loja → 404, sem assinar nada).
  for (let i = 0; i < 30; i++) assert.equal((await pedir({ loja: "loja-limite" })).status, 404);
  const r = await pedir({ loja: "loja-limite" });
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { error: "Muitas tentativas. Espere um minuto." });
});
