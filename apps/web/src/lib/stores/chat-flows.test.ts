import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { ChatFlow } from "@/lib/chat/tipos";

import { chatDaSessao, chatParaTeste, chatPublicado, esquecerChat, roteiroDaVersao } from "./chat-flows";

/** O cliente real do Supabase contra um PostgREST de mentira (molde de `rastreio-pedidos.test.ts`). */

type Chamada = { metodo: string; url: URL };
type Resposta = { status: number; corpo?: unknown };

const chamadas: Chamada[] = [];
let tabelas: Record<string, (c: Chamada) => Resposta> = {};

const postgrest = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    const chamada: Chamada = { metodo: req.method ?? "", url: new URL(req.url ?? "/", "http://postgrest.falso") };
    chamadas.push(chamada);
    const responder = tabelas[chamada.url.pathname.replace("/rest/v1/", "")];
    const { status, corpo } = responder ? responder(chamada) : { status: 500, corpo: { message: `inesperado: ${chamada.url.pathname}` } };
    if (corpo !== undefined) res.setHeader("Content-Type", "application/json");
    res.statusCode = status;
    res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
  });
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  const { port } = postgrest.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => {
  postgrest.close();
});
beforeEach(() => {
  chamadas.length = 0;
});

const filtro = (c: Chamada, coluna: string) => c.url.searchParams.get(coluna);
const lidas = (tabela: string) => chamadas.filter((c) => c.url.pathname === `/rest/v1/${tabela}`);

const PUBLICADO: ChatFlow = {
  v: 1,
  start: "p1",
  nodes: [
    { id: "p1", type: "pergunta", text: "Pra quê?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja" }, { id: "casa", text: "Pra família" }] },
    { id: "f1", type: "fim", result: "qualificado", name: "Lojista", text: "Tudo certo", tag: "quente", code: "AT-Q" },
    { id: "f2", type: "fim", result: "desqualificado", name: "Só pra família", text: "Obrigada" },
  ],
  edges: [{ from: "p1", out: "loja", to: "f1" }, { from: "p1", out: "casa", to: "f2" }],
};
const RASCUNHO: ChatFlow = { ...PUBLICADO, nodes: [...PUBLICADO.nodes.slice(0, 2), { id: "f2", type: "fim", result: "desqualificado", name: "Rascunho", text: "Obrigada" }] };

function linha(publicId: string, over: Record<string, unknown> = {}) {
  return {
    id: "chat-1",
    tenant_id: "loja-a",
    public_id: publicId,
    status: "published",
    draft: RASCUNHO,
    published_version: 3,
    appearance: { linha: "Atendimento da loja" },
    settings: { horario: "Seg a sex, das 9h às 18h" },
    allowed_domains: ["loja-exemplo.com.br"],
    campaign_id: "camp-1",
    ...over,
  };
}

/** Banco "feliz": um chat publicado na versão 3, loja ligada, sem link da bio. */
function banco(publicId: string, over: { chat?: Record<string, unknown> | null; ligado?: boolean; versao?: unknown; bio?: unknown[]; loja?: string } = {}): void {
  const chat = over.chat === null ? null : linha(publicId, over.chat);
  tabelas = {
    chat_flows: (c) => {
      if (!chat) return { status: 200, corpo: [] };
      const porPublico = filtro(c, "public_id") === `eq.${chat.public_id}`;
      const porId = filtro(c, "id") === `eq.${chat.id}` && filtro(c, "tenant_id") === `eq.${chat.tenant_id}`;
      return { status: 200, corpo: porPublico || porId ? [chat] : [] };
    },
    chat_flow_versions: (c) => ({
      status: 200,
      corpo: filtro(c, "version") === "eq.3" && over.versao !== null ? [{ flow: over.versao ?? PUBLICADO }] : [],
    }),
    tenant_settings: () => ({ status: 200, corpo: [{ chat_enabled: over.ligado ?? true }] }),
    organizations: () => ({ status: 200, corpo: [{ name: over.loja ?? "Loja Exemplo", niche: null }] }),
    bio_pages: () => ({ status: 200, corpo: over.bio ?? [] }),
  };
}

test("chatPublicado: a versão publicada, os padrões preenchidos e a loja da linha", async () => {
  const id = "gw_aaaaaaaaaaaaaaa1";
  banco(id);
  const chat = await chatPublicado(id);
  assert.deepEqual(chat, {
    id: "chat-1",
    tenantId: "loja-a",
    publicId: id,
    versao: 3,
    roteiro: PUBLICADO,
    aparencia: { ...APARENCIA_PADRAO, linha: "Atendimento da loja" },
    ajustes: { ...AJUSTES_PADRAO, horario: "Seg a sex, das 9h às 18h" },
    dominios: ["loja-exemplo.com.br"],
    campaignId: "camp-1",
    nomeDaLoja: "Loja Exemplo",
  });
  // A entrada é pelo id público; dali em diante toda leitura leva a loja da linha.
  assert.equal(filtro(lidas("chat_flows")[0], "public_id"), `eq.${id}`);
  const [versao] = lidas("chat_flow_versions");
  assert.deepEqual(
    [filtro(versao, "tenant_id"), filtro(versao, "flow_id"), filtro(versao, "version")],
    ["eq.loja-a", "eq.chat-1", "eq.3"],
  );
  assert.equal(filtro(lidas("tenant_settings")[0], "tenant_id"), "eq.loja-a");
  assert.equal(filtro(lidas("organizations")[0], "id"), "eq.loja-a");
  assert.equal(filtro(lidas("bio_pages")[0], "tenant_id"), "eq.loja-a");
});

test("chatPublicado: id fora do formato nem consulta", async () => {
  banco("gw_aaaaaaaaaaaaaaa1");
  for (const id of ["", "gw_curto", "GW_AAAAAAAAAAAAAAA1", "gw_aaaaaaaaaaaaaaa1'--", "x".repeat(200)]) {
    assert.equal(await chatPublicado(id), null);
  }
  assert.equal(chamadas.length, 0);
});

test("chatPublicado: rascunho, pausado, loja desligada, versão sumida ou chat inexistente → null", async () => {
  const casos: Array<[string, Parameters<typeof banco>[1]]> = [
    ["gw_bbbbbbbbbbbbbbb1", { chat: { status: "draft", published_version: null } }],
    ["gw_bbbbbbbbbbbbbbb2", { chat: { status: "paused" } }],
    ["gw_bbbbbbbbbbbbbbb3", { ligado: false }],
    ["gw_bbbbbbbbbbbbbbb4", { versao: null }],
    ["gw_bbbbbbbbbbbbbbb5", { chat: null }],
    ["gw_bbbbbbbbbbbbbbb6", { versao: { v: 1, start: "p1", nodes: "lixo", edges: [] } }],
    ["gw_bbbbbbbbbbbbbbb7", { chat: { settings: { destino: { tipo: "pombo" } } } }],
  ];
  const calado = mock.method(console, "error", () => {});
  try {
    for (const [id, over] of casos) {
      banco(id, over);
      assert.equal(await chatPublicado(id), null, id);
    }
  } finally {
    calado.mock.restore();
  }
});

test("chatPublicado: nome da loja vem do link da bio; sem ele, do nome da organização sem cara de e-mail", async () => {
  const comBio = "gw_ccccccccccccccc1";
  banco(comBio, { bio: [{ id: "b1", tenant_id: "loja-a", slug: "loja", publicada: true, bloqueada_em: null, documento: { perfil: { nome: " Ateliê Exemplo " } }, versao: 1, updated_at: "t" }] });
  assert.equal((await chatPublicado(comBio))?.nomeDaLoja, "Ateliê Exemplo");

  const comEmail = "gw_ccccccccccccccc2";
  banco(comEmail, { loja: "ana.exemplo@loja-exemplo.com.br" });
  assert.equal((await chatPublicado(comEmail))?.nomeDaLoja, "Ana exemplo");

  const semNome = "gw_ccccccccccccccc3";
  banco(semNome, { loja: "" });
  assert.equal((await chatPublicado(semNome))?.nomeDaLoja, "Loja");
});

test("chatPublicado: 60 s de cache (inclusive do 'não existe'), e esquecerChat relê na hora", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-06T12:00:00Z").getTime() });
  const id = "gw_ddddddddddddddd1";
  banco(id);
  await chatPublicado(id);
  await chatPublicado(id);
  assert.equal(lidas("chat_flows").length, 1, "a segunda leitura veio do cache");

  t.mock.timers.tick(59_000);
  await chatPublicado(id);
  assert.equal(lidas("chat_flows").length, 1);

  t.mock.timers.tick(1_001);
  await chatPublicado(id);
  assert.equal(lidas("chat_flows").length, 2, "venceu em 60 s");

  banco(id, { chat: { status: "paused" } });
  assert.ok(await chatPublicado(id), "pausou, mas o cache ainda vale");
  esquecerChat(id);
  assert.equal(await chatPublicado(id), null, "esquecerChat relê");

  const fantasma = "gw_ddddddddddddddd2";
  banco(fantasma, { chat: null });
  chamadas.length = 0;
  assert.equal(await chatPublicado(fantasma), null);
  assert.equal(await chatPublicado(fantasma), null);
  assert.equal(lidas("chat_flows").length, 1, "id inventado custa uma consulta por minuto");
});

test("chatPublicado: erro do banco sobe e não entra no cache", async () => {
  const id = "gw_eeeeeeeeeeeeeee1";
  tabelas = { chat_flows: () => ({ status: 500, corpo: { message: "banco fora" } }) };
  await assert.rejects(() => chatPublicado(id), /banco fora/);
  banco(id);
  assert.ok(await chatPublicado(id));
});

test("chatParaTeste: o rascunho, versão 0, sem cache, mesmo nunca publicado; loja desligada → null", async () => {
  const id = "gw_fffffffffffffff1";
  banco(id, { chat: { status: "draft", published_version: null } });
  const chat = await chatParaTeste(id);
  assert.equal(chat?.versao, 0);
  assert.deepEqual(chat?.roteiro, RASCUNHO);
  await chatParaTeste(id);
  assert.equal(lidas("chat_flows").length, 2, "sem cache");
  assert.equal(lidas("chat_flow_versions").length, 0, "o teste não lê versão publicada");

  banco(id, { ligado: false });
  assert.equal(await chatParaTeste(id), null);
  assert.equal(await chatParaTeste("gw_curto"), null);
});

test("roteiroDaVersao: com a loja e o chat; versão que não existe → null", async () => {
  banco("gw_ggggggggggggggg1");
  assert.deepEqual(await roteiroDaVersao("loja-a", "chat-1", 3), PUBLICADO);
  assert.equal(await roteiroDaVersao("loja-a", "chat-1", 2), null);
  for (const c of lidas("chat_flow_versions")) {
    assert.equal(filtro(c, "tenant_id"), "eq.loja-a");
    assert.equal(filtro(c, "flow_id"), "eq.chat-1");
  }
});

test("chatDaSessao: acha pelo id interno COM a loja; chat de outra loja → null", async () => {
  const id = "gw_hhhhhhhhhhhhhhh1";
  banco(id, { chat: { id: "chat-9" } });
  assert.equal((await chatDaSessao("loja-a", "chat-9"))?.publicId, id);
  const [porId] = lidas("chat_flows");
  assert.deepEqual([filtro(porId, "tenant_id"), filtro(porId, "id")], ["eq.loja-a", "eq.chat-9"]);

  chamadas.length = 0;
  assert.equal((await chatDaSessao("loja-a", "chat-9"))?.publicId, id);
  assert.equal(chamadas.length, 0, "id público e chat vieram da memória");

  assert.equal(await chatDaSessao("loja-b", "chat-9"), null);
  assert.equal(filtro(lidas("chat_flows")[0], "tenant_id"), "eq.loja-b");
});
