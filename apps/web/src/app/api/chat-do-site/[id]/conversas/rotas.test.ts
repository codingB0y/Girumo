// apps/web/src/app/api/chat-do-site/[id]/conversas/rotas.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import type { NoPergunta } from "@/lib/chat/tipos";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET as detalhe } from "./[sessao]/route";
import { POST as planilha } from "./planilha/route";
import { POST as listar } from "./route";

/** As três rotas da aba Conversas, com o dono logado por Bearer contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const S1 = "0f1e2d3c-4b5a-4968-8776-655443322110";
const S2 = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const ROTEIRO = MODELOS[0].roteiro;
const PERGUNTA = ROTEIRO.nodes.find((n): n is NoPergunta => n.type === "pergunta");
if (!PERGUNTA || PERGUNTA.options.length < 2) throw new Error("o modelo precisa de uma pergunta com duas opções");

const CHAT_DA_LOJA = {
  id: CHAT,
  public_id: "gw_abcdefgh12345678",
  name: "Chat da Loja Exemplo",
  status: "published",
  draft: ROTEIRO,
  published_version: 1,
  appearance: {},
  settings: {},
  allowed_domains: ["loja-exemplo.com.br"],
  campaign_id: null,
  rev: 3,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};

const BASE = {
  flow_version: 1,
  filled: [],
  utm_campaign: "Atacado verão",
  utm_term: "Lojistas SP",
  utm_content: "Vídeo kit",
  entry_url: "https://www.loja-exemplo.com.br/atendimento",
  page_url: null,
  fbclid: "abc",
  fbc: null,
  updated_at: new Date(Date.now() - 60_000).toISOString(),
  ended_at: new Date(Date.now() - 60_000).toISOString(),
  pixel_fired_at: null,
  lead_capi_at: null,
  whatsapp_clicked_at: null,
};
const QUALIFICADA = {
  ...BASE,
  id: S1,
  status: "qualificado",
  answers: { [PERGUNTA.id]: PERGUNTA.options[0].id },
  label: "quente",
  reason: null,
  fields: { nome: "Ana Exemplo", email: true },
  capture_id: "c1",
  created_at: new Date(Date.now() - 120_000).toISOString(),
};
const DESQUALIFICADA = {
  ...BASE,
  id: S2,
  status: "desqualificado",
  answers: { [PERGUNTA.id]: PERGUNTA.options[1].id },
  label: null,
  reason: "Só pra família",
  fields: null,
  capture_id: null,
  created_at: new Date(Date.now() - 180_000).toISOString(),
};
const SESSOES = [QUALIFICADA, DESQUALIFICADA];
const CADASTRO = { id: "c1", whatsapp: "+5511900000000", phone_key: "1100000000", created_at: QUALIFICADA.created_at };

const daLoja = (c: Chamada) => c.url.searchParams.get("tenant_id") === "eq.loja-b";
const ok = (corpo: unknown) => ({ status: 200, corpo });

beforeEach(() => {
  chamadas.length = 0;
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: true }],
    "GET /rest/v1/chat_flows": (c: Chamada) => ok(daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [CHAT_DA_LOJA] : []),
    "GET /rest/v1/chat_flow_versions": [{ flow: ROTEIRO }],
    "GET /rest/v1/chat_sessions": (c: Chamada) => {
      if (!daLoja(c)) return ok([]);
      const id = c.url.searchParams.get("id");
      if (id) return ok(SESSOES.filter((s) => `eq.${s.id}` === id));
      const status = c.url.searchParams.get("status");
      // Sem `status`: a consulta das opções dos filtros.
      if (!status) return ok(SESSOES.map((s) => ({ label: s.label, utm_campaign: s.utm_campaign, utm_term: s.utm_term, utm_content: s.utm_content })));
      return ok(SESSOES.filter((s) => `eq.${s.status}` === status));
    },
    "HEAD /rest/v1/chat_sessions": (c: Chamada) => ({
      status: 200,
      contentRange: `*/${({ "eq.qualificado": 3, "eq.desqualificado": 5, "eq.aberta": 2 } as Record<string, number>)[c.url.searchParams.get("status") ?? ""]}`,
    }),
    "GET /rest/v1/site_captures": (c: Chamada) =>
      ok(c.url.searchParams.has("phone_key") ? [{ id: "c1", phone_key: CADASTRO.phone_key, created_at: CADASTRO.created_at }] : [CADASTRO]),
    "GET /rest/v1/leads": [],
    "GET /rest/v1/orders": [{ id: "o1", phone: "5511900000000", lead_id: null, value: 150, created_at: new Date().toISOString() }],
  };
});

const cabecalhos = (loja = "loja-b") => ({ authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" });
const params = <T>(p: T) => ({ params: Promise.resolve(p) });
const pedirLista = (corpo: unknown, o: { loja?: string; chat?: string } = {}) =>
  listar(
    new Request(`http://girumo.test/api/chat-do-site/${o.chat ?? CHAT}/conversas`, { method: "POST", headers: cabecalhos(o.loja), body: JSON.stringify(corpo) }),
    params({ id: o.chat ?? CHAT }),
  );
const pedirDetalhe = (sessao: string, o: { loja?: string } = {}) =>
  detalhe(new Request(`http://girumo.test/api/chat-do-site/${CHAT}/conversas/${sessao}`, { headers: cabecalhos(o.loja) }), params({ id: CHAT, sessao }));
const pedirPlanilha = (corpo: unknown, o: { loja?: string } = {}) =>
  planilha(
    new Request(`http://girumo.test/api/chat-do-site/${CHAT}/conversas/planilha`, { method: "POST", headers: cabecalhos(o.loja), body: JSON.stringify(corpo) }),
    params({ id: CHAT }),
  );

const sessoesLidas = () => mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/chat_sessions");

test("lista: qualificados com nome curto e número mascarado, contadores e opções, tudo da loja", async () => {
  const r = await pedirLista({});
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const corpo = await r.json();
  assert.deepEqual(corpo.contadores, { qualificados: 3, desqualificados: 5, largaram: 2 });
  assert.deepEqual(corpo.opcoes.etiquetas, ["quente"]);
  assert.equal(corpo.linhas.length, 1);
  assert.deepEqual(corpo.linhas[0].lead, { nome: "Ana E.", telefone: "(11) 9••••-0000" });
  assert.equal(corpo.linhas[0].etiqueta, "quente");
  assert.match(corpo.linhas[0].pedido.quando, /^pedido /);
  assert.equal(corpo.cursor, null);
  // O número inteiro não sai na lista.
  assert.doesNotMatch(JSON.stringify(corpo), /900000000|Exemplo/);
  for (const c of mundo.doBanco()) assert.ok(daLoja(c), `${c.metodo} ${c.url.pathname} sem a loja`);
});

test("lista e detalhe da desqualificada: sem nome, sem número, sem cadastro lido", async () => {
  const lista = await (await pedirLista({ situacao: "desqualificado" })).json();
  assert.equal(lista.linhas.length, 1);
  assert.equal(lista.linhas[0].lead, null);
  assert.equal(lista.linhas[0].motivo, "Só pra família");
  const r = await pedirDetalhe(S2);
  assert.equal(r.status, 200);
  const { conversa } = await r.json();
  assert.equal(conversa.lead, null);
  assert.equal(conversa.email, null);
  assert.deepEqual(conversa.respostas, [{ rotulo: PERGUNTA.label, valor: PERGUNTA.options[1].text }]);
  const tudo = JSON.stringify([lista, conversa]);
  assert.doesNotMatch(tudo, /Ana|0000/);
  assert.equal(mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/site_captures").length, 0);
});

test("detalhe da qualificada: número inteiro, link de chamar, e-mail só como 'deu'", async () => {
  const { conversa } = await (await pedirDetalhe(S1)).json();
  assert.deepEqual(conversa.lead, {
    nome: "Ana Exemplo",
    whatsapp: "+5511900000000",
    mascarado: "(11) 9••••-0000",
    chamar: "https://wa.me/5511900000000",
  });
  assert.deepEqual(conversa.respostas[0], { rotulo: PERGUNTA.label, valor: PERGUNTA.options[0].text });
  // O modelo pede e-mail (opcional) depois do WhatsApp; o texto nunca existe, só a marca.
  assert.equal(conversa.email, "deu");
  assert.equal(conversa.origem.pagina, "/atendimento");
  assert.equal(conversa.origem.cliqueDoMeta, true);
  const versao = mundo.doBanco().find((c) => c.url.pathname === "/rest/v1/chat_flow_versions");
  assert.equal(versao?.url.searchParams.get("version"), "eq.1");
});

test("outra loja: 404 nas três rotas, sem ler conversa", async () => {
  const lista = await pedirLista({}, { loja: "loja-c" });
  assert.equal(lista.status, 404);
  assert.deepEqual(await lista.json(), { error: "Chat não encontrado." });
  assert.equal((await pedirDetalhe(S1, { loja: "loja-c" })).status, 404);
  assert.equal((await pedirPlanilha({}, { loja: "loja-c" })).status, 404);
  assert.deepEqual(sessoesLidas(), []);
});

test("id fora do formato e sessão de outro chat: 404", async () => {
  assert.equal((await pedirLista({}, { chat: "nao-e-uuid" })).status, 404);
  assert.equal((await pedirDetalhe("nao-e-uuid")).status, 404);
  const r = await pedirDetalhe("9f8e7d6c-5b4a-4392-8172-635445362718");
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: "Conversa não encontrada." });
});

test("corpo estrito: chave a mais e situação inventada são 400, sem consulta", async () => {
  assert.equal((await pedirLista({ busca: "11900000000" })).status, 400);
  assert.equal((await pedirLista({ situacao: "todas" })).status, 400);
  assert.equal((await pedirPlanilha({ telefone: "1" })).status, 400);
  assert.deepEqual(sessoesLidas(), []);
});

test("carregar mais: com cursor, sem contadores e sem opções", async () => {
  const corpo = await (await pedirLista({ cursor: { em: QUALIFICADA.created_at, id: S1 } })).json();
  assert.equal(corpo.contadores, null);
  assert.equal(corpo.opcoes, null);
  assert.equal(mundo.doBanco().filter((c) => c.metodo === "HEAD").length, 0);
});

test("planilha: CSV com BOM e ponto e vírgula, só a qualificada", async () => {
  const r = await pedirPlanilha({ periodo: "30d" });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "text/csv; charset=utf-8");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="conversas-do-chat-\d{4}-\d{2}-\d{2}\.csv"$/);
  assert.equal(r.headers.get("x-planilha-cortada"), null);
  // `Response.text()` tira o BOM; os bytes crus mostram o que o Excel recebe.
  const texto = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await r.arrayBuffer());
  assert.ok(texto.startsWith("﻿\"Quando\";\"Nome\";\"WhatsApp\""));
  const linhas = texto.trim().split("\r\n");
  assert.equal(linhas.length, 2);
  assert.match(linhas[1], /"Ana Exemplo";"\(11\) 90000-0000";"deu o e-mail";"quente"/);
  // A planilha lê só qualificados.
  for (const c of sessoesLidas()) if (c.url.searchParams.has("status")) assert.equal(c.url.searchParams.get("status"), "eq.qualificado");
});

test("corpo: mais de 4096 bytes (em bytes, não em caracteres) é 400 nas duas rotas", async () => {
  const grande = { etiqueta: "é".repeat(2100) }; // ~4,2 mil bytes de UTF-8, só ~2,1 mil caracteres
  assert.equal((await pedirLista(grande)).status, 400);
  assert.equal((await pedirPlanilha(grande)).status, 400);
});

test("planilha: banco que devolve qualificada e desqualificada juntas só gera a linha da qualificada", async () => {
  const antes = tabelas["GET /rest/v1/chat_sessions"];
  tabelas["GET /rest/v1/chat_sessions"] = (c: Chamada) => (daLoja(c) ? ok(SESSOES) : ok([]));
  try {
    const r = await pedirPlanilha({ periodo: "30d" });
    const texto = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await r.arrayBuffer());
    assert.equal(texto.trim().split("\r\n").length, 2);
    assert.ok(!texto.includes("Só pra família"));
  } finally {
    tabelas["GET /rest/v1/chat_sessions"] = antes;
  }
});
