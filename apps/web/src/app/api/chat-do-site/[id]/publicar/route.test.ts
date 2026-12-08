// apps/web/src/app/api/chat-do-site/[id]/publicar/route.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { MODELOS } from "@/lib/chat/modelos";
import { CHAT_DISABLED } from "@/lib/chat/painel-api";
import { chatPublicado } from "@/lib/stores/chat-flows";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { POST } from "./route";

/** Publicar contra um PostgREST de mentira. O chat é da "loja-b"; a "loja-c" é a outra loja. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const PUBLICO = "gw_abcdefgh12345678";
const roteiro = () => JSON.parse(JSON.stringify(MODELOS[1].roteiro));

const LINHA = {
  id: CHAT,
  public_id: PUBLICO,
  name: "Chat da Loja Exemplo",
  status: "published",
  draft: roteiro(),
  published_version: 2,
  appearance: {},
  settings: { destino: { tipo: "whatsapp", numero: "+5511900000000" } },
  allowed_domains: ["loja-exemplo.com.br"],
  campaign_id: null,
  rev: 7,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};

const daLoja = (c: Chamada) => c.url.searchParams.get("tenant_id") === "eq.loja-b";
const rpcs = () => mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/rpc/chat_publicar");
const pelaEntradaPublica = () => mundo.doBanco().filter((c) => c.url.searchParams.get("public_id") === `eq.${PUBLICO}`);

function mundoCom(
  linha: Record<string, unknown>,
  o: { noAr?: unknown; ligado?: boolean; rpc?: () => { status: number; corpo?: unknown } } = {},
): Record<string, Resposta> {
  return {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: o.ligado ?? true }],
    "GET /rest/v1/chat_flows": (c: Chamada) => {
      // Entrada pública (PR 3): por `public_id`, sem loja. Responde "rascunho" para o resultado ir ao cache.
      if (c.url.searchParams.get("public_id") === `eq.${PUBLICO}`) return { status: 200, corpo: [{ ...linha, status: "draft" }] };
      return { status: 200, corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [linha] : [] };
    },
    "GET /rest/v1/chat_flow_versions": (c: Chamada) => ({ status: 200, corpo: daLoja(c) && o.noAr ? [{ flow: o.noAr }] : [] }),
    "POST /rest/v1/rpc/chat_publicar": o.rpc ?? (() => ({ status: 200, corpo: 3 })),
  };
}

function mudado() {
  const r = roteiro();
  r.nodes[0] = { id: "oi", type: "mensagem", text: "Oi! Tudo bem?" };
  return r;
}

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = mundoCom({ ...LINHA, draft: mudado() }, { noAr: roteiro() });
});

const url = (id: string) => `http://girumo.test/api/chat-do-site/${id}/publicar`;
const publicar = (corpo: unknown, o: { id?: string; loja?: string; cru?: string } = {}) =>
  POST(
    new Request(url(o.id ?? CHAT), {
      method: "POST",
      headers: { authorization: "Bearer token-falso", "x-tenant-id": o.loja ?? "loja-b", "content-type": "application/json" },
      body: o.cru ?? JSON.stringify(corpo),
    }),
    { params: Promise.resolve({ id: o.id ?? CHAT }) },
  );

test("publica: versão nova, rev + 1, RPC com a loja e o rascunho, e o cache da visita esquecido", async () => {
  await chatPublicado(PUBLICO);
  await chatPublicado(PUBLICO);
  assert.equal(pelaEntradaPublica().length, 1, "a segunda leitura veio do cache");
  const r = await publicar({ rev: 7 });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { versao: 3, rev: 8, nova: true });
  const [rpc] = rpcs();
  assert.deepEqual(rpc.corpo, { p_tenant: "loja-b", p_flow: CHAT, p_roteiro: mudado(), p_por: "usuario-1", p_rev: 7 });
  await chatPublicado(PUBLICO);
  assert.equal(pelaEntradaPublica().length, 2, "esquecerChat: a leitura voltou ao banco");
});

test("nada mudou desde a versão no ar: 200 com a versão de agora, sem RPC e sem esquecer o cache", async () => {
  tabelas = mundoCom(LINHA, { noAr: roteiro() });
  const r = await publicar({ rev: 7 });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { versao: 2, rev: 7, nova: false });
  assert.deepEqual(rpcs(), []);
  assert.deepEqual(mundo.escritas(), []);
});

test("rev velho → 409 rev, sem RPC", async () => {
  const r = await publicar({ rev: 6 });
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.", code: "rev" });
  assert.deepEqual(rpcs(), []);
});

test("salvar entre a leitura e a RPC: a RPC devolve rev_conflito → 409 rev", async () => {
  tabelas = mundoCom({ ...LINHA, draft: mudado() }, {
    noAr: roteiro(),
    rpc: () => ({ status: 400, corpo: { code: "P0001", message: "rev_conflito" } }),
  });
  const r = await publicar({ rev: 7 });
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.", code: "rev" });
  assert.equal(rpcs().length, 1);
});

test("pendência de erro → 422 com a lista, sem RPC", async () => {
  tabelas = mundoCom({ ...LINHA, draft: mudado(), settings: { destino: { tipo: "whatsapp", numero: "" } }, allowed_domains: [] });
  const r = await publicar({ rev: 7 });
  assert.equal(r.status, 422);
  const corpo = (await r.json()) as { error: string; code: string; pendencias: { codigo: string; nivel: string }[] };
  assert.equal(corpo.code, "pendencias");
  assert.equal(corpo.error, "Ainda tem pendências no roteiro. Resolva antes de publicar.");
  assert.deepEqual(corpo.pendencias.map((p) => `${p.nivel}:${p.codigo}`), ["erro:destino-whatsapp", "aviso:sem-site"]);
  assert.deepEqual(rpcs(), []);
});

test("outra loja e id fora do formato → 404, sem RPC", async () => {
  const outra = await publicar({ rev: 7 }, { loja: "loja-c" });
  assert.equal(outra.status, 404);
  assert.deepEqual(await outra.json(), { error: "Chat não encontrado." });
  const torto = await publicar({ rev: 7 }, { id: "nao-e-uuid" });
  assert.equal(torto.status, 404);
  assert.ok(!mundo.doBanco().some((c) => c.url.pathname === "/rest/v1/chat_flows" && c.url.searchParams.get("id") === "eq.nao-e-uuid"));
  assert.deepEqual(rpcs(), []);
});

test("corpo fora do formato → 400 campo rev", async () => {
  for (const o of [{ corpo: {} }, { corpo: { rev: "7" } }, { corpo: { rev: 0 } }, { corpo: { rev: 7, nome: "x" } }, { cru: "{" }]) {
    const r = await publicar(o.corpo, { cru: o.cru });
    assert.equal(r.status, 400, JSON.stringify(o));
    assert.deepEqual(await r.json(), { error: "Pedido inválido.", campo: "rev" });
  }
  assert.deepEqual(rpcs(), []);
});

test("vendedora leva o 403 do mapa; módulo desligado leva chat_disabled", async () => {
  papel = "seller";
  const vendedora = await publicar({ rev: 7 });
  assert.equal(vendedora.status, 403);
  assert.equal(await vendedora.text(), MENSAGEM_BLOQUEIO);
  papel = "owner";
  tabelas = mundoCom(LINHA, { ligado: false });
  const desligado = await publicar({ rev: 7 });
  assert.equal(desligado.status, 403);
  assert.deepEqual(await desligado.json(), CHAT_DISABLED);
  assert.deepEqual(rpcs(), []);
});

test("10 por minuto por loja, o 11º é 429", async () => {
  // Loja só deste teste: balde próprio. Corpo inválido (400), para não publicar nada.
  for (let i = 0; i < 10; i++) assert.equal((await publicar({}, { loja: "loja-limite" })).status, 400);
  const r = await publicar({}, { loja: "loja-limite" });
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { error: "Muitas tentativas. Espere um minuto." });
});
