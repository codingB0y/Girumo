// apps/web/src/lib/stores/chat-flows-painel.test.ts
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import { AJUSTES_PADRAO, APARENCIA_PADRAO, ID_PUBLICO_RE } from "@/lib/chat/schema";

import type * as Store from "./chat-flows";

/** PostgREST falso: a query é a de produção, só a rede é trocada. Dados inventados (repo público). */

type Pedido = { metodo: string; url: URL; prefer: string; corpo: unknown };
type Resposta = { status: number; corpo?: unknown; contentRange?: string };
const pedidos: Pedido[] = [];
let responder: (p: Pedido) => Resposta = () => ({ status: 500, corpo: { message: "sem resposta" } });

const postgrest = createServer((req, res) => {
  const partes: Buffer[] = [];
  req.on("data", (p: Buffer) => partes.push(p));
  req.on("end", () => {
    const texto = Buffer.concat(partes).toString();
    const p = {
      metodo: req.method ?? "",
      url: new URL(req.url ?? "/", "http://postgrest.falso"),
      prefer: String(req.headers.prefer ?? ""),
      corpo: texto ? JSON.parse(texto) : undefined,
    };
    pedidos.push(p);
    const r = responder(p);
    res.statusCode = r.status;
    res.setHeader("Content-Type", "application/json");
    if (r.contentRange) res.setHeader("Content-Range", r.contentRange);
    res.end(r.corpo === undefined ? undefined : JSON.stringify(r.corpo));
  });
});

let store: typeof Store;

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  store = await import("./chat-flows");
});

after(() => {
  postgrest.close();
});

beforeEach(() => {
  pedidos.length = 0;
});

const LOJA = "0b7e2d4c-1a3f-4e5d-9c8b-7a6f5e4d3c2b";
const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const roteiro = () => JSON.parse(JSON.stringify(MODELOS[0].roteiro));

const LINHA = {
  id: CHAT,
  public_id: "gw_abcdefgh12345678",
  name: "Chat da Loja Exemplo",
  status: "published",
  draft: roteiro(),
  published_version: 2,
  appearance: { nome: "Loja Exemplo" },
  settings: { destino: { tipo: "whatsapp", numero: "+5511900000000" } },
  allowed_domains: ["loja-exemplo.com.br"],
  campaign_id: null,
  rev: 7,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-02T12:00:00.000Z",
};

/** O filtro `chave=op.valor` da URL. */
const filtro = (p: Pedido, chave: string) => p.url.searchParams.getAll(chave);

test("listarChats: só a loja, do mais novo ao mais velho, com a contagem do rascunho e numeros null", async () => {
  responder = () => ({ status: 200, corpo: [{ ...LINHA, appearance: undefined, settings: undefined }] });
  const chats = await store.listarChats(LOJA);
  const [p] = pedidos;
  assert.equal(p.metodo, "GET");
  assert.equal(p.url.pathname, "/rest/v1/chat_flows");
  assert.deepEqual(filtro(p, "tenant_id"), [`eq.${LOJA}`]);
  assert.equal(p.url.searchParams.get("order"), "created_at.desc");
  assert.equal(p.url.searchParams.get("limit"), "20");
  assert.doesNotMatch(p.url.searchParams.get("select") ?? "", /settings|appearance/);
  assert.deepEqual(chats, [
    {
      id: CHAT,
      publicId: "gw_abcdefgh12345678",
      nome: "Chat da Loja Exemplo",
      situacao: "published",
      versaoPublicada: 2,
      dominios: ["loja-exemplo.com.br"],
      perguntas: MODELOS[0].roteiro.nodes.filter((n) => n.type === "pergunta").length,
      finaisDesqualificados: MODELOS[0].roteiro.nodes.filter((n) => n.type === "fim" && n.result === "desqualificado").length,
      criadoEm: "2026-12-01T12:00:00.000Z",
      atualizadoEm: "2026-12-02T12:00:00.000Z",
      numeros: null,
    },
  ]);
});

test("contarChats: HEAD com count exato, filtrado pela loja", async () => {
  responder = () => ({ status: 200, contentRange: "*/3" });
  assert.equal(await store.contarChats(LOJA), 3);
  const [p] = pedidos;
  assert.equal(p.metodo, "HEAD");
  assert.deepEqual(filtro(p, "tenant_id"), [`eq.${LOJA}`]);
  assert.match(p.prefer, /count=exact/);
});

test("criarChat: rascunho com id público novo, aparência e ajustes padrão e o autor", async () => {
  responder = (p) => ({ status: 201, corpo: { id: CHAT, public_id: (p.corpo as { public_id: string }).public_id } });
  const criado = await store.criarChat(LOJA, { nome: "Chat novo", roteiro: roteiro(), criadoPor: "usuario-1" });
  const [p] = pedidos;
  assert.equal(p.metodo, "POST");
  const corpo = p.corpo as Record<string, unknown>;
  assert.equal(corpo.tenant_id, LOJA);
  assert.match(corpo.public_id as string, ID_PUBLICO_RE);
  assert.equal(corpo.status, "draft");
  assert.equal(corpo.name, "Chat novo");
  assert.deepEqual(corpo.draft, roteiro());
  assert.deepEqual(corpo.appearance, APARENCIA_PADRAO);
  assert.deepEqual(corpo.settings, AJUSTES_PADRAO);
  assert.equal(corpo.created_by, "usuario-1");
  assert.deepEqual(criado, { id: CHAT, publicId: corpo.public_id });
});

test("criarChat: colisão no id público gera outro; outro 23505 sobe", async () => {
  let vez = 0;
  responder = (p) =>
    ++vez === 1
      ? { status: 409, corpo: { code: "23505", message: 'duplicate key value violates unique constraint "chat_flows_public_id_key"' } }
      : { status: 201, corpo: { id: CHAT, public_id: (p.corpo as { public_id: string }).public_id } };
  const criado = await store.criarChat(LOJA, { nome: "Chat novo", roteiro: roteiro(), criadoPor: null });
  assert.equal(pedidos.length, 2);
  const [a, b] = pedidos.map((p) => (p.corpo as { public_id: string }).public_id);
  assert.notEqual(a, b);
  assert.equal(criado.publicId, b);

  responder = () => ({ status: 409, corpo: { code: "23505", message: 'duplicate key value violates unique constraint "chat_flows_pkey"' } });
  await assert.rejects(store.criarChat(LOJA, { nome: "x", roteiro: roteiro(), criadoPor: null }), /chat_flows_pkey/);

  pedidos.length = 0;
  responder = () => ({ status: 409, corpo: { code: "23505", message: "chat_flows_public_id_key" } });
  await assert.rejects(store.criarChat(LOJA, { nome: "x", roteiro: roteiro(), criadoPor: null }), /5 colisões/);
  assert.equal(pedidos.length, 5);
});

test("chatDaLoja: filtra loja e id e mapeia a linha; aparência e ajustes com os padrões", async () => {
  responder = () => ({ status: 200, corpo: [LINHA] });
  const chat = await store.chatDaLoja(LOJA, CHAT);
  const [p] = pedidos;
  assert.deepEqual(filtro(p, "tenant_id"), [`eq.${LOJA}`]);
  assert.deepEqual(filtro(p, "id"), [`eq.${CHAT}`]);
  assert.deepEqual(chat, {
    id: CHAT,
    publicId: "gw_abcdefgh12345678",
    nome: "Chat da Loja Exemplo",
    situacao: "published",
    versaoPublicada: 2,
    rev: 7,
    rascunho: roteiro(),
    aparencia: { ...APARENCIA_PADRAO, nome: "Loja Exemplo" },
    ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "whatsapp", numero: "+5511900000000" } },
    dominios: ["loja-exemplo.com.br"],
    campaignId: null,
    criadoEm: "2026-12-01T12:00:00.000Z",
    atualizadoEm: "2026-12-02T12:00:00.000Z",
  });
});

test("chatDaLoja: outra loja ou id que não existe → null; aparência fora do formato cai no padrão; rascunho fora do formato é erro", async () => {
  responder = () => ({ status: 200, corpo: [] });
  assert.equal(await store.chatDaLoja(LOJA, CHAT), null);
  responder = () => ({ status: 200, corpo: [{ ...LINHA, appearance: { cores: { topo: "azul" } }, settings: "x" }] });
  const chat = await store.chatDaLoja(LOJA, CHAT);
  assert.deepEqual(chat?.aparencia, APARENCIA_PADRAO);
  assert.deepEqual(chat?.ajustes, AJUSTES_PADRAO);
  responder = () => ({ status: 200, corpo: [{ ...LINHA, draft: { v: 2 } }] });
  await assert.rejects(store.chatDaLoja(LOJA, CHAT), new RegExp(`rascunho fora do formato: chat ${CHAT}`));
});

test("salvarChat: UPDATE com loja, id e rev lido; grava rev + 1 e só as colunas que vieram", async () => {
  responder = () => ({ status: 200, corpo: [{ rev: 8 }] });
  const r = await store.salvarChat(LOJA, CHAT, 7, { nome: "Novo nome", dominios: ["loja-exemplo.com.br"], campaignId: null });
  assert.deepEqual(r, { ok: true, rev: 8 });
  const [p] = pedidos;
  assert.equal(p.metodo, "PATCH");
  assert.deepEqual(filtro(p, "tenant_id"), [`eq.${LOJA}`]);
  assert.deepEqual(filtro(p, "id"), [`eq.${CHAT}`]);
  assert.deepEqual(filtro(p, "rev"), ["eq.7"]);
  assert.deepEqual(filtro(p, "published_version"), []);
  const corpo = p.corpo as Record<string, unknown>;
  assert.deepEqual(Object.keys(corpo).sort(), ["allowed_domains", "campaign_id", "name", "rev", "updated_at"]);
  assert.equal(corpo.rev, 8);
});

test("salvarChat: rev velho (nenhuma linha) → ok false; mudar a situação exige versão publicada no comando", async () => {
  responder = () => ({ status: 200, corpo: [] });
  assert.deepEqual(await store.salvarChat(LOJA, CHAT, 6, { nome: "x" }), { ok: false });
  pedidos.length = 0;
  responder = () => ({ status: 200, corpo: [{ rev: 8 }] });
  await store.salvarChat(LOJA, CHAT, 7, { situacao: "paused" });
  const [p] = pedidos;
  assert.deepEqual(filtro(p, "published_version"), ["not.is.null"]);
  assert.equal((p.corpo as Record<string, unknown>).status, "paused");
});

test("excluirChat: DELETE só de rascunho nunca publicado, da loja", async () => {
  responder = () => ({ status: 200, corpo: [{ id: CHAT }] });
  assert.equal(await store.excluirChat(LOJA, CHAT), true);
  const [p] = pedidos;
  assert.equal(p.metodo, "DELETE");
  assert.deepEqual(filtro(p, "tenant_id"), [`eq.${LOJA}`]);
  assert.deepEqual(filtro(p, "id"), [`eq.${CHAT}`]);
  assert.deepEqual(filtro(p, "status"), ["eq.draft"]);
  assert.deepEqual(filtro(p, "published_version"), ["is.null"]);
  responder = () => ({ status: 200, corpo: [] });
  assert.equal(await store.excluirChat(LOJA, CHAT), false);
});

test("erro do banco sobe com a mensagem", async () => {
  responder = () => ({ status: 500, corpo: { message: "banco fora" } });
  await assert.rejects(store.listarChats(LOJA), /banco fora/);
  await assert.rejects(store.chatDaLoja(LOJA, CHAT), /banco fora/);
  await assert.rejects(store.salvarChat(LOJA, CHAT, 1, { nome: "x" }), /banco fora/);
  await assert.rejects(store.excluirChat(LOJA, CHAT), /banco fora/);
});
