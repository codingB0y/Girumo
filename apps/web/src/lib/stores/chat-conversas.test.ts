// apps/web/src/lib/stores/chat-conversas.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { FILTRO_PADRAO, POR_PAGINA, type SessaoLida } from "@/lib/chat/conversas";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { contarConversas, conversaDaLoja, listarConversas, numerosDosChats, opcoesDasConversas } from "./chat-conversas";

/** PostgREST falso: as consultas são as de produção, só a rede é trocada. Dados inventados (repo público). */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const LOJA = "0b7e2d4c-1a3f-4e5d-9c8b-7a6f5e4d3c2b";
const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const AGORA = new Date("2026-12-07T18:00:00.000Z");

function sessao(id: string, o: Partial<SessaoLida> = {}): SessaoLida {
  return {
    id, flow_version: 1, status: "qualificado", answers: { p1: "loja" }, filled: ["n1", "w1"], label: "quente", reason: null,
    fields: { nome: "Ana Exemplo" }, utm_source: null, utm_medium: null, utm_campaign: "Atacado verão", utm_term: "Lojistas SP", utm_content: "Vídeo kit",
    entry_url: null, page_url: null, referrer: null, fbclid: null, gclid: null, fbc: null, capture_id: "c1",
    created_at: "2026-12-07T17:00:00.000Z", updated_at: "2026-12-07T17:02:00.000Z", ended_at: "2026-12-07T17:02:00.000Z",
    pixel_fired_at: null, lead_capi_at: null, whatsapp_clicked_at: null, gads_sent_at: null, ...o,
  };
}
const CADASTRO = { id: "c1", whatsapp: "+5511900000000", phone_key: "1100000000", created_at: "2026-12-07T17:02:00.000Z" };
const PEDIDO = { id: "o1", phone: "5511900000000", lead_id: null, value: 150, created_at: "2026-12-07T17:30:00.000Z" };

const da = (pathname: string) => mundo.doBanco().filter((c) => c.url.pathname === pathname);
const filtros = (c: Chamada) => [...c.url.searchParams.entries()].map(([k, v]) => `${k}=${v}`);

beforeEach(() => {
  chamadas.length = 0;
  tabelas = {
    "GET /rest/v1/chat_sessions": [sessao("s1"), sessao("s2", { status: "desqualificado", fields: null, capture_id: null, label: null, reason: "Só pra família" })],
    "GET /rest/v1/site_captures": (c: Chamada) => ({
      status: 200,
      corpo: c.url.searchParams.has("phone_key") ? [{ id: "c1", phone_key: "1100000000", created_at: CADASTRO.created_at }] : [CADASTRO],
    }),
    "GET /rest/v1/leads": [],
    "GET /rest/v1/orders": [PEDIDO],
  };
});

test("listarConversas: loja, chat, período e situação na consulta; cadastro e pedido só da qualificada", async () => {
  const { conversas, cursor } = await listarConversas(LOJA, CHAT, FILTRO_PADRAO, AGORA);
  assert.equal(cursor, null);
  const [lista] = da("/rest/v1/chat_sessions");
  assert.deepEqual(
    filtros(lista).filter((f) => !f.startsWith("select=")),
    [
      `tenant_id=eq.${LOJA}`,
      `flow_id=eq.${CHAT}`,
      "created_at=gte.2026-12-01T03:00:00.000Z",
      "status=eq.qualificado",
      "order=created_at.desc,id.desc",
      `limit=${POR_PAGINA}`,
    ],
  );
  // Toda consulta a dado da loja leva a loja.
  for (const c of mundo.doBanco()) assert.equal(c.url.searchParams.get("tenant_id"), `eq.${LOJA}`, c.url.pathname);
  // O cadastro é buscado só pelo capture_id da qualificada.
  const [cadastro] = da("/rest/v1/site_captures").filter((c) => c.url.searchParams.has("id"));
  assert.equal(cadastro.url.searchParams.get("id"), "in.(c1)");
  assert.equal(conversas[0].cadastro?.whatsapp, "+5511900000000");
  assert.deepEqual(conversas[0].pedido, { valor: 150, pedidos: 1, primeiroEm: PEDIDO.created_at, cadastroEm: CADASTRO.created_at });
  assert.equal(conversas[1].cadastro, null);
  assert.equal(conversas[1].pedido, null);
});

test("listarConversas: largou, etiqueta, anúncio sem conjunto e cursor viram filtros do PostgREST", async () => {
  tabelas["GET /rest/v1/chat_sessions"] = [];
  await listarConversas(
    LOJA,
    CHAT,
    {
      ...FILTRO_PADRAO,
      situacao: "largou",
      etiqueta: "quente",
      anuncio: { campanha: "Atacado verão", conjunto: null, anuncio: "Vídeo kit" },
      cursor: { em: "2026-12-07T17:00:00.123456+00:00", id: "0f1e2d3c-4b5a-4968-8776-655443322110" },
    },
    AGORA,
  );
  const f = filtros(da("/rest/v1/chat_sessions")[0]);
  assert.ok(f.includes("status=eq.aberta"));
  assert.ok(f.includes("updated_at=lt.2026-12-07T17:30:00.000Z"));
  // Etiqueta só com qualificado.
  assert.ok(!f.some((x) => x.startsWith("label=")));
  assert.ok(f.includes("utm_campaign=eq.Atacado verão"));
  assert.ok(f.includes("utm_term=is.null"));
  assert.ok(f.includes("utm_content=eq.Vídeo kit"));
  assert.ok(
    f.includes(
      'or=(created_at.lt."2026-12-07T17:00:00.123456+00:00",and(created_at.eq."2026-12-07T17:00:00.123456+00:00",id.lt.0f1e2d3c-4b5a-4968-8776-655443322110))',
    ),
  );
  // Leva vazia: nenhuma consulta de cadastro ou pedido.
  assert.equal(da("/rest/v1/site_captures").length + da("/rest/v1/orders").length, 0);
});

test("listarConversas: com o filtro de pedido, lê mais levas e o cursor é a última sessão lida", async () => {
  const leva = (n: number) =>
    Array.from({ length: POR_PAGINA }, (_, i) =>
      sessao(`s${n}-${String(i).padStart(2, "0")}`, { capture_id: null, created_at: `2026-12-0${7 - n}T12:00:00.000Z` }),
    );
  let pedido = 0;
  tabelas["GET /rest/v1/chat_sessions"] = () => ({ status: 200, corpo: leva(pedido++) });
  const { conversas, cursor } = await listarConversas(LOJA, CHAT, { ...FILTRO_PADRAO, pedido: "com" }, AGORA);
  // Sem cadastro, ninguém tem pedido: 4 levas lidas, nada na página, e o cursor anda para depois da quarta.
  assert.equal(conversas.length, 0);
  assert.equal(da("/rest/v1/chat_sessions").length, 4);
  assert.deepEqual(cursor, { em: "2026-12-04T12:00:00.000Z", id: `s3-${POR_PAGINA - 1}` });
});

test("conversaDaLoja: loja, chat e id; sem linha, null", async () => {
  const c = await conversaDaLoja(LOJA, CHAT, "s1");
  assert.equal(c?.sessao.id, "s1");
  const f = filtros(da("/rest/v1/chat_sessions")[0]);
  assert.ok(f.includes(`tenant_id=eq.${LOJA}`) && f.includes(`flow_id=eq.${CHAT}`) && f.includes("id=eq.s1"));
  tabelas["GET /rest/v1/chat_sessions"] = [];
  assert.equal(await conversaDaLoja(LOJA, CHAT, "s9"), null);
});

test("contarConversas: três HEAD com count exato, e contagem ausente é erro", async () => {
  const pelaSituacao: Record<string, number> = { "eq.qualificado": 3, "eq.desqualificado": 5, "eq.aberta": 2 };
  tabelas["HEAD /rest/v1/chat_sessions"] = (c: Chamada) => ({
    status: 200,
    contentRange: `*/${pelaSituacao[c.url.searchParams.get("status") ?? ""]}`,
  });
  assert.deepEqual(await contarConversas(LOJA, CHAT, { desde: "2026-12-01T03:00:00.000Z", anuncio: null }, AGORA), {
    qualificados: 3,
    desqualificados: 5,
    largaram: 2,
  });
  const heads = da("/rest/v1/chat_sessions");
  assert.equal(heads.length, 3);
  for (const h of heads) assert.equal(h.url.searchParams.get("tenant_id"), `eq.${LOJA}`);
  tabelas["HEAD /rest/v1/chat_sessions"] = () => ({ status: 200 });
  await assert.rejects(contarConversas(LOJA, CHAT, { desde: "2026-12-01T03:00:00.000Z", anuncio: null }, AGORA), /sem contagem/);
});

test("opcoesDasConversas: etiquetas e anúncios distintos", async () => {
  tabelas["GET /rest/v1/chat_sessions"] = [
    { label: "quente", utm_campaign: "B", utm_term: null, utm_content: null },
    { label: null, utm_campaign: null, utm_term: null, utm_content: null },
    { label: "morna", utm_campaign: "B", utm_term: null, utm_content: null },
  ];
  assert.deepEqual(await opcoesDasConversas(LOJA, CHAT, "2026-12-01T03:00:00.000Z"), {
    etiquetas: ["morna", "quente"],
    anuncios: [
      { campanha: null, conjunto: null, anuncio: null },
      { campanha: "B", conjunto: null, anuncio: null },
    ],
  });
});

test("numerosDosChats: por chat, com a loja em cada consulta", async () => {
  tabelas["HEAD /rest/v1/chat_sessions"] = (c: Chamada) => ({ status: 200, contentRange: c.url.searchParams.has("status") ? "*/2" : "*/9" });
  tabelas["GET /rest/v1/chat_sessions"] = [{ created_at: "2026-12-07T17:00:00.000Z" }];
  const n = await numerosDosChats(LOJA, [CHAT], "2026-12-01T03:00:00.000Z");
  assert.deepEqual(n.get(CHAT), { conversas: 9, qualificados: 2, ultimaConversa: "2026-12-07T17:00:00.000Z" });
  for (const c of mundo.doBanco()) {
    assert.equal(c.url.searchParams.get("tenant_id"), `eq.${LOJA}`);
    assert.equal(c.url.searchParams.get("flow_id"), `eq.${CHAT}`);
  }
});
