import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import {
  cliquesSabidos, gravarCliques, motivoSemPalavra, motivosSemPalavra, preencherPalavras, trocarDias,
} from "./jornada-palavras";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const CONTA = "1000000001";

type Chamada = { metodo: string; caminho: string; busca: URLSearchParams; corpo: unknown };
let chamadas: Chamada[] = [];
/** Responde pelo pedido; sem resposta, lista vazia. */
let responder: (c: Chamada) => [number, unknown] | undefined = () => undefined;

const servidor = createServer((req, res) => {
  let corpo = "";
  req.on("data", (d) => (corpo += d));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://x");
    const c = { metodo: req.method ?? "", caminho: url.pathname.replace("/rest/v1/", ""), busca: url.searchParams, corpo: corpo ? JSON.parse(corpo) : null };
    chamadas.push(c);
    const [status, dados] = responder(c) ?? [200, []];
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
  });
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => servidor.close());
beforeEach(() => {
  chamadas = [];
  responder = () => undefined;
});

const daLoja = () => {
  for (const c of chamadas) {
    if (c.metodo === "POST") for (const l of c.corpo as { tenant_id: string }[]) assert.equal(l.tenant_id, LOJA);
    else assert.equal(c.busca.get("tenant_id"), `eq.${LOJA}`, `${c.metodo} ${c.caminho}`);
  }
};
const clique = (gclid: string, palavra: string | null = "vestido") => ({
  gclid, dia: "2026-12-23", campanhaId: "11", conjuntoId: "21", anuncioId: "31", palavra, correspondencia: palavra && "BROAD",
});

test("gravarCliques: upsert por loja e gclid, lotes de 500, gclid fora do formato fica de fora", async () => {
  const muitos = Array.from({ length: 501 }, (_, i) => clique(`g${i}`));
  await gravarCliques(LOJA, [...muitos, clique("a,b"), clique("")]);
  assert.deepEqual(chamadas.map((c) => (c.corpo as unknown[]).length), [500, 1]);
  assert.deepEqual([chamadas[0].metodo, chamadas[0].caminho, chamadas[0].busca.get("on_conflict")], ["POST", "google_click_keywords", "tenant_id,gclid"]);
  assert.deepEqual((chamadas[0].corpo as unknown[])[0], {
    tenant_id: LOJA, gclid: "g0", day: "2026-12-23", campaign_id: "11", adset_id: "21", ad_id: "31", keyword: "vestido", match_type: "BROAD",
  });
  daLoja();
});

test("gravarCliques: gclid repetido é uma linha; palavras que discordam viram nulo", async () => {
  const r = await gravarCliques(LOJA, [clique("igual"), clique("igual"), clique("briga"), clique("briga", "saia"), clique("briga"), clique("sem", null)]);
  const linhas = chamadas[0].corpo as { gclid: string; keyword: string | null; match_type: string | null }[];
  assert.deepEqual(linhas.map((l) => [l.gclid, l.keyword, l.match_type]), [["igual", "vestido", "BROAD"], ["briga", null, null], ["sem", null, null]]);
  assert.deepEqual([...r], [["igual", { palavra: "vestido", dia: "2026-12-23" }]]);
  assert.equal((await gravarCliques(LOJA, [])).size, 0);
  assert.equal(chamadas.length, 1);
});

const visita = (id: string, visitor_id: string, gclid: string, keyword: string | null = null, started_at = "2026-12-23T15:00:00+00:00") => ({
  id, visitor_id, gclid, keyword, started_at,
});
/** Clique de 23/12: o dono sai das visitas de 22/12 00:00 a 25/12 00:00 em São Paulo. */
const doDia = (palavra: string, dia = "2026-12-23") => ({ palavra, dia });

test("preencherPalavras: link copiado só preenche o navegador mais velho; a palavra do link fica; a venda volta para a fila", async () => {
  responder = ({ metodo, caminho }) => {
    if (metodo === "GET" && caminho === "journey_visits") {
      // Em ordem de chegada: o navegador "dono" é o primeiro.
      return [200, [visita("v1", "dono", "g1"), visita("v2", "amigo", "g1"), visita("v3", "dono", "g1", "da-url"), visita("v4", "outro", "g2")]];
    }
    if (caminho === "journey_sale_credits") return [200, [{ sale_id: "s1" }, { sale_id: "s1" }]];
    return undefined;
  };
  const marcadas = await preencherPalavras(LOJA, new Map([["g1", doDia("vestido")], ["g2", doDia("x".repeat(400))], ["a,b", doDia("nada")]]));
  assert.equal(marcadas, 1);
  daLoja();

  const [leitura] = chamadas;
  assert.equal(leitura.busca.get("gclid"), "in.(g1,g2)");
  assert.equal(leitura.busca.get("order"), "started_at.asc,id.asc");
  assert.equal(leitura.busca.get("started_at"), "gte.2026-12-22T00:00:00-03:00");

  const nas = chamadas.filter((c) => c.metodo === "PATCH" && c.caminho === "journey_visits");
  assert.deepEqual(nas.map((c) => [c.busca.get("id"), c.busca.get("keyword"), c.corpo]), [
    ["in.(v1)", "is.null", { keyword: "vestido" }],
    ["in.(v4)", "is.null", { keyword: "x".repeat(300) }],
  ]);

  const creditos = chamadas.find((c) => c.caminho === "journey_sale_credits")!;
  // Todas as visitas do dono, também a que já tinha palavra: a rodada que morreu no meio se recupera.
  assert.equal(creditos.busca.get("visit_id"), "in.(v1,v3,v4)");
  assert.equal(creditos.busca.get("keyword"), "is.null");

  const venda = chamadas.filter((c) => c.caminho === "journey_sales");
  assert.equal(venda.length, 1);
  assert.equal(venda[0].busca.get("id"), "in.(s1)");
  const corpo = venda[0].corpo as Record<string, unknown>;
  assert.deepEqual(Object.keys(corpo).sort(), ["credited_at", "updated_at"]);
  assert.equal(corpo.credited_at, null);
  assert.ok(!Number.isNaN(Date.parse(String(corpo.updated_at))));
});

test("preencherPalavras: o dono é a visita mais velha perto do dia do clique; sem visita ali, ninguém", async () => {
  responder = ({ metodo, caminho }) =>
    metodo === "GET" && caminho === "journey_visits"
      ? [200, [
          // Antes da janela de g1 (mas dentro da leitura, por causa de g0).
          visita("velha", "forjado", "g1", null, "2026-12-22T02:59:59+00:00"),
          visita("dono", "dono", "g1", null, "2026-12-22T03:00:00+00:00"),
          visita("copia", "amigo", "g1", null, "2026-12-23T15:00:00+00:00"),
          visita("volta", "dono", "g1", null, "2027-01-10T15:00:00+00:00"),
          // g2: a primeira visita chega depois da janela, que fecha em 25/12 00:00 SP.
          visita("tarde", "tarde", "g2", null, "2026-12-25T03:00:00+00:00"),
          visita("tarde2", "tarde", "g2", null, "2026-12-26T03:00:00+00:00"),
        ]]
      : undefined;
  await preencherPalavras(LOJA, new Map([["g0", doDia("meia", "2026-12-20")], ["g1", doDia("vestido")], ["g2", doDia("saia")]]));
  assert.equal(chamadas[0].busca.get("started_at"), "gte.2026-12-19T00:00:00-03:00");
  assert.deepEqual(chamadas.filter((c) => c.metodo === "PATCH").map((c) => [c.busca.get("id"), c.corpo]), [["in.(dono,volta)", { keyword: "vestido" }]]);
});

test("preencherPalavras: lê as visitas em páginas, para em 5 mil, e sem palavra não consulta", async () => {
  assert.equal(await preencherPalavras(LOJA, new Map()), 0);
  assert.equal(chamadas.length, 0);
  const pagina = Array.from({ length: 1000 }, (_, i) => visita(`v${i}`, "dono", "g1", "da-url"));
  responder = ({ caminho, busca }) => (caminho === "journey_visits" ? [200, busca.get("offset") === "0" ? pagina : [visita("fim", "dono", "g1")]] : undefined);
  await preencherPalavras(LOJA, new Map([["g1", doDia("vestido")]]));
  assert.deepEqual(chamadas.filter((c) => c.metodo === "GET" && c.caminho === "journey_visits").map((c) => c.busca.get("offset")), ["0", "1000"]);
  assert.equal(chamadas.find((c) => c.metodo === "PATCH")?.busca.get("id"), "in.(fim)");
  // 1.001 visitas do dono: os créditos em lotes de 100.
  assert.equal(chamadas.filter((c) => c.caminho === "journey_sale_credits").length, 11);

  chamadas = [];
  responder = ({ caminho }) => (caminho === "journey_visits" ? [200, pagina] : undefined);
  await preencherPalavras(LOJA, new Map([["g1", doDia("vestido")]]));
  assert.equal(chamadas.filter((c) => c.metodo === "GET" && c.caminho === "journey_visits").length, 5);
});

test("cliquesSabidos: só os cliques com palavra desde o dia, da tabela do Google, em páginas", async () => {
  const linha = (gclid: string) => ({ gclid, keyword: "vestido", day: "2026-12-22" });
  responder = ({ busca }) => [200, busca.get("offset") === "0" ? Array.from({ length: 1000 }, (_, i) => linha(`g${i}`)) : [linha("fim")]];
  const r = await cliquesSabidos(LOJA, "2026-12-21");
  assert.equal(r.size, 1001);
  assert.deepEqual(r.get("fim"), { palavra: "vestido", dia: "2026-12-22" });
  const [c] = chamadas;
  assert.equal(c.caminho, "google_click_keywords");
  assert.deepEqual([c.busca.get("day"), c.busca.get("keyword"), c.busca.get("order")], ["gte.2026-12-21", "not.is.null", "day.asc,gclid.asc"]);
  daLoja();
});

const palavra = (campanhaId: string) => ({ dia: "2026-12-20", campanhaId, conjuntoId: "21", palavra: "vestido", correspondencia: "BROAD", custo: 1.5, impressoes: 10, cliques: 2 });

/** O texto é de quem pesquisa: tem de ir só em `.eq`. */
const ESTRANHO = 'saia "curta", (nova).';
const guardada = (keyword: string, o: object = {}) => ({ day: "2026-12-20", campaign_id: "11", adset_id: "21", keyword, match_type: "BROAD", ...o });

test("trocarDias: grava por cima primeiro, depois apaga só o que não veio, linha a linha", async () => {
  responder = ({ metodo, caminho }) => {
    if (caminho === "ad_entities") return [200, [{ external_id: "11" }, { external_id: "12" }]];
    if (metodo === "GET") return [200, [guardada("vestido"), guardada(ESTRANHO), guardada("vestido", { match_type: "EXACT", campaign_id: "13" })]];
    return undefined;
  };
  await trocarDias(LOJA, "ad_keywords_daily", CONTA, "2026-12-18", "2026-12-24", [palavra("11"), palavra("13")]);
  daLoja();
  const [grava, entidades, le, ...apaga] = chamadas;
  assert.deepEqual([grava.metodo, grava.caminho, grava.busca.get("on_conflict")], ["POST", "ad_keywords_daily", "tenant_id,day,campaign_id,adset_id,keyword,match_type"]);
  assert.deepEqual((grava.corpo as unknown[])[0], {
    tenant_id: LOJA, day: "2026-12-20", campaign_id: "11", adset_id: "21", keyword: "vestido", match_type: "BROAD", cost: 1.5, impressions: 10, clicks: 2,
  });
  assert.deepEqual(["platform", "kind", "account_id"].map((k) => entidades.busca.get(k)), ["eq.google", "eq.campanha", `eq.${CONTA}`]);
  assert.deepEqual([le.metodo, le.busca.getAll("day"), le.busca.get("campaign_id")], ["GET", ["gte.2026-12-18", "lte.2026-12-24"], "in.(11,12,13)"]);
  assert.deepEqual(apaga.map((c) => [c.metodo, ...["day", "campaign_id", "adset_id", "keyword", "match_type"].map((k) => c.busca.get(k))]), [
    ["DELETE", "eq.2026-12-20", "eq.11", "eq.21", `eq.${ESTRANHO}`, "eq.BROAD"],
    ["DELETE", "eq.2026-12-20", "eq.13", "eq.21", "eq.vestido", "eq.EXACT"],
  ]);
});

const termo = (texto: string) => ({ dia: "2026-12-20", campanhaId: "11", conjuntoId: "21", termo: texto, custo: 1, impressoes: 2, cliques: 1 });

test("trocarDias: termos em lotes de 500; a gravação que falha não apaga nada; sem campanha, não lê", async () => {
  await trocarDias(LOJA, "search_terms_daily", CONTA, "2026-12-18", "2026-12-24", []);
  assert.deepEqual(chamadas.map((c) => c.caminho), ["ad_entities"]);
  chamadas = [];
  await trocarDias(LOJA, "search_terms_daily", CONTA, "2026-12-18", "2026-12-24", Array.from({ length: 501 }, (_, i) => termo(`vestido ${i}`)));
  const gravou = chamadas.filter((c) => c.metodo === "POST");
  assert.deepEqual(gravou.map((c) => (c.corpo as unknown[]).length), [500, 1]);
  assert.equal(gravou[0].busca.get("on_conflict"), "tenant_id,day,campaign_id,adset_id,term");
  assert.equal((gravou[0].corpo as { term: string }[])[0].term, "vestido 0");

  chamadas = [];
  responder = ({ metodo }) => (metodo === "POST" ? [500, { code: "57014" }] : undefined);
  await assert.rejects(trocarDias(LOJA, "search_terms_daily", CONTA, "2026-12-18", "2026-12-24", [termo("saia")]), /^Error: search_terms_daily: 57014$/);
  assert.deepEqual(chamadas.map((c) => c.metodo), ["POST"]);
});

const AGORA = new Date("2026-12-24T12:00:00Z");
const de = (o: Partial<{ gclid: string | null; gbraid: string | null; wbraid: string | null; em: string }> = {}) => ({
  gclid: "g", gbraid: null, wbraid: null, em: "2026-12-10T12:00:00Z", ...o,
});

test("motivoSemPalavra: cada caso", () => {
  assert.equal(motivoSemPalavra(de({ gclid: null, gbraid: "b" }), undefined, AGORA), "iphone");
  assert.equal(motivoSemPalavra(de({ gclid: null, wbraid: "w" }), undefined, AGORA), "iphone");
  assert.equal(motivoSemPalavra(de(), { keyword: null }, AGORA), "sem_palavra");
  assert.equal(motivoSemPalavra(de(), { keyword: "vestido" }, AGORA), "link_repetido");
  // Só ontem e hoje (dias de São Paulo) voltam a ser lidos.
  assert.equal(motivoSemPalavra(de({ em: "2026-12-23T03:00:00Z" }), undefined, AGORA), "esperando");
  assert.equal(motivoSemPalavra(de({ em: "2026-12-23T02:59:59Z" }), undefined, AGORA), "nao_encontrado");
});

test("motivosSemPalavra: conta as visitas do período sem palavra com algum id do Google", async () => {
  const v = (id: string, o: object) => ({ id, gclid: null, gbraid: null, wbraid: null, started_at: "2026-12-10T12:00:00+00:00", ...o });
  responder = ({ caminho }) =>
    caminho === "journey_visits"
      ? [200, [v("1", { gbraid: "b" }), v("2", { gclid: "g1" }), v("3", { gclid: "g1" }), v("4", { gclid: "g2" }), v("5", { gclid: "g3" })]]
      : [200, [{ gclid: "g1", keyword: null }, { gclid: "g2", keyword: "vestido" }]];
  assert.deepEqual(await motivosSemPalavra(LOJA, new Date("2026-12-01T03:00:00Z"), new Date("2026-12-24T03:00:00Z"), AGORA), {
    iphone: 1, sem_palavra: 2, link_repetido: 1, esperando: 0, nao_encontrado: 1,
  });
  daLoja();
  const [visitas] = chamadas;
  assert.equal(visitas.busca.get("keyword"), "is.null");
  assert.deepEqual(visitas.busca.getAll("started_at"), ["gte.2026-12-01T03:00:00.000Z", "lt.2026-12-24T03:00:00.000Z"]);
  assert.equal(visitas.busca.get("or"), "(gclid.not.is.null,gbraid.not.is.null,wbraid.not.is.null)");
});

test("erro do banco sobe só com a tabela e o código", async () => {
  responder = () => [400, { code: "22023", message: "dado de Loja Exemplo" }];
  await assert.rejects(gravarCliques(LOJA, [clique("g")]), /^Error: google_click_keywords: 22023$/);
  await assert.rejects(preencherPalavras(LOJA, new Map([["g", doDia("x")]])), /^Error: journey_visits: 22023$/);
  await assert.rejects(trocarDias(LOJA, "search_terms_daily", CONTA, "2026-12-18", "2026-12-24", []), /^Error: ad_entities: 22023$/);
});
