import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

import { pesquisar } from "@/lib/google-ads/api";
import type { TokenDaLoja } from "@/lib/google-ads/token";
import { motivoSemDado } from "@/lib/jornada/vendas/rodada";
import { diasEntre } from "@/lib/resultados/periodo-anuncios";
import type { ConexaoGoogleAds } from "@/lib/stores/googleads-conexoes";
import type { Clique, LinhaDaPalavra, LinhaDoTermo } from "@/lib/stores/jornada-palavras";

import { criarTarefaGoogle } from "./google";
import { criarTarefaPalavras, type DepsDasPalavras } from "./palavras";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const CONTA = "1000000001";
const AGORA = new Date("2026-12-24T12:00:00Z");
const RECONECTAR = "O Google pediu para conectar de novo.";
/** O estado de quem já leu tudo hoje: ontem, hoje e uma fatia. */
const EM_DIA = {
  conta: CONTA, ultimo: "2026-12-24", historico: "2026-09-26", alvo: "2026-09-26", trinta: "2026-12-24",
  cliques: { de: "2026-09-26", ate: "2026-12-23" },
};

const CONEXAO: ConexaoGoogleAds = {
  tenantId: LOJA, status: "ativa", refreshTokenEnc: "v1.selado", email: "pessoa@exemplo.com.br", customerId: CONTA,
  loginCustomerId: null, customerName: "Loja Exemplo", ultimoErro: null, conectadaPor: "usuario-1",
};
const comToken = (o: Partial<ConexaoGoogleAds> = {}): TokenDaLoja => ({ ok: true, token: "access-secreto", conexao: { ...CONEXAO, ...o } });

type Consulta = "cliques" | "palavras" | "termos";
type Pedido = { consulta: Consulta; de: string; ate: string; query: string };
type Resposta = { results?: unknown[]; nextPageToken?: string } | Response;

const doClique = (dia: string, gclid: string, texto?: string) => ({
  clickView: { gclid, adGroupAd: "customers/1000000001/adGroupAds/21~31", keywordInfo: texto ? { text: texto, matchType: "PHRASE" } : undefined },
  campaign: { id: "11" }, adGroup: { id: "21" }, segments: { date: dia },
});
const numeros = (costMicros?: string, clicks = "1", impressions = "10") => ({ costMicros, clicks, impressions });
const daPalavra = (dia: string, texto: string, metrics: object) => ({
  segments: { date: dia }, campaign: { id: "11" }, adGroup: { id: "21" }, adGroupCriterion: { keyword: { text: texto, matchType: "BROAD" } }, metrics,
});
const doTermo = (dia: string, termo: string, metrics: object) => ({
  segments: { date: dia }, campaign: { id: "11" }, adGroup: { id: "21" }, searchTermView: { searchTerm: termo }, metrics,
});
const erro = (status: number, codigo: string) =>
  Response.json({ error: { status: "X", message: `mensagem-do-google ${CONTA}`, details: [{ errors: [{ errorCode: { e: codigo } }] }] } }, { status });

function mundo(
  google: (p: Pedido) => Resposta | undefined = () => undefined,
  o: { token?: (vez: number) => TokenDaLoja; estado?: Record<string, unknown>; sabidos?: string[] } = {},
) {
  const w = {
    pedidos: [] as Pedido[],
    opcoes: [] as { maximoDePaginas?: number; tetoBytes?: number }[],
    /** A ordem do que foi feito no banco. */
    passos: [] as string[],
    cliques: [] as Clique[],
    preenchidas: [] as [string, { palavra: string; dia: string }][][],
    trocas: [] as { tabela: string; conta: string; de: string; ate: string; linhas: readonly (LinhaDaPalavra | LinhaDoTermo)[] }[],
    marcas: [] as unknown[],
    reautorizar: [] as unknown[],
    estado: (o.estado ?? EM_DIA) as Record<string, unknown>,
    cursor: null as string | null,
    rodar: (acabou: () => boolean = () => false) =>
      criarTarefaPalavras(deps).rodar({
        tenantId: LOJA, agora: AGORA, cursor: w.cursor, estado: w.estado, acabou,
        avancar: async (cursor, estado) => {
          w.passos.push("avancar");
          w.cursor = cursor;
          w.estado = JSON.parse(JSON.stringify(estado));
        },
      }),
  };
  let vez = 0;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const { query } = JSON.parse(String(init.body)) as { query: string };
    const consulta: Consulta = query.includes("FROM click_view") ? "cliques" : query.includes("FROM keyword_view") ? "palavras" : "termos";
    const [, de = "", ate = ""] = /BETWEEN '([^']+)' AND '([^']+)'/.exec(query) ?? /date = '([^']+)'()/.exec(query) ?? [];
    const p = { consulta, de, ate: ate || de, query };
    w.pedidos.push(p);
    w.passos.push(`google ${consulta}`);
    const r = google(p) ?? {};
    return r instanceof Response ? r : Response.json(r);
  }) as unknown as typeof fetch;
  const deps: DepsDasPalavras = {
    token: async () => o.token?.(vez++) ?? comToken(),
    pesquisar: (token, p, opcoes) => {
      w.opcoes.push({ maximoDePaginas: p.maximoDePaginas, tetoBytes: opcoes?.tetoBytes });
      return pesquisar(token, p, { ...opcoes, fetchImpl, env: {} });
    },
    marcarReautorizar: async (...a) => void w.reautorizar.push(a),
    marcarConta: async (...a) => void w.marcas.push(a),
    cliquesSabidos: async (tenantId, desdeDia) => {
      assert.equal(tenantId, LOJA);
      w.passos.push(`sabidos ${desdeDia}`);
      return new Map((o.sabidos ?? []).map((g) => [g, { palavra: `guardada-${g}`, dia: desdeDia }]));
    },
    gravarCliques: async (tenantId, cliques) => {
      assert.equal(tenantId, LOJA);
      w.passos.push("gravarCliques");
      w.cliques.push(...cliques);
      return new Map(cliques.flatMap((c) => (c.palavra ? [[c.gclid, { palavra: c.palavra, dia: c.dia }] as const] : [])));
    },
    preencherPalavras: async (_t, palavras) => {
      w.passos.push("preencher");
      w.preenchidas.push([...palavras]);
      return 0;
    },
    trocarDias: async (tenantId, tabela, conta, de, ate, linhas) => {
      assert.equal(tenantId, LOJA);
      w.passos.push(`trocar ${tabela}`);
      w.trocas.push({ tabela, conta, de, ate, linhas });
    },
    aprenderNomes: async (tenantId) => {
      assert.equal(tenantId, LOJA);
      w.passos.push("aprender");
      return 0;
    },
  };
  return w;
}

let logs: string[] = [];
beforeEach((t) => {
  logs = [];
  (t as TestContext).mock.method(console, "error", (...a: unknown[]) => void logs.push(a.map(String).join(" ")));
});

test("prazo: cabe junto com o do gasto nos 240 s da rodada", () => {
  const tarefas = [criarTarefaGoogle(), criarTarefaPalavras()];
  assert.deepEqual(tarefas.map((t) => [t.fonte, t.prazoMs]), [["google_ads", 140_000], ["google_palavras", 100_000]]);
});

test("rodada comum: primeiro o que o banco já sabe, depois ontem, hoje e a fatia do custo", async () => {
  const w = mundo(({ consulta, de }) => (consulta === "cliques" ? { results: [doClique(de, `g-${de}`, "vestido"), doClique(de, `p-${de}`)] } : undefined), { sabidos: ["velho"] });
  assert.deepEqual(await w.rodar(), { feitas: 4, aviso: null });
  assert.deepEqual(w.passos.slice(0, 8), [
    "sabidos 2026-12-21", "preencher",
    "google cliques", "gravarCliques", "preencher", "avancar", "google cliques", "gravarCliques",
  ]);
  assert.deepEqual(w.preenchidas.slice(0, 2), [[["velho", { palavra: "guardada-velho", dia: "2026-12-21" }]], [["g-2026-12-23", { palavra: "vestido", dia: "2026-12-23" }]]]);
  assert.deepEqual(w.pedidos.map((p) => [p.consulta, p.de, p.ate]), [
    ["cliques", "2026-12-23", "2026-12-23"], ["cliques", "2026-12-24", "2026-12-24"],
    ["palavras", "2026-12-18", "2026-12-24"], ["termos", "2026-12-18", "2026-12-24"],
  ]);
  for (const o of w.opcoes) assert.deepEqual(o, { maximoDePaginas: 50, tetoBytes: 32 * 1024 * 1024 });
  assert.match(w.pedidos[0].query, /WHERE segments\.date = '2026-12-23'$/);
  assert.match(w.pedidos[3].query, /AND metrics\.clicks > 0$/);
  assert.deepEqual(w.cliques[0], {
    gclid: "g-2026-12-23", dia: "2026-12-23", campanhaId: "11", conjuntoId: "21", anuncioId: "31", palavra: "vestido", correspondencia: "PHRASE",
  });
  assert.deepEqual([w.cliques[1].palavra, w.cliques[1].correspondencia], [null, null]);
  assert.deepEqual(w.trocas.map((t) => [t.tabela, t.conta, t.de, t.ate]), [
    ["ad_keywords_daily", CONTA, "2026-12-18", "2026-12-24"], ["search_terms_daily", CONTA, "2026-12-18", "2026-12-24"],
  ]);
  assert.deepEqual(w.estado, EM_DIA);
  assert.deepEqual([w.marcas, logs], [[], []]);
});

test("os nomes das campanhas: uma vez, depois de tudo o que foi lido, também quando um passo falha ou o prazo acaba", async () => {
  const vezes = (w: ReturnType<typeof mundo>) => w.passos.filter((p) => p === "aprender").length;
  const w = mundo();
  await w.rodar();
  assert.deepEqual([w.passos.at(-1), vezes(w)], ["aprender", 1]);

  const recusado = mundo(({ consulta }) => (consulta === "termos" ? erro(400, "UNRECOGNIZED_FIELD") : undefined));
  await assert.rejects(recusado.rodar());
  assert.deepEqual([recusado.passos.at(-1), vezes(recusado)], ["aprender", 1]);
  const semPrazo = mundo();
  await semPrazo.rodar(() => true);
  assert.deepEqual([semPrazo.passos.at(-1), vezes(semPrazo)], ["aprender", 1]);

  // Login perdido e cota param a rodada na hora.
  for (const resposta of [() => erro(401, "OAUTH_TOKEN_REVOKED"), () => erro(429, "RESOURCE_EXHAUSTED")]) {
    const parado = mundo(resposta);
    await parado.rodar().catch(() => {});
    assert.equal(vezes(parado), 0);
  }
});

test("Performance Max: clique só com gclid e dia", async () => {
  const w = mundo(({ consulta, de }) => (consulta === "cliques" && de === "2026-12-24" ? { results: [{ clickView: { gclid: "pm" }, segments: { date: de } }] } : undefined));
  await w.rodar();
  assert.deepEqual(w.cliques, [{ gclid: "pm", dia: "2026-12-24", campanhaId: null, conjuntoId: null, anuncioId: null, palavra: null, correspondencia: null }]);
});

test("palavra e termo: repetidos somam em micros, linha zerada sai, telefone some e só entra termo clicado", async () => {
  const w = mundo(({ consulta }) => {
    if (consulta === "palavras") {
      return { results: [
        daPalavra("2026-12-20", "vestido", numeros("14000")), daPalavra("2026-12-20", "vestido", numeros("14000")),
        daPalavra("2026-12-20", "nada", { costMicros: undefined }),
      ] };
    }
    if (consulta === "termos") {
      return { results: [
        doTermo("2026-12-20", "vestido 11 90000-0001", numeros("1000000")), doTermo("2026-12-20", "vestido 11 90000-0002", numeros("500000")),
        doTermo("2026-12-20", "sem clique", numeros("9000000", "0")), doTermo("2026-12-20", "  ", numeros("9000000")),
      ] };
    }
  });
  await w.rodar();
  const [palavras, termos] = w.trocas;
  assert.deepEqual(palavras.linhas, [
    { dia: "2026-12-20", campanhaId: "11", conjuntoId: "21", palavra: "vestido", correspondencia: "BROAD", custo: 0.03, impressoes: 20, cliques: 2 },
  ]);
  assert.deepEqual(termos.linhas, [{ dia: "2026-12-20", campanhaId: "11", conjuntoId: "21", termo: "vestido …", custo: 1.5, impressoes: 20, cliques: 2 }]);
  assert.doesNotMatch(JSON.stringify(w.trocas), /90000/);
});

test("primeira vez: ontem, hoje, o custo, e só depois o histórico de cliques; o estado guarda os dois ritmos", async () => {
  const w = mundo(undefined, { estado: {} });
  await w.rodar();
  const dias = w.pedidos.filter((p) => p.consulta === "cliques").map((p) => p.de);
  assert.equal(new Set(dias).size, 90);
  assert.equal(dias.length, 90);
  assert.deepEqual(dias.slice(0, 3), ["2026-12-23", "2026-12-24", "2026-12-22"]);
  const ordem = w.pedidos.map((p) => p.consulta);
  assert.deepEqual(ordem.slice(0, 3), ["cliques", "cliques", "palavras"]);
  assert.ok(ordem.lastIndexOf("termos") < ordem.indexOf("cliques", 2));
  assert.deepEqual(w.estado.cliques, { de: "2026-09-26", ate: "2026-12-23" });
  assert.deepEqual([w.estado.conta, w.estado.historico, w.estado.ultimo, w.cursor], [CONTA, "2026-09-26", "2026-12-24", "2026-12-24"]);
  for (const t of w.trocas) assert.ok(diasEntre(t.de, t.ate) <= 6);
});

test("dia que falha no meio não fica como lido; o custo e o histórico seguem, e a rodada seguinte recomeça nele", async () => {
  const PARADO = { ...EM_DIA, cliques: { de: "2026-09-28", ate: "2026-12-19" } };
  let cair = true;
  const w = mundo(({ consulta, de }) => (cair && consulta === "cliques" && de === "2026-12-22" ? erro(503, "INTERNAL_ERROR") : undefined), { estado: PARADO });
  await assert.rejects(w.rodar(), (e) => motivoSemDado(e) === "google_palavras: sem código");
  // Para a frente, parou no dia que caiu; o histórico andou sem levar o `ate` junto.
  assert.deepEqual(w.estado.cliques, { de: "2026-09-26", ate: "2026-12-21" });
  assert.deepEqual(w.pedidos.map((p) => [p.consulta, p.de]), [
    ["cliques", "2026-12-20"], ["cliques", "2026-12-21"], ["cliques", "2026-12-22"],
    ["palavras", "2026-12-18"], ["termos", "2026-12-18"], ["cliques", "2026-09-27"], ["cliques", "2026-09-26"],
  ]);
  assert.equal(w.marcas.length, 0);
  assert.match(logs.join(), /transitorio INTERNAL_ERROR/);
  assert.doesNotMatch(logs.join(), /mensagem-do-google|1000000001|secreto/);

  cair = false;
  w.pedidos.length = 0;
  await w.rodar();
  assert.deepEqual(w.pedidos.filter((p) => p.consulta === "cliques").map((p) => p.de), ["2026-12-22", "2026-12-23", "2026-12-24"]);
});

test("custo que falha não segura o histórico; primeira vez sem ontem não lê o histórico", async () => {
  const w = mundo(({ consulta }) => (consulta === "termos" ? erro(400, "UNRECOGNIZED_FIELD") : undefined), { estado: {} });
  await assert.rejects(w.rodar(), /^Error: google_palavras: sem código$/);
  assert.deepEqual(w.estado.cliques, { de: "2026-09-26", ate: "2026-12-23" });
  assert.deepEqual([w.estado.historico, w.trocas], [undefined, []]);

  const semOntem = mundo(({ de, consulta }) => (consulta === "cliques" && de === "2026-12-23" ? erro(503, "INTERNAL_ERROR") : undefined), { estado: {} });
  await assert.rejects(semOntem.rodar());
  assert.equal(semOntem.estado.cliques, undefined);
  assert.equal(semOntem.pedidos.filter((p) => p.consulta === "cliques").length, 1);
  assert.equal(semOntem.estado.historico, "2026-09-26");
});

test("cota estourada para na hora", async () => {
  const w = mundo(() => erro(429, "RESOURCE_EXHAUSTED"), { estado: {} });
  await assert.rejects(w.rodar(), /^Error: google_palavras: sem código$/);
  assert.equal(w.pedidos.length, 1);
});

test("clique sem gclid é pulado", async () => {
  const w = mundo(({ consulta, de }) =>
    consulta === "cliques" && de === "2026-12-24" ? { results: [{ clickView: {}, segments: { date: de } }, doClique(de, "g")] } : undefined);
  await w.rodar();
  assert.deepEqual(w.cliques.map((c) => c.gclid), ["g"]);
});

test("termo: sem NUL, sem par de emoji cortado ao meio e sem palavra com @", async () => {
  const w = mundo(({ consulta }) =>
    consulta === "termos"
      ? { results: ["vestido%00 azul", `${"a".repeat(59)}\u{1F600}`, "loja @fulana_exemplo saia"].map((t) => doTermo("2026-12-20", t, numeros("1000000"))) }
      : undefined);
  await w.rodar();
  assert.deepEqual((w.trocas[1].linhas as LinhaDoTermo[]).map((l) => l.termo), ["vestido azul", `${"a".repeat(59)}\uFFFD`, "loja … saia"]);
});

test("ontem e hoje voltam em toda rodada", async () => {
  const w = mundo();
  await w.rodar();
  await w.rodar();
  assert.deepEqual(w.pedidos.filter((p) => p.consulta === "cliques").map((p) => p.de), ["2026-12-23", "2026-12-24", "2026-12-23", "2026-12-24"]);
});

test("outra conta: os dois ritmos começam do zero", async () => {
  const w = mundo(undefined, { estado: { ...EM_DIA, conta: "1000000002" } });
  await w.rodar(() => w.passos.includes("avancar"));
  assert.deepEqual(w.estado, { conta: CONTA, cliques: { de: "2026-12-23", ate: "2026-12-23" } });
});

test("sem conexão, reautorizar e sem conta: nada vai ao Google e nada quebra", async () => {
  const casos: [TokenDaLoja, string | null][] = [
    [{ ok: false, motivo: "sem_conexao" }, null],
    [{ ok: false, motivo: "reautorizar" }, RECONECTAR],
    [comToken({ customerId: null }), null],
  ];
  for (const [token, aviso] of casos) {
    const w = mundo(undefined, { token: () => token });
    assert.deepEqual(await w.rodar(), { feitas: 0, aviso });
    assert.deepEqual([w.pedidos, w.passos], [[], []]);
  }
  const w = mundo(undefined, { token: () => ({ ok: false, motivo: "falhou" }) });
  await assert.rejects(w.rodar(), /^Error: google_palavras: sem código$/);
});

test("401: a loja e a conta vão para reautorizar", async () => {
  const w = mundo(() => erro(401, "OAUTH_TOKEN_REVOKED"));
  assert.deepEqual(await w.rodar(), { feitas: 0, aviso: RECONECTAR });
  assert.deepEqual(w.reautorizar, [[LOJA, "api_401", "v1.selado"]]);
  assert.deepEqual(w.marcas, [[LOJA, "google", CONTA, { status: "reautorizar", erro: RECONECTAR }]]);
});

test("linha que não dá para ler derruba a rodada, sem gravar o dia", async () => {
  for (const ruim of [{ segments: { date: "2026-12-23" } }, { clickView: { gclid: "g" }, segments: { date: "ontem" } }, null]) {
    const w = mundo(({ consulta }) => (consulta === "cliques" ? { results: [ruim] } : undefined));
    await assert.rejects(w.rodar(), /^Error: google_palavras: sem código$/);
    assert.deepEqual([w.cliques, w.estado], [[], EM_DIA]);
  }
});

test("prazo e troca de conta no meio: para sem erro", async () => {
  const semPrazo = mundo();
  assert.deepEqual(await semPrazo.rodar(() => true), { feitas: 0, aviso: null });
  assert.deepEqual(semPrazo.pedidos, []);
  const w = mundo(undefined, { token: (vez) => (vez < 2 ? comToken() : comToken({ customerId: "1000000002" })) });
  assert.deepEqual(await w.rodar(), { feitas: 0, aviso: null });
  assert.equal(w.pedidos.length, 1);
  assert.equal(w.pedidos[0].de, "2026-12-23");
});
