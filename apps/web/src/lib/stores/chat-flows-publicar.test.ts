// apps/web/src/lib/stores/chat-flows-publicar.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { publicarChat } from "./chat-flows";

/** `publicarChat` contra um PostgREST de mentira. O chat é da "loja-b". Dados inventados (repo público). */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const LOJA = "loja-b";
const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const roteiro = () => JSON.parse(JSON.stringify(MODELOS[1].roteiro));
const LINHA = {
  id: CHAT,
  public_id: "gw_abcdefgh12345678",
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
  updated_at: "2026-12-02T12:00:00.000Z",
};

const daLoja = (c: Chamada) => c.url.searchParams.get("tenant_id") === `eq.${LOJA}`;

function mundoCom(linha: Record<string, unknown>, o: { noAr?: unknown; rpc?: (c: Chamada) => { status: number; corpo?: unknown } } = {}) {
  return {
    "GET /rest/v1/chat_flows": (c: Chamada) => ({ status: 200, corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [linha] : [] }),
    "GET /rest/v1/chat_flow_versions": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("version") === `eq.${linha.published_version}` && o.noAr ? [{ flow: o.noAr }] : [],
    }),
    "POST /rest/v1/rpc/chat_publicar": o.rpc ?? (() => ({ status: 200, corpo: 3 })),
  } satisfies Record<string, Resposta>;
}

beforeEach(() => {
  chamadas.length = 0;
});

test("publica: lê com a loja, confere a versão no ar, chama a RPC com o rascunho e devolve versão e rev + 1", async () => {
  const mudado = roteiro();
  mudado.nodes[0] = { id: "oi", type: "mensagem", text: "Oi! Tudo bem?" };
  tabelas = mundoCom({ ...LINHA, draft: mudado }, { noAr: roteiro() });
  const r = await publicarChat(LOJA, CHAT, 7, "usuario-1");
  assert.deepEqual(r, { tipo: "ok", versao: 3, rev: 8, nova: true, publicId: "gw_abcdefgh12345678" });
  const rpc = mundo.doBanco().find((c) => c.url.pathname === "/rest/v1/rpc/chat_publicar");
  assert.deepEqual(rpc?.corpo, { p_tenant: LOJA, p_flow: CHAT, p_roteiro: mudado, p_por: "usuario-1", p_rev: 7 });
  for (const c of mundo.doBanco().filter((x) => x.metodo === "GET")) assert.ok(daLoja(c), c.url.pathname);
});

test("igual à versão no ar: não chama a RPC e devolve a versão de agora", async () => {
  tabelas = mundoCom(LINHA, { noAr: roteiro() });
  assert.deepEqual(await publicarChat(LOJA, CHAT, 7, null), { tipo: "ok", versao: 2, rev: 7, nova: false, publicId: "gw_abcdefgh12345678" });
  assert.deepEqual(mundo.escritas(), []);
});

test("nunca publicado: não lê versão e publica a 1", async () => {
  tabelas = mundoCom({ ...LINHA, status: "draft", published_version: null }, { rpc: () => ({ status: 200, corpo: 1 }) });
  assert.deepEqual(await publicarChat(LOJA, CHAT, 7, null), { tipo: "ok", versao: 1, rev: 8, nova: true, publicId: "gw_abcdefgh12345678" });
  assert.ok(!mundo.doBanco().some((c) => c.url.pathname === "/rest/v1/chat_flow_versions"));
});

test("rev velho, outra loja, pendência e chat que sumiu na RPC: nada publicado", async () => {
  tabelas = mundoCom(LINHA);
  assert.deepEqual(await publicarChat(LOJA, CHAT, 6, null), { tipo: "rev" });
  assert.deepEqual(await publicarChat("loja-c", CHAT, 7, null), { tipo: "nao_encontrado" });
  tabelas = mundoCom({ ...LINHA, settings: { destino: { tipo: "whatsapp", numero: "" } } });
  const p = await publicarChat(LOJA, CHAT, 7, null);
  assert.equal(p.tipo, "pendencias");
  assert.deepEqual(p.tipo === "pendencias" && p.pendencias.map((x) => x.codigo), ["destino-whatsapp"]);
  assert.deepEqual(mundo.escritas(), []);
  tabelas = mundoCom({ ...LINHA, published_version: null }, { rpc: () => ({ status: 400, corpo: { code: "P0001", message: "chat_nao_encontrado" } }) });
  assert.deepEqual(await publicarChat(LOJA, CHAT, 7, null), { tipo: "nao_encontrado" });
});

test("salvar entre a leitura e a RPC: a RPC confere o rev sob a trava e o conflito vira 409, sem gravar", async () => {
  tabelas = mundoCom({ ...LINHA, published_version: null }, { rpc: () => ({ status: 400, corpo: { code: "P0001", message: "rev_conflito" } }) });
  assert.deepEqual(await publicarChat(LOJA, CHAT, 7, null), { tipo: "rev" });
  const rpc = mundo.doBanco().find((c) => c.url.pathname === "/rest/v1/rpc/chat_publicar");
  assert.equal((rpc?.corpo as { p_rev?: unknown } | undefined)?.p_rev, 7);
});
