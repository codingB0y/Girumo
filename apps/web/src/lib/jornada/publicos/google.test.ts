import assert from "node:assert/strict";
import { test } from "node:test";

import { ErroGoogleAds } from "@/lib/google-ads/api";
import { depsComToken, pedirDePublico, type ResultadoDoEnvio } from "@/lib/google/data-manager";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";

import { corpoDaInclusao, corpoDaLista, corpoDaSaida, destinoGoogle, lerResultadoDoPublico, usoDaConta, type AcessoAoGoogle, type DepsDoGoogle, type Freio } from "./google";
import { liberar, type Liberada } from "./regra";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const ACESSO: AcessoAoGoogle = { tenantId: LOJA, conta: "1234567890", token: "tk", loginConta: "9876543210", selo: "selo" };
const EMAIL = sha256Hex("pessoa@exemplo.com.br");
const pessoa = (m: { t?: string[]; e?: string[]; c?: number[] }) =>
  liberar({ m: "p", d: true, v: true, ...m }, { modo: "sem_aviso", versao: 1, semVisita: true, declarado: true }) as Liberada;
type Resposta = { ok: true; json: unknown } | (ResultadoDoEnvio & { ok: false });

function google(respostas: Resposta[], muda: Partial<DepsDoGoogle> = {}, freio: Freio = { pedidos: 0, parado: false }) {
  const pedidos: Parameters<DepsDoGoogle["pedir"]>[0][] = [];
  const marcadas: string[] = [];
  const deps: DepsDoGoogle = {
    token: async () => ({ ok: true, token: "tk", conexao: { customerId: "1234567890", loginCustomerId: null, refreshTokenEnc: "selo" } as never }),
    pedir: async (p) => { pedidos.push(p); return respostas.shift() ?? { ok: false, status: 500, erro: "" }; },
    pesquisar: async () => [],
    marcarReautorizar: (async (_t: string, codigo: string) => void marcadas.push(codigo)) as never,
    agora: () => new Date("2026-12-24T12:00:00Z"),
    ...muda,
  };
  return { d: destinoGoogle(freio, deps), pedidos, marcadas, freio };
}

test("o telefone vai em hash, com e sem o nono dígito, e nada cru sai", () => {
  const corpo = corpoDaInclusao(ACESSO, "77", [pessoa({ t: ["1112340001"], e: [EMAIL] }), pessoa({ t: ["1112340002"], c: [1] })]);
  assert.deepEqual(corpo, {
    destinations: [{ operatingAccount: { accountType: "GOOGLE_ADS", accountId: "1234567890" }, loginAccount: { accountType: "GOOGLE_ADS", accountId: "9876543210" }, productDestinationId: "77" }],
    audienceMembers: [
      { compositeData: { userData: { userIdentifiers: [{ phoneNumber: sha256Hex("+551112340001") }, { phoneNumber: sha256Hex("+5511912340001") }, { emailAddress: EMAIL }] } } },
      {
        compositeData: { userData: { userIdentifiers: [{ phoneNumber: sha256Hex("+551112340002") }, { phoneNumber: sha256Hex("+5511912340002") }] } },
        consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" },
      },
    ],
    encoding: "HEX",
    termsOfService: { customerMatchTermsOfServiceStatus: "ACCEPTED" },
    validateOnly: false,
  });
  assert.doesNotMatch(JSON.stringify(corpo.audienceMembers), /12340001|@/);
});

test("dez identificadores por pessoa, telefone primeiro; o resto continua sendo dela", () => {
  const { d } = google([]);
  const { vao, dela } = d.hashes({ telefones: ["1112340001", "1112340002", "1112340003", "1112340004", "torto"], emails: [EMAIL, EMAIL, sha256Hex("b"), sha256Hex("c")] });
  assert.equal(vao.length, 10);
  assert.equal(dela.length, 11);
  assert.deepEqual(vao, dela.slice(0, 10));
  assert.ok(vao.slice(0, 8).every((h) => /^ph:[0-9a-f]{64}$/.test(h)) && vao[8] === `em:${EMAIL}`);
});

test("a saída leva só os hashes, cada um no campo dele, e sem os termos", () => {
  const corpo = corpoDaSaida({ ...ACESSO, loginConta: null }, "77", [[`ph:${"a".repeat(64)}`, `em:${"b".repeat(64)}`]]);
  assert.deepEqual(corpo.audienceMembers, [{ compositeData: { userData: { userIdentifiers: [{ phoneNumber: "a".repeat(64) }, { emailAddress: "b".repeat(64) }] } } }]);
  assert.ok(!("termsOfService" in corpo) && !("loginAccount" in corpo.destinations[0]));
});

test("a lista: só contato, dado próprio, e permanência em dias inteiros dentro do teto", () => {
  const l = corpoDaLista("Girumo · X (abc)");
  assert.deepEqual(l.ingestedUserListInfo, { uploadKeyTypes: ["CONTACT_ID"], contactIdInfo: { dataSourceType: "DATA_SOURCE_TYPE_FIRST_PARTY" } });
  const s = Number(l.membershipDuration.replace(/s$/, ""));
  assert.ok(s % 86_400 === 0 && s <= 540 * 86_400);
  assert.ok(google([]).d.renovarDepoisDeMs < s * 1000);
});

test("criar: acha a que nasceu numa rodada que morreu; senão cria, pela conta gerente", async () => {
  const p = { nome: "Já está no grupo", chave: "0a1b2c3d-4e5f-4000-8000-000000000000" };
  let busca = "";
  const achou = google([], { pesquisar: async (_t, q) => { busca = q.query; return [{ userList: { id: "55" } }]; } });
  assert.deepEqual(await achou.d.criar(ACESSO, p), { ok: true, lista: "55" });
  assert.match(busca, /LIKE '%0a1b2c3d4e5f%'/);
  assert.equal(achou.pedidos.length, 0);
  const cria = google([{ ok: true, json: { id: "66" } }]);
  assert.deepEqual(await cria.d.criar(ACESSO, p), { ok: true, lista: "66" });
  assert.deepEqual([cria.pedidos[0].caminho, cria.pedidos[0].loginConta], ["accountTypes/GOOGLE_ADS/accounts/1234567890/userLists", "9876543210"]);
  assert.equal((cria.pedidos[0].corpo as { displayName: string }).displayName, "Girumo · Já está no grupo (0a1b2c3d4e5f)");
  const fora = google([], { pesquisar: async () => { throw new ErroGoogleAds("transitorio", null, null); } });
  assert.deepEqual(await fora.d.criar(ACESSO, p), { ok: false, tipo: "espera", codigo: "google sem resposta" });
  assert.equal(fora.pedidos.length, 0);
});

test("o 429 de uma loja para a rodada de todas, e o teto da rodada também", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { d, pedidos, freio } = google([{ ok: false, status: 429, erro: "" }]);
  assert.deepEqual(await d.tirar(ACESSO, "77", []), { ok: false, tipo: "espera", codigo: "google 429" });
  assert.equal(freio.parado, true);
  assert.equal((await d.incluir(ACESSO, "77", [])).ok, false);
  assert.deepEqual(await d.abrir("outra-loja"), { ok: false, tipo: "espera", codigo: "google limite" });
  assert.equal(pedidos.length, 1);
  const cheio = google([], {}, { pedidos: 200, parado: false });
  assert.deepEqual(await cheio.d.incluir(ACESSO, "77", []), { ok: false, tipo: "espera", codigo: "google limite" });
});

test("cada falha diz o que fazer, e o log não leva nada além do código", async (t) => {
  const log = t.mock.method(console, "warn", () => {});
  const casos: [ResultadoDoEnvio & { ok: false }, string, string][] = [
    [{ ok: false, status: 401, erro: "pessoa@exemplo.com.br" }, "conexao", "google 401"],
    [{ ok: false, status: 403, erro: "", razao: "TERMS_AND_CONDITIONS_NOT_SIGNED" }, "recusa", "google TERMS_AND_CONDITIONS_NOT_SIGNED"],
    [{ ok: false, status: 400, erro: "" }, "recusa", "google 400"],
    [{ ok: false, status: 503, erro: "" }, "espera", "google 503"],
    [{ ok: false, status: 0, erro: "timeout" }, "espera", "google sem resposta"],
  ];
  for (const [resposta, tipo, codigo] of casos) {
    const g = google([resposta]);
    assert.deepEqual(await g.d.incluir(ACESSO, "77", []), { ok: false, tipo, codigo });
    assert.deepEqual(g.marcadas, tipo === "conexao" ? ["api_401"] : []);
  }
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /pessoa@/);
  assert.deepEqual(await google([{ ok: true, json: {} }]).d.incluir(ACESSO, "77", []), { ok: false, tipo: "espera", codigo: "google sem pedido" });
});

test("a lista só sumiu quando o Google diz 404", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const [status, existe] of [[404, false], [403, true], [500, true], [0, true]] as const) {
    assert.equal(await google([{ ok: false, status, erro: "" }]).d.existe(ACESSO, "77"), existe, String(status));
  }
  assert.equal(await google([{ ok: true, json: {} }]).d.existe(ACESSO, "77"), true);
});

test("o resultado: faixa pelo piso, recusados pela posição, e o que não acabou não conta", () => {
  const de = (requestStatus: string, mais: object = {}) => ({ requestStatusPerDestination: [{ requestStatus, ...mais }] });
  const faixa = (r: string) => lerResultadoDoPublico(de("SUCCESS", { audienceMembersIngestionStatus: { compositeDataIngestionStatus: { uploadMatchRateRange: r } } }));
  assert.deepEqual(faixa("MATCH_RATE_RANGE_31_TO_40"), { pronto: true, valeu: true, recusados: [], motivo: null, faixa: 31 });
  assert.equal((faixa("MATCH_RATE_RANGE_LESS_THAN_20") as { faixa: number }).faixa, 0);
  assert.equal((faixa("MATCH_RATE_RANGE_91_TO_100") as { faixa: number }).faixa, 91);
  assert.equal((faixa("MATCH_RATE_RANGE_NOT_ELIGIBLE") as { faixa: null }).faixa, null);
  for (const r of [null, {}, de("PROCESSING"), de("REQUEST_STATUS_UNKNOWN")]) assert.deepEqual(lerResultadoDoPublico(r), { pronto: false });
  assert.deepEqual(lerResultadoDoPublico(de("PARTIAL_SUCCESS", { errorInfo: { errorCounts: [{ reason: "PROCESSING_ERROR_REASON_INTERNAL_ERROR", recordIndices: ["1", 3, 1, "x"] }] } })),
    { pronto: true, valeu: true, recusados: [1, 3], motivo: "google INTERNAL_ERROR", faixa: null });
  assert.deepEqual(lerResultadoDoPublico(de("FAILED", { errorInfo: { errorCounts: [{ reason: "texto com pessoa@exemplo.com.br" }] } })), { pronto: true, valeu: false, recusados: [], motivo: "google SEM_MOTIVO", faixa: null });
});

test("o que a conta pode fazer: na dúvida, não afirma", () => {
  assert.equal(usoDaConta({ moeda: "BRL", total: 900_000, antesDe90Dias: 0 }), "so_excluir");
  assert.equal(usoDaConta({ moeda: "BRL", total: 90_000, antesDe90Dias: 10 }), "so_excluir");
  assert.equal(usoDaConta({ moeda: "BRL", total: 280_000, antesDe90Dias: 10 }), null);
  assert.equal(usoDaConta({ moeda: "BRL", total: 350_000, antesDe90Dias: 10 }), "completo");
  assert.equal(usoDaConta({ moeda: "USD", total: 50_000, antesDe90Dias: 10 }), "completo");
  assert.equal(usoDaConta({ moeda: "EUR", total: 900_000, antesDe90Dias: 10 }), null);
});

test("abrir: sem conexão ou sem conta, a loja conecta; token fora do ar, espera", async () => {
  const com = (token: DepsDoGoogle["token"]) => google([], { token }).d.abrir(LOJA);
  for (const motivo of ["sem_conexao", "reautorizar"] as const) assert.deepEqual(await com(async () => ({ ok: false, motivo })), { ok: false, tipo: "conexao", codigo: "google sem conexao" });
  for (const motivo of ["falhou", "indisponivel"] as const) assert.deepEqual(await com(async () => ({ ok: false, motivo })), { ok: false, tipo: "espera", codigo: "google sem token" });
  assert.deepEqual(await com(async () => ({ ok: true, token: "t", conexao: { customerId: null } as never })), { ok: false, tipo: "conexao", codigo: "google sem conta" });
});

test("no Data Manager: conta gerente no cabeçalho, o código do erro, e a mensagem sem os ids", async () => {
  const vistos: { url: string; init: RequestInit }[] = [];
  const responder = (status: number, corpo: unknown) => (async (url: string, init: RequestInit) => { vistos.push({ url, init }); return new Response(JSON.stringify(corpo), { status }); }) as unknown as typeof fetch;
  const erro = { error: { message: "conta 1234567890", details: [{ reason: "INVALID_ARGUMENT" }, { fieldViolations: [{ reason: "INVALID_DESTINATION" }] }] } };
  const r = await pedirDePublico({ caminho: "audienceMembers:remove", corpo: {}, loginConta: "9876543210" }, ["1234567890"], { ...depsComToken("tk"), fetch: responder(400, erro) });
  assert.deepEqual(r, { ok: false, status: 400, erro: "conta [id]", razao: "INVALID_DESTINATION" });
  assert.equal(vistos[0].url, "https://datamanager.googleapis.com/v1/audienceMembers:remove");
  assert.equal(new Headers(vistos[0].init.headers).get("login-account"), "accountTypes/GOOGLE_ADS/accounts/9876543210");
  await pedirDePublico({ caminho: "x" }, [], { ...depsComToken("tk"), fetch: responder(200, {}) });
  assert.deepEqual([vistos[1].init.method, vistos[1].init.body, new Headers(vistos[1].init.headers).get("login-account")], ["GET", undefined, null]);
});
