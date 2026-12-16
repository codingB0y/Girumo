import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { MODELOS } from "@/lib/chat/modelos";
import { CHAT_DISABLED } from "@/lib/chat/painel-api";
import { AJUSTES_PADRAO } from "@/lib/chat/schema";
import { chatPublicado } from "@/lib/stores/chat-flows";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { DELETE, GET, PATCH } from "./route";

/** O editor do chat contra um PostgREST de mentira. O chat é da "loja-b"; a "loja-c" é a outra loja. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const PUBLICO = "gw_abcdefgh12345678";
const CAMPANHA = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
const LINK = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";

const PUBLICADO = {
  id: CHAT,
  public_id: PUBLICO,
  name: "Chat da Loja Exemplo",
  status: "published",
  draft: MODELOS[1].roteiro,
  published_version: 1,
  appearance: {},
  settings: {},
  allowed_domains: ["loja-exemplo.com.br"],
  campaign_id: null,
  rev: 7,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};
const RASCUNHO = { ...PUBLICADO, status: "draft", published_version: null };

const daLoja = (c: Chamada, loja = "loja-b") => c.url.searchParams.get("tenant_id") === `eq.${loja}`;

function mundoDaLoja(linha: typeof PUBLICADO | typeof RASCUNHO, o: { ligado?: boolean; corrida?: boolean } = {}): Record<string, Resposta> {
  return {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: o.ligado ?? true }],
    "GET /rest/v1/chat_flows": (c: Chamada) => {
      // Entrada pública (PR 3): por `public_id`, sem loja. O rascunho devolve "não publicado" e vai para o cache.
      if (c.url.searchParams.get("public_id") === `eq.${PUBLICO}`) return { status: 200, corpo: [{ ...linha, status: "draft" }] };
      return { status: 200, corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [linha] : [] };
    },
    "PATCH /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: !o.corrida && daLoja(c) && c.url.searchParams.get("rev") === `eq.${linha.rev}` ? [{ rev: linha.rev + 1 }] : [],
    }),
    "DELETE /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("published_version") === "is.null" ? [{ id: CHAT }] : [],
    }),
    "GET /rest/v1/campaign_groups": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CAMPANHA}` ? [{ id: CAMPANHA, tenant_id: "loja-b", name: "Campanha Exemplo" }] : [],
    }),
    "GET /rest/v1/tracked_links": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${LINK}` ? [{ id: LINK, tenant_id: "loja-b", slug: "grupo-exemplo" }] : [],
    }),
  };
}

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = mundoDaLoja(PUBLICADO);
});

const cabecalhos = (loja = "loja-b") => ({ authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" });
const url = (id: string) => `http://girumo.test/api/chat-do-site/${id}`;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const ler = (id = CHAT, loja?: string) => GET(new Request(url(id), { headers: cabecalhos(loja) }), ctx(id));
const salvar = (corpo: unknown, o: { id?: string; loja?: string; cru?: string } = {}) =>
  PATCH(
    new Request(url(o.id ?? CHAT), { method: "PATCH", headers: cabecalhos(o.loja), body: o.cru ?? JSON.stringify(corpo) }),
    ctx(o.id ?? CHAT),
  );
const apagar = (id = CHAT, loja?: string) => DELETE(new Request(url(id), { method: "DELETE", headers: cabecalhos(loja) }), ctx(id));
const corpo = async (r: Response) => (await r.json()) as Record<string, unknown>;
const consultasDeChat = () => mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/chat_flows");

test("GET: o chat inteiro com rev e pendências", async () => {
  const r = await ler();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const { chat, pendencias } = (await r.json()) as { chat: Record<string, unknown>; pendencias: unknown[] };
  assert.equal(chat.id, CHAT);
  assert.equal(chat.publicId, PUBLICO);
  assert.equal(chat.rev, 7);
  assert.equal(chat.situacao, "published");
  assert.deepEqual(chat.ajustes, AJUSTES_PADRAO);
  assert.ok(Array.isArray(pendencias));
});

test("id de outra loja, inexistente ou malformado: 404 em GET, PATCH e DELETE, sem escrita", async () => {
  const naoAchou = { error: "Chat não encontrado." };
  for (const r of [await ler(CHAT, "loja-c"), await salvar({ rev: 7, nome: "x" }, { loja: "loja-c" }), await apagar(CHAT, "loja-c")]) {
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), naoAchou);
  }
  chamadas.length = 0;
  for (const r of [await ler("1"), await salvar({ rev: 7, nome: "x" }, { id: "1" }), await apagar("1")]) assert.equal(r.status, 404);
  assert.deepEqual(consultasDeChat(), []);
  assert.deepEqual(mundo.escritas(), []);
});

test("módulo desligado: 403 chat_disabled sem ler chat_flows", async () => {
  tabelas = mundoDaLoja(PUBLICADO, { ligado: false });
  for (const r of [await ler(), await salvar({ rev: 7, nome: "x" }), await apagar()]) {
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), CHAT_DISABLED);
  }
  assert.deepEqual(consultasDeChat(), []);
});

test("vendedora: 403 do mapa em toda rota", async () => {
  papel = "seller";
  for (const r of [await ler(), await salvar({ rev: 7, nome: "x" }), await apagar()]) {
    assert.equal(r.status, 403);
    assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  }
  assert.deepEqual(mundo.doBanco(), []);
});

test("PATCH: grava com o rev lido, devolve o novo e esquece o cache da visita", async () => {
  // Enche o cache de `chatPublicado` com o "não publicado" deste id.
  assert.equal(await chatPublicado(PUBLICO), null);
  assert.equal(await chatPublicado(PUBLICO), null);
  const pelaVisita = () => chamadas.filter((c) => c.url.searchParams.get("public_id") === `eq.${PUBLICO}`).length;
  assert.equal(pelaVisita(), 1);

  const r = await salvar({ rev: 7, nome: "  Chat novo  ", dominios: ["www.loja-exemplo.com.br"] });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { rev: 8 });
  const [update] = mundo.escritas();
  assert.equal(update.metodo, "PATCH");
  assert.equal(update.url.searchParams.get("rev"), "eq.7");
  assert.equal(update.url.searchParams.get("tenant_id"), "eq.loja-b");
  const gravado = update.corpo as Record<string, unknown>;
  assert.equal(gravado.name, "Chat novo");
  assert.deepEqual(gravado.allowed_domains, ["www.loja-exemplo.com.br"]);
  assert.equal(gravado.rev, 8);
  assert.equal("status" in gravado, false);

  await chatPublicado(PUBLICO);
  assert.equal(pelaVisita(), 2);
});

test("PATCH com rev velho: 409 rev sem gravar; corrida perdida no UPDATE: 409 rev", async () => {
  const velho = await salvar({ rev: 6, nome: "x" });
  assert.equal(velho.status, 409);
  assert.deepEqual(await velho.json(), { error: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.", code: "rev" });
  assert.deepEqual(mundo.escritas(), []);

  tabelas = mundoDaLoja(PUBLICADO, { corrida: true });
  const corrida = await salvar({ rev: 7, nome: "x" });
  assert.equal(corrida.status, 409);
  assert.equal((await corpo(corrida)).code, "rev");
});

test("PATCH pausado: só alterna com versão publicada, e o UPDATE exige a versão", async () => {
  const pausar = await salvar({ rev: 7, pausado: true });
  assert.equal(pausar.status, 200);
  const [update] = mundo.escritas();
  assert.equal((update.corpo as { status: string }).status, "paused");
  assert.equal(update.url.searchParams.get("published_version"), "not.is.null");

  chamadas.length = 0;
  await salvar({ rev: 7, pausado: false });
  assert.equal((mundo.escritas()[0].corpo as { status: string }).status, "published");

  tabelas = mundoDaLoja(RASCUNHO);
  chamadas.length = 0;
  const nunca = await salvar({ rev: 7, pausado: true });
  assert.equal(nunca.status, 409);
  assert.deepEqual(await nunca.json(), { error: "Publique o chat antes de pausar.", code: "nunca_publicado" });
  assert.deepEqual(mundo.escritas(), []);
});

test("PATCH: campanha e link do destino têm de ser da loja", async () => {
  const outraCampanha = await salvar({ rev: 7, campaignId: "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b" });
  assert.equal(outraCampanha.status, 400);
  assert.deepEqual(await outraCampanha.json(), { error: "Campanha não encontrada.", campo: "campaignId" });

  const grupo = (trackedLinkId: string) => ({ rev: 7, ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "grupo", trackedLinkId } } });
  const outroLink = await salvar(grupo("9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b"));
  assert.equal(outroLink.status, 400);
  assert.equal((await corpo(outroLink)).campo, "ajustes.destino.trackedLinkId");
  assert.deepEqual(mundo.escritas(), []);

  assert.equal((await salvar({ rev: 7, campaignId: CAMPANHA })).status, 200);
  assert.equal((mundo.escritas()[0].corpo as { campaign_id: string }).campaign_id, CAMPANHA);
  const consultaDaCampanha = mundo.doBanco().find((c) => c.url.pathname === "/rest/v1/campaign_groups");
  assert.equal(consultaDaCampanha?.url.searchParams.get("tenant_id"), "eq.loja-b");
  assert.equal((await salvar(grupo(LINK))).status, 200);
  assert.equal((await salvar({ rev: 7, campaignId: null })).status, 200);
});

test("PATCH fora do formato: 400 com o campo; corpo grande: 413; nada gravado", async () => {
  const sites = await salvar({ rev: 7, dominios: ["loja-exemplo.com.br", "www.girumo.com.br"] });
  assert.equal(sites.status, 400);
  assert.equal((await corpo(sites)).campo, "dominios.1");
  const situacao = await salvar({ rev: 7, status: "published" });
  assert.equal(situacao.status, 400);
  const json = await salvar(null, { cru: "{nao é json" });
  assert.equal(json.status, 400);
  assert.deepEqual(await json.json(), { error: "Pedido inválido.", campo: "corpo" });
  const grande = await salvar(null, { cru: JSON.stringify({ rev: 7, nome: "x".repeat(256 * 1024) }) });
  assert.equal(grande.status, 413);
  assert.deepEqual(await grande.json(), { error: "Pedido grande demais." });
  const cabecalho = { ...cabecalhos(), "content-length": String(256 * 1024 + 1) };
  const declarado = await PATCH(
    new Request(url(CHAT), { method: "PATCH", headers: cabecalho, body: JSON.stringify({ rev: 7 }) }),
    { params: Promise.resolve({ id: CHAT }) },
  );
  assert.equal(declarado.status, 413);
  const pedaco = new TextEncoder().encode("x".repeat(64 * 1024));
  let enviados = 0;
  const emPartes = new ReadableStream<Uint8Array>({
    pull(c) {
      if (enviados++ < 100) c.enqueue(pedaco);
      else c.close();
    },
  });
  const semTamanho = await PATCH(
    new Request(url(CHAT), { method: "PATCH", headers: cabecalhos(), body: emPartes, duplex: "half" } as RequestInit),
    { params: Promise.resolve({ id: CHAT }) },
  );
  assert.equal(semTamanho.status, 413);
  assert.ok(enviados < 10, `leu ${enviados} partes`);
  assert.deepEqual(mundo.escritas(), []);
});

test("DELETE: apaga rascunho nunca publicado com as condições no próprio comando", async () => {
  tabelas = mundoDaLoja(RASCUNHO);
  const r = await apagar();
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  const [del] = mundo.escritas();
  assert.equal(del.metodo, "DELETE");
  assert.equal(del.url.searchParams.get("tenant_id"), "eq.loja-b");
  assert.equal(del.url.searchParams.get("status"), "eq.draft");
  assert.equal(del.url.searchParams.get("published_version"), "is.null");
});

test("DELETE de chat que já foi publicado: 409, sem apagar", async () => {
  const r = await apagar();
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "Chat que já foi publicado não pode ser apagado. Pause o chat.", code: "publicado" });
  assert.deepEqual(mundo.escritas(), []);
});
