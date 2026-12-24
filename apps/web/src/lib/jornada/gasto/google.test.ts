import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

import { pesquisar } from "@/lib/google-ads/api";
import type { TokenDaLoja } from "@/lib/google-ads/token";
import { motivoSemDado } from "@/lib/jornada/vendas/rodada";
import type { ConexaoGoogleAds } from "@/lib/stores/googleads-conexoes";

import type { LinhaDeGasto } from "./casar";
import { criarTarefaGoogle, type DepsDoGoogle } from "./google";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const CONTA = "1000000001";
const GERENTE = "1000000009";
const AGORA = new Date("2026-12-24T12:00:00Z");
/** O estado de quem já leu tudo hoje: a rodada tem uma fatia só. */
const EM_DIA = { conta: CONTA, ultimo: "2026-12-24", historico: "2026-09-26", alvo: "2026-09-26", trinta: "2026-12-24" };
const RECONECTAR = "O Google pediu para conectar de novo.";

const CONEXAO: ConexaoGoogleAds = {
  tenantId: LOJA, status: "ativa", refreshTokenEnc: "v1.selado", email: "pessoa@exemplo.com.br", customerId: CONTA,
  loginCustomerId: GERENTE, customerName: "Loja Exemplo", ultimoErro: null, conectadaPor: "usuario-1",
};
const comToken = (o: Partial<ConexaoGoogleAds> = {}): TokenDaLoja => ({ ok: true, token: "access-secreto", conexao: { ...CONEXAO, ...o } });

type Consulta = "conta" | "anuncios" | "totais" | "perdidos";
type Pedido = { consulta: Consulta; de: string; ate: string; pageToken?: string; login: string | null };
type Resposta = { results?: unknown[]; nextPageToken?: string } | Response;

const campanha = { id: "11", name: "Verão", status: "PAUSED" };
const doAnuncio = (dia: string, id: string, costMicros?: string) => ({
  segments: { date: dia }, campaign: campanha, adGroup: { id: "21", name: "Grupo", status: "ENABLED" },
  adGroupAd: { ad: { id }, status: "REMOVED" }, metrics: { costMicros, impressions: "10", clicks: "1" },
});
const daCampanha = (dia: string, costMicros?: string) => ({ segments: { date: dia }, campaign: campanha, metrics: { costMicros, impressions: "10", clicks: "1" } });
const CLIENTE = { customer: { id: CONTA, descriptiveName: "Loja Exemplo", currencyCode: "BRL", timeZone: "America/Sao_Paulo" } };
const erro = (status: number, codigo: string) =>
  Response.json({ error: { status: "X", message: `mensagem-do-google ${CONTA}`, details: [{ errors: [{ errorCode: { e: codigo } }] }] } }, { status });

/** Um Google e um banco de mentira. `google` responde cada consulta; sem resposta, vazio. */
function mundo(google: (p: Pedido) => Resposta | undefined = () => undefined, o: { token?: (vez: number) => TokenDaLoja; estado?: Record<string, unknown> } = {}) {
  const w = {
    pedidos: [] as Pedido[],
    consultas: [] as string[],
    contas: [] as unknown[],
    marcas: [] as unknown[],
    /** A marca `ativa`, que toda rodada com o login valendo faz em todas as contas. */
    reativadas: [] as unknown[],
    leituras: [] as unknown[],
    reautorizar: [] as unknown[],
    gravados: [] as { linhas: LinhaDeGasto[]; de: string; ate: string; contaId: string }[],
    estado: (o.estado ?? EM_DIA) as Record<string, unknown>,
    cursor: null as string | null,
    rodar: (acabou: () => boolean = () => false) =>
      criarTarefaGoogle(deps).rodar({
        tenantId: LOJA, agora: AGORA, cursor: w.cursor, estado: w.estado, acabou,
        avancar: async (cursor, estado) => {
          w.cursor = cursor;
          w.estado = JSON.parse(JSON.stringify(estado));
        },
      }),
  };
  let vez = 0;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const { query, pageToken } = JSON.parse(String(init.body)) as { query: string; pageToken?: string };
    const [, de = "", ate = ""] = /BETWEEN '([^']+)' AND '([^']+)'/.exec(query) ?? [];
    const consulta: Consulta = query.includes("FROM customer") ? "conta" : query.includes("FROM ad_group_ad") ? "anuncios" : query.includes("budget_lost") ? "perdidos" : "totais";
    const p: Pedido = { consulta, de, ate, pageToken, login: new Headers(init.headers).get("login-customer-id") };
    w.pedidos.push(p);
    w.consultas.push(query);
    const r = google(p) ?? (consulta === "conta" ? { results: [CLIENTE] } : {});
    return r instanceof Response ? r : Response.json(r);
  }) as unknown as typeof fetch;
  const deps: DepsDoGoogle = {
    token: async () => o.token?.(vez++) ?? comToken(),
    pesquisar: (token, p, opcoes) => pesquisar(token, p, { ...opcoes, fetchImpl, env: {} }),
    marcarReautorizar: async (...a) => void w.reautorizar.push(a),
    salvarConta: async (...a) => void w.contas.push(a),
    marcarConta: async (...a) => void (a[3].status === "ativa" ? w.reativadas : w.marcas).push(a),
    marcarLeitura: async (...a) => void w.leituras.push(a),
    gravarGasto: async (tenantId, plataforma, linhas, janela) => {
      assert.deepEqual([tenantId, plataforma], [LOJA, "google"]);
      w.gravados.push({ linhas, ...(janela as { contaId: string; de: string; ate: string }) });
    },
  };
  return w;
}

let logs: string[] = [];
beforeEach((t) => {
  logs = [];
  (t as TestContext).mock.method(console, "error", (...a: unknown[]) => void logs.push(a.map(String).join(" ")));
});

test("rodada comum: anúncios antes dos totais, linha da campanha com a diferença, conta e leitura marcadas", async () => {
  const w = mundo(({ consulta }) => {
    if (consulta === "anuncios") return { results: [doAnuncio("2026-12-20", "31", "10000000"), doAnuncio("2026-12-20", "32")] };
    if (consulta === "totais") return { results: [daCampanha("2026-12-20", "12500000")] };
    if (consulta === "perdidos") return { results: [{ segments: { date: "2026-12-20" }, campaign: campanha, metrics: { searchBudgetLostImpressionShare: 0.25 } }, { segments: { date: "2026-12-21" }, campaign: campanha }] };
  });
  assert.deepEqual(await w.rodar(), { feitas: 3, aviso: null });
  assert.deepEqual(w.pedidos.map((p) => [p.consulta, p.de, p.ate, p.login]), [
    ["conta", "", "", GERENTE],
    ["anuncios", "2026-12-18", "2026-12-24", GERENTE],
    ["totais", "2026-12-18", "2026-12-24", GERENTE],
    ["perdidos", "2026-12-18", "2026-12-24", GERENTE],
  ]);
  assert.deepEqual(w.contas, [[LOJA, "google", { id: CONTA, nome: "Loja Exemplo", moeda: "BRL", fuso: "America/Sao_Paulo" }]]);
  const [g] = w.gravados;
  assert.deepEqual([g.contaId, g.de, g.ate], [CONTA, "2026-12-18", "2026-12-24"]);
  assert.deepEqual(g.linhas.map((l) => [l.anuncio?.id ?? null, l.custo, l.impressoes, l.perdidoPorVerba]), [["31", 10, 10, null], ["32", 0, 10, null], [null, 2.5, -10, 25]]);
  assert.deepEqual(g.linhas[0].conjunto, { id: "21", nome: "Grupo", situacao: "ENABLED" });
  assert.deepEqual(g.linhas[0].anuncio, { id: "31", nome: null, situacao: "REMOVED" });
  assert.deepEqual(w.leituras, [[LOJA, "google", CONTA, AGORA]]);
  assert.equal(w.cursor, "2026-12-24");
  assert.deepEqual([w.marcas, logs], [[], []]);
});

test("Performance Max e conta em dólar: o total inteiro na linha da campanha, e a moeda guardada", async () => {
  const w = mundo(({ consulta }) => {
    if (consulta === "conta") return { results: [{ customer: { ...CLIENTE.customer, currencyCode: "USD" } }] };
    if (consulta === "totais") return { results: [daCampanha("2026-12-24", "99990000")] };
  });
  assert.equal((await w.rodar()).feitas, 1);
  assert.deepEqual(w.gravados[0].linhas.map((l) => [l.anuncio, l.conjunto, l.custo]), [[null, null, 99.99]]);
  assert.equal((w.contas[0] as { moeda: string }[])[2].moeda, "USD");
});

test("sete páginas de anúncios: todas entram", async () => {
  const w = mundo(({ consulta, pageToken }) => {
    if (consulta !== "anuncios") return undefined;
    const n = Number(pageToken ?? "1");
    return { results: [doAnuncio("2026-12-20", String(n), "1000000")], nextPageToken: n < 7 ? String(n + 1) : undefined };
  });
  assert.equal((await w.rodar()).feitas, 7);
});

test("página sem fim: lança, nada gravado, a conta fica com erro", async () => {
  let n = 0;
  const w = mundo(({ consulta }) => (consulta === "anuncios" ? { results: [], nextPageToken: String(++n) } : undefined));
  await assert.rejects(w.rodar(), /^Error: google_ads: sem código$/);
  assert.equal(n, 50);
  assert.deepEqual(w.gravados, []);
  assert.match(logs.join(), /outro PAGINAS_DEMAIS/);
});

test("401 no meio: o que foi gravado fica, a loja e a conta vão para reautorizar", async () => {
  const w = mundo(({ consulta, ate }) => {
    if (consulta === "totais" && ate !== "2026-12-24") return erro(401, "OAUTH_TOKEN_REVOKED");
    if (consulta === "totais") return { results: [daCampanha("2026-12-20", "1000000")] };
  }, { estado: {} });
  assert.deepEqual(await w.rodar(), { feitas: 1, aviso: RECONECTAR });
  assert.equal(w.gravados.length, 1);
  assert.equal(w.estado.historico, "2026-12-18");
  assert.deepEqual(w.reautorizar, [[LOJA, "api_401", "v1.selado"]]);
  assert.deepEqual(w.marcas, [[LOJA, "google", CONTA, { status: "reautorizar", erro: RECONECTAR }]]);
});

test("linha sem dia, sem campanha ou com número estragado: lança, nada é pulado nem gravado", async () => {
  const boa = daCampanha("2026-12-20", "1000000");
  for (const ruim of [{ ...boa, segments: {} }, { ...boa, campaign: { name: "x" } }, { ...boa, metrics: { costMicros: "1.5" } }, null]) {
    const w = mundo(({ consulta }) => (consulta === "totais" ? { results: [boa, ruim] } : undefined));
    await assert.rejects(w.rodar(), /^Error: google_ads: sem código$/);
    assert.deepEqual([w.gravados, w.leituras, w.cursor], [[], [], null]);
  }
});

test("buscas perdidas recusadas: o gasto entra e a loja lê o aviso; se o erro é outro tipo, lança", async () => {
  const w = mundo(({ consulta }) => (consulta === "perdidos" ? erro(400, "PROHIBITED_METRIC") : consulta === "totais" ? { results: [daCampanha("2026-12-20", "1000000")] } : undefined));
  assert.deepEqual(await w.rodar(), { feitas: 1, aviso: "O Google não informou as buscas perdidas por falta de verba." });
  assert.equal(w.gravados[0].linhas[0].perdidoPorVerba, null);
  assert.deepEqual(w.marcas, []);
  assert.deepEqual(logs, [`[jornada/gasto] ${LOJA}: outro PROHIBITED_METRIC`]);

  const cota = mundo(({ consulta }) => (consulta === "perdidos" ? erro(429, "RESOURCE_EXHAUSTED") : undefined));
  await assert.rejects(cota.rodar());
  assert.deepEqual(cota.gravados, []);
});

test("erro do Google: texto fixo na conta, e nada dele no erro nem no log", async () => {
  for (const [status, codigo] of [[403, "USER_PERMISSION_DENIED"], [403, "DEVELOPER_TOKEN_NOT_APPROVED"], [429, "RESOURCE_EXHAUSTED"], [503, "INTERNAL_ERROR"], [400, "UNRECOGNIZED_FIELD"]] as const) {
    const w = mundo(() => erro(status, codigo));
    await assert.rejects(w.rodar(), (e) => motivoSemDado(e) === "google_ads: sem código");
    const [, , conta, marca] = w.marcas[0] as [string, string, string, { status: string; erro: string }];
    assert.deepEqual([conta, marca.status], [CONTA, "erro"]);
    assert.doesNotMatch(marca.erro, /mensagem-do-google|\d|_/);
    assert.deepEqual(w.reautorizar, []);
  }
  assert.doesNotMatch(logs.join(), /mensagem-do-google|1000000001|secreto/);
});

test("prazo entre fatias: para, e a rodada seguinte termina os 90 dias sem buraco", async () => {
  const w = mundo(() => undefined, { estado: {} });
  let rodadas = 0;
  while (w.estado.historico !== "2026-09-26") {
    const antes = w.gravados.length;
    await w.rodar(() => w.gravados.length >= antes + 3);
    assert.ok(w.gravados.length <= antes + 3);
    assert.ok(++rodadas < 10);
  }
  assert.ok(rodadas > 1);
  const dias = new Set(w.gravados.flatMap(({ de, ate }) => Array.from({ length: 7 }, (_, i) => new Date(Date.parse(de) + i * 86_400_000).toISOString().slice(0, 10)).filter((d) => d <= ate)));
  assert.equal(dias.size, 90);
  const semPrazo = mundo();
  assert.deepEqual(await semPrazo.rodar(() => true), { feitas: 0, aviso: null });
  assert.deepEqual([semPrazo.gravados, semPrazo.leituras], [[], []]);
});

test("trocaram de conta ou desconectaram no meio: para sem erro, com o que já gravou", async () => {
  for (const depois of [comToken({ customerId: "1000000002" }), { ok: false, motivo: "sem_conexao" } as const]) {
    const w = mundo(() => undefined, { estado: {}, token: (vez) => (vez < 2 ? comToken() : depois) });
    assert.deepEqual(await w.rodar(), { feitas: 0, aviso: null });
    assert.equal(w.gravados.length, 1);
    assert.deepEqual(w.marcas, []);
  }
});

test("sem token: reautorizar marca todas as contas; sem conexão e sem conta não é erro; o resto lança", async () => {
  const re = mundo(undefined, { token: () => ({ ok: false, motivo: "reautorizar" }) });
  assert.deepEqual(await re.rodar(), { feitas: 0, aviso: RECONECTAR });
  assert.deepEqual(re.marcas, [[LOJA, "google", null, { status: "reautorizar", erro: RECONECTAR }]]);
  assert.deepEqual(await mundo(undefined, { token: () => ({ ok: false, motivo: "sem_conexao" }) }).rodar(), { feitas: 0, aviso: null });
  assert.deepEqual(await mundo(undefined, { token: () => comToken({ customerId: null }) }).rodar(), { feitas: 0, aviso: "Escolha a conta de anúncios." });
  for (const motivo of ["indisponivel", "falhou"] as const) {
    const w = mundo(undefined, { token: () => ({ ok: false, motivo }) });
    await assert.rejects(w.rodar(), /^Error: google_ads: sem código$/);
    assert.deepEqual([w.pedidos, w.marcas], [[], []]);
  }
});

test("a consulta não filtra situação: campanha removida também gastou", async () => {
  const w = mundo();
  await w.rodar();
  assert.equal(w.consultas.length, 4);
  for (const q of w.consultas.slice(1)) assert.match(q, /WHERE segments\.date BETWEEN '2026-12-18' AND '2026-12-24'$/);
});

test("depois de uma parada longa, a leitura só é marcada quando chega em hoje; reconectar tira a conta antiga do reautorizar", async () => {
  const w = mundo(undefined, { estado: { ...EM_DIA, ultimo: "2026-12-01" } });
  let fatia = 0;
  await w.rodar(() => fatia++ >= 2);
  assert.equal(w.gravados.length, 2);
  assert.deepEqual(w.leituras, []);
  assert.deepEqual(w.reativadas, [[LOJA, "google", null, { status: "ativa", erro: null }]]);
  await w.rodar();
  assert.ok(w.leituras.length > 0);
});

test("conta nova ou que voltou: só conta como lida quando o histórico termina", async () => {
  const w = mundo(undefined, { estado: {} });
  let fatia = 0;
  await w.rodar(() => fatia++ >= 3);
  assert.equal(w.gravados.length, 3);
  assert.deepEqual(w.leituras, []);
  await w.rodar();
  assert.ok(w.leituras.length > 0);
});
