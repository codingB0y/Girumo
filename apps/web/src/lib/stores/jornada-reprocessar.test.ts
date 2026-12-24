import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { sha256Hex } from "@/lib/meta/dados-do-cliente";

import { cadastrosDaPagina, cadastrosDoSite, apagarVisitantesSemPessoa, comVisitaMedida, conversasMarcadasSemCadastro, conversas, lerReprocesso, lojasComReprocessoPendente, telefonesEsquecidos, visitantesDasChaves, type CadastroAntigo } from "./jornada-reprocessar";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const EM = "2026-12-24T10:00:00.123456+00:00";
const JANELA = { desde: "2026-12-01T00:00:00.000Z", ate: "2026-12-24T12:00:00.000Z" };
let chamadas: { tabela: string; busca: URLSearchParams; metodo: string }[] = [];
let tabelas: Record<string, unknown[]> = {};
let erro: string | null = null;
const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const tabela = url.pathname.replace("/rest/v1/", "");
  chamadas.push({ tabela, busca: url.searchParams, metodo: req.method ?? "" });
  if (tabela === erro) return res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ code: "57014", message: "+5511900000001" }));
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(tabelas[tabela] ?? []));
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => servidor.close());
beforeEach(() => {
  chamadas = [];
  tabelas = {};
  erro = null;
});
const soDaLoja = () => assert.ok(chamadas.every((c) => c.busca.get("tenant_id") === `eq.${LOJA}`), JSON.stringify(chamadas));
const UTMS = { utm_source: "ig", utm_medium: null, utm_campaign: "verao", utm_content: null, utm_term: null };
const utm = { source: "ig", medium: null, campaign: "verao", content: null, term: null };

test("cadastros do site: da loja, na janela, em ordem estável, depois do ponto exato", async () => {
  tabelas.site_captures = [{ id: "c1", created_at: EM, whatsapp: "+5511900000001", source: "chat", chat_session_id: null, page_url: "https://loja-exemplo.com.br/", referrer: null, ...UTMS, fbclid: "f", fbc: null, fbp: "b", forgotten_at: null }];
  assert.deepEqual(await cadastrosDoSite(LOJA, JANELA, { em: EM, id: "c0" }, 100), [{
    id: "c1", em: EM, telefone: "+5511900000001", fbp: "b", daConversa: true, esquecido: false,
    origem: { pagina: "https://loja-exemplo.com.br/", referrer: null, utm, x: { fbclid: "f", fbp: "b" } },
  }]);
  const { busca } = chamadas[0];
  assert.deepEqual(busca.getAll("created_at"), [`gte.${JANELA.desde}`, `lte.${JANELA.ate}`]);
  assert.deepEqual([busca.get("order"), busca.get("limit"), busca.get("or")], ["created_at.asc,id.asc", "100", `(created_at.gt."${EM}",and(created_at.eq."${EM}",id.gt.c0))`]);
  soDaLoja();
});

test("cadastros da página: telefone do contato e endereço público da página, tudo filtrado pela loja", async () => {
  tabelas.lp_captures = [{ id: "l1", created_at: EM, contact_id: "k1", landing_page_id: "p1", referrer: null, ...UTMS, fbclid: null, gclid: "g", ttclid: null, forgotten_at: EM }];
  tabelas.lp_contacts = [{ id: "k1", whatsapp: "+5511900000001" }];
  tabelas.landing_pages = [{ id: "p1", slug: "kit-azul" }];
  const [l] = await cadastrosDaPagina(LOJA, JANELA, null, 100);
  assert.deepEqual([l.telefone, l.esquecido], ["+5511900000001", true]);
  assert.match(l.origem.pagina ?? "", /^https?:\/\/[^/]+\/p\/kit-azul$/);
  assert.deepEqual(l.origem.x, { gclid: "g" });
  assert.equal(chamadas.length, 3);
  soDaLoja();
});

test("conversas: a primeira página da visita, e telefone só na qualificada com cadastro", async () => {
  const sessao = { created_at: EM, page_url: "https://loja-exemplo.com.br/b", entry_url: "https://loja-exemplo.com.br/a", referrer: null, ...UTMS, fbclid: null, gclid: null, fbc: null, fbp: null };
  tabelas.chat_sessions = [
    { id: "s1", status: "qualificado", capture_id: "c1", ...sessao, forgotten_at: EM }, { id: "s2", status: "desqualificado", capture_id: null, ...sessao, entry_url: null, forgotten_at: null },
    { id: "s3", status: "qualificado", capture_id: "c1", ...sessao, ended_at: "2026-12-24T11:00:00+00:00", forgotten_at: EM },
  ];
  tabelas.site_captures = [{ id: "c1", whatsapp: "+5511900000001" }];
  const lidas = await conversas(LOJA, JANELA, null, 100);
  assert.deepEqual(lidas.map((l) => l.esquecido), [true, false, false], "a que terminou com cadastro depois do esquecimento vale");
  assert.deepEqual(lidas.map((l) => [l.telefone, l.origem.pagina]), [["+5511900000001", "https://loja-exemplo.com.br/a"], [null, "https://loja-exemplo.com.br/b"], ["+5511900000001", "https://loja-exemplo.com.br/a"]]);
  soDaLoja();
});

const linha = (id: string, muda: Partial<CadastroAntigo> = {}): CadastroAntigo => ({
  id, em: "2026-12-10T10:00:00+00:00", telefone: null, fbp: null, daConversa: false, esquecido: false, origem: { pagina: null, referrer: null, utm, x: {} }, ...muda,
});

test("visita medida: da mesma pessoa ou do mesmo navegador, na hora do cadastro; a retroativa não conta", async () => {
  tabelas.journey_keys = [{ value: "1100000001", person_id: "p1" }, { value: "1100000002", person_id: "p2" }];
  tabelas.journey_visits = [
    { id: "v1", person_id: "p1", fbp: null, started_at: "2026-12-10T09:50:00+00:00", last_at: "2026-12-10T10:01:00+00:00" },
    { id: "v2", person_id: "p2", fbp: null, started_at: "2026-12-10T11:00:00+00:00", last_at: "2026-12-10T11:01:00+00:00" },
    { id: "v3", person_id: null, fbp: "b3", started_at: "2026-12-09T11:00:00+00:00", last_at: "2026-12-09T11:01:00+00:00" },
  ];
  const achados = await comVisitaMedida(LOJA, "site", [
    linha("a", { telefone: "+5511900000001" }), linha("b", { telefone: "+5511900000002" }), linha("c", { fbp: "b3" }), linha("d", { fbp: "outro" }),
  ]);
  assert.deepEqual([...achados].sort(), ["a", "c"]);
  assert.ok(chamadas.filter((c) => c.tabela === "journey_visits").every((c) => c.busca.get("origin") === "neq.retroativo"));
  assert.ok(!chamadas.some((c) => c.tabela === "journey_events"));
  soDaLoja();
});

test("visita medida da conversa: pelo evento que ela gravou", async () => {
  const chave = sha256Hex("chat:s1").slice(0, 16);
  tabelas.journey_events = [{ event_key: chave }];
  assert.deepEqual([...(await comVisitaMedida(LOJA, "chat", [linha("s1"), linha("s2")]))], ["s1"]);
  soDaLoja();
});

test("esquecidas: o telefone do contato do Bling com a hora, e o da venda à mão para sempre", async () => {
  tabelas.journey_sales = [
    { bling_order_id: 1, order_id: null, forgotten_at: "2026-12-20T10:00:00+00:00" }, { bling_order_id: null, order_id: "o1", forgotten_at: "2026-12-20T10:00:00+00:00" },
  ];
  tabelas.bling_orders = [{ bling_order_id: 1, bling_contact_id: 9, kind: "venda", situacao_id: 9, order_date: null, total: 1, order_id: null, first_seen_at: EM, sale_at: null, updated_at: EM }];
  tabelas.bling_contacts = [{ bling_contact_id: 9, phone_key: "1100000001" }];
  tabelas.orders = [{ id: "o1", value: 1, created_at: EM, lead_id: null, phone: "5511900000002" }];
  assert.deepEqual(await telefonesEsquecidos(LOJA), new Map([["1100000001", Date.parse("2026-12-20T10:00:00Z")], ["1100000002", Infinity]]));
  soDaLoja();
});

test("erro do banco sobe só com o código", async () => {
  for (const [tabela, ler] of [
    ["site_captures", () => cadastrosDoSite(LOJA, JANELA, null, 1)], ["lp_captures", () => cadastrosDaPagina(LOJA, JANELA, null, 1)],
    ["chat_sessions", () => conversas(LOJA, JANELA, null, 1)], ["journey_visits", () => comVisitaMedida(LOJA, "site", [linha("a", { fbp: "x" })])],
  ] as const) {
    erro = tabela;
    await assert.rejects(ler, { message: `${tabela}: 57014` });
  }
});

test("`_fbp` comprido vai em lotes que cabem na URL", async () => {
  await comVisitaMedida(LOJA, "site", Array.from({ length: 100 }, (_, i) => linha(`l${i}`, { fbp: `fb.1.${"9".repeat(200)}${i}` })));
  const tamanhos = chamadas.filter((c) => c.tabela === "journey_visits").map((c) => String(c.busca).length);
  assert.ok(tamanhos.length > 1);
  assert.ok(Math.max(...tamanhos) < 8_000, String(Math.max(...tamanhos)));
});

test("os navegadores das chaves do reprocessamento, e apagar os sem pessoa: tudo da loja, em lotes", async () => {
  tabelas.journey_visitors = [{ visitor_key: "a", person_id: null }, { visitor_key: "b", person_id: "p1" }];
  const chaves = Array.from({ length: 101 }, (_, i) => `k${i}`);
  assert.deepEqual((await visitantesDasChaves(LOJA, chaves)).slice(0, 2), [{ chave: "a", pessoaId: null }, { chave: "b", pessoaId: "p1" }]);
  assert.equal(chamadas.length, 2);
  await apagarVisitantesSemPessoa(LOJA, ["a"]);
  const apagou = chamadas[2];
  assert.deepEqual([apagou.metodo, apagou.busca.get("visitor_key"), apagou.busca.get("person_id")], ["DELETE", 'in.(a)', "is.null"]);
  soDaLoja();
  erro = "journey_visitors";
  await assert.rejects(visitantesDasChaves(LOJA, ["a"]), { message: "journey_visitors: 57014" });
  await assert.rejects(apagarVisitantesSemPessoa(LOJA, ["a"]), { message: "journey_visitors: 57014" });
});

test("lojas com a volta por fazer: uma leitura por lote de 100, sem as terminadas e as paradas, na mesma ordem", async () => {
  const lojas = Array.from({ length: 101 }, (_, i) => `l${i}`);
  tabelas.journey_sources = [{ tenant_id: "l1", state: { etapa: "fim", dias: 90 } }, { tenant_id: "l4", state: { etapa: "fim", dias: 7 } }, { tenant_id: "l2", state: { etapa: "site", parou: true } }, { tenant_id: "l3", state: { etapa: "site" } }];
  const pendentes = await lojasComReprocessoPendente(lojas);
  assert.deepEqual([pendentes.length, pendentes.slice(0, 3)], [99, ["l0", "l3", "l4"]]);
  assert.equal(chamadas.length, 2);
  assert.ok(chamadas.every((c) => c.metodo === "GET" && c.busca.get("source") === "eq.reprocessar" && c.busca.get("tenant_id")?.startsWith("in.(")));
  erro = "journey_sources";
  await assert.rejects(lojasComReprocessoPendente(lojas), { message: "journey_sources: 57014" });
});

test("a linha do reprocessamento de uma loja, para o admin", async () => {
  assert.equal(await lerReprocesso(LOJA), null);
  tabelas.journey_sources = [{ state: { etapa: "fim", dias: 90, trava: "t" }, last_ok_at: EM, last_error: null }];
  assert.deepEqual(await lerReprocesso(LOJA), { etapa: "fim", parou: false, ultimoOk: EM, erro: null });
  assert.equal(chamadas.at(-1)?.busca.get("source"), "eq.reprocessar");
  soDaLoja();
});

test("conversas marcadas e sem cadastro: da loja, na janela", async () => {
  tabelas.chat_sessions = [{ id: "c1" }];
  assert.deepEqual(await conversasMarcadasSemCadastro(LOJA, JANELA), ["c1"]);
  const { busca } = chamadas[0];
  assert.deepEqual([busca.get("forgotten_at"), busca.get("capture_id")], ["not.is.null", "is.null"]);
  assert.deepEqual(busca.getAll("created_at"), [`gte.${JANELA.desde}`, `lte.${JANELA.ate}`]);
  soDaLoja();
});
