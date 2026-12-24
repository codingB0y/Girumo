import assert from "node:assert/strict";
import { test } from "node:test";

import { criarAcaoDeConversao, ErroGoogleAds, listarAcessiveis, pesquisar, type OpcoesApi, type TipoErroGoogleAds } from "./api";

const TOKEN = "access-secreto";
const CONTA = "1234567890";
const GERENTE = "0987654321";

type Pedido = { url: string; init: RequestInit };

function com(respostas: Array<() => Response>, env: Record<string, string> = {}) {
  const pedidos: Pedido[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    pedidos.push({ url, init });
    return (respostas[pedidos.length - 1] ?? respostas.at(-1)!)();
  }) as unknown as typeof fetch;
  return { pedidos, opcoes: { fetchImpl, env } satisfies OpcoesApi };
}

const json = (corpo: unknown, status = 200) => () => new Response(JSON.stringify(corpo), { status });
const erroDoGoogle = (status: number, codigo: string | null, grpc = "PERMISSION_DENIED") =>
  json(
    {
      error: {
        code: status,
        status: grpc,
        message: `mensagem-do-google ${CONTA}`,
        details: codigo ? [{ "@type": "x.GoogleAdsFailure", errors: [{ errorCode: { authorizationError: codigo }, message: "mensagem-do-google" }] }] : [],
      },
    },
    status,
  );

test("listarAcessiveis: GET na v26, Bearer, sem gerente e sem developer-token; tira os ids", async () => {
  const c = com([json({ resourceNames: [`customers/${CONTA}`, `customers/${GERENTE}`, "customers/abc", "lixo"] })]);
  assert.deepEqual(await listarAcessiveis(TOKEN, c.opcoes), [CONTA, GERENTE]);
  assert.equal(c.pedidos[0].url, "https://googleads.googleapis.com/v26/customers:listAccessibleCustomers");
  assert.equal(c.pedidos[0].init.method, "GET");
  assert.equal(c.pedidos[0].init.redirect, "error");
  assert.ok(c.pedidos[0].init.signal);
  const h = new Headers(c.pedidos[0].init.headers);
  assert.equal(h.get("authorization"), `Bearer ${TOKEN}`);
  assert.equal(h.get("login-customer-id"), null);
  assert.equal(h.get("developer-token"), null);
});

test("listarAcessiveis: sem conta nenhuma (corpo vazio) é lista vazia", async () => {
  assert.deepEqual(await listarAcessiveis(TOKEN, com([json({})]).opcoes), []);
});

test("developer-token só quando a variável existe", async () => {
  const c = com([json({})], { GOOGLE_ADS_DEVELOPER_TOKEN: " dev-token " });
  await listarAcessiveis(TOKEN, c.opcoes);
  assert.equal(new Headers(c.pedidos[0].init.headers).get("developer-token"), "dev-token");
});

test("pesquisar: POST com a query, login-customer-id só com gerente, segue nextPageToken", async () => {
  const c = com([json({ results: [{ a: 1 }], nextPageToken: "p2" }), json({ results: [{ a: 2 }] })]);
  assert.deepEqual(await pesquisar(TOKEN, { conta: CONTA, loginConta: GERENTE, query: "SELECT x" }, c.opcoes), [{ a: 1 }, { a: 2 }]);
  assert.equal(c.pedidos[0].url, `https://googleads.googleapis.com/v26/customers/${CONTA}/googleAds:search`);
  assert.equal(c.pedidos[0].init.method, "POST");
  assert.equal(new Headers(c.pedidos[0].init.headers).get("login-customer-id"), GERENTE);
  assert.deepEqual(JSON.parse(String(c.pedidos[0].init.body)), { query: "SELECT x" });
  assert.deepEqual(JSON.parse(String(c.pedidos[1].init.body)), { query: "SELECT x", pageToken: "p2" });

  const s = com([json({})]);
  assert.deepEqual(await pesquisar(TOKEN, { conta: CONTA, loginConta: null, query: "q" }, s.opcoes), []);
  assert.equal(new Headers(s.pedidos[0].init.headers).get("login-customer-id"), null);
});

test("pesquisar: para em 5 páginas", async () => {
  const c = com([json({ results: [{}], nextPageToken: "mais" })]);
  assert.equal((await pesquisar(TOKEN, { conta: CONTA, loginConta: null, query: "q" }, c.opcoes)).length, 5);
  assert.equal(c.pedidos.length, 5);
});

test("pesquisar com teto de páginas: traz todas as linhas, e com página sobrando ou repetida lança em vez de cortar", async () => {
  const pagina = (i: number, proxima?: string) => json({ results: [{ i }], nextPageToken: proxima });
  const p = { conta: CONTA, loginConta: null, query: "q", maximoDePaginas: 7 };
  const sete = com([1, 2, 3, 4, 5, 6, 7].map((i) => pagina(i, i < 7 ? `p${i + 1}` : undefined)));
  assert.deepEqual(await pesquisar(TOKEN, p, sete.opcoes), [1, 2, 3, 4, 5, 6, 7].map((i) => ({ i })));

  const demais = (e: unknown) => e instanceof ErroGoogleAds && e.tipo === "outro" && e.status === 200 && e.codigo === "PAGINAS_DEMAIS";
  const oito = com([1, 2, 3, 4, 5, 6, 7, 8].map((i) => pagina(i, i < 8 ? `p${i + 1}` : undefined)));
  await assert.rejects(pesquisar(TOKEN, p, oito.opcoes), demais);
  assert.equal(oito.pedidos.length, 7);

  const presa = com([pagina(1, "p2"), pagina(2, "p2")]);
  await assert.rejects(pesquisar(TOKEN, p, presa.opcoes), demais);
  assert.equal(presa.pedidos.length, 2);
});

test("tetoBytes: a página de 10.000 linhas passa dos 5 MB", async () => {
  const grande = json({ results: [{ x: "x".repeat(5 * 1024 * 1024) }] });
  const p = { conta: CONTA, loginConta: null, query: "q" };
  await assert.rejects(pesquisar(TOKEN, p, com([grande]).opcoes), ErroGoogleAds);
  assert.equal((await pesquisar(TOKEN, p, { ...com([grande]).opcoes, tetoBytes: 6 * 1024 * 1024 })).length, 1);
});

test("criarAcaoDeConversao: corpo do contrato e o id do resourceName", async () => {
  const c = com([json({ results: [{ resourceName: `customers/${CONTA}/conversionActions/987654321` }] })]);
  assert.equal(await criarAcaoDeConversao(TOKEN, { conta: CONTA, loginConta: null, nome: "Girumo: conversa do chat" }, c.opcoes), "987654321");
  assert.equal(c.pedidos[0].url, `https://googleads.googleapis.com/v26/customers/${CONTA}/conversionActions:mutate`);
  assert.deepEqual(JSON.parse(String(c.pedidos[0].init.body)), {
    operations: [
      { create: { name: "Girumo: conversa do chat", type: "UPLOAD_CLICKS", category: "QUALIFIED_LEAD", status: "ENABLED", primaryForGoal: false } },
    ],
  });
});

test("criarAcaoDeConversao: resposta sem id, ou de outra conta, é erro", async () => {
  for (const corpo of [{}, { results: [{ resourceName: "x" }] }, { results: [{ resourceName: `customers/${GERENTE}/conversionActions/1` }] }]) {
    await assert.rejects(criarAcaoDeConversao(TOKEN, { conta: CONTA, loginConta: null, nome: "n" }, com([json(corpo)]).opcoes), ErroGoogleAds);
  }
});

async function erroDe(resposta: () => Response): Promise<ErroGoogleAds> {
  try {
    await listarAcessiveis(TOKEN, com([resposta]).opcoes);
  } catch (e) {
    assert.ok(e instanceof ErroGoogleAds);
    return e;
  }
  assert.fail("devia ter lançado");
}

test("tipos de erro, com o código do Google e sem a mensagem dele", async () => {
  const casos: Array<[() => Response, TipoErroGoogleAds, number | null, string | null]> = [
    [erroDoGoogle(401, null, "UNAUTHENTICATED"), "nao_autenticado", 401, "UNAUTHENTICATED"],
    [erroDoGoogle(429, "RESOURCE_EXHAUSTED"), "limite", 429, "RESOURCE_EXHAUSTED"],
    [erroDoGoogle(503, null, "UNAVAILABLE"), "transitorio", 503, "UNAVAILABLE"],
    [erroDoGoogle(403, "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION"), "acesso_pendente", 403, "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION"],
    [erroDoGoogle(403, "DEVELOPER_TOKEN_NOT_APPROVED"), "acesso_pendente", 403, "DEVELOPER_TOKEN_NOT_APPROVED"],
    [erroDoGoogle(403, "USER_PERMISSION_DENIED"), "sem_permissao", 403, "USER_PERMISSION_DENIED"],
    // Login sem conta de anúncios vem como 401: não é a autorização guardada que morreu.
    [erroDoGoogle(401, "NOT_ADS_USER", "UNAUTHENTICATED"), "sem_permissao", 401, "NOT_ADS_USER"],
    [erroDoGoogle(401, "CUSTOMER_NOT_FOUND", "UNAUTHENTICATED"), "sem_permissao", 401, "CUSTOMER_NOT_FOUND"],
    [erroDoGoogle(401, "TWO_STEP_VERIFICATION_NOT_ENROLLED", "UNAUTHENTICATED"), "sem_permissao", 401, "TWO_STEP_VERIFICATION_NOT_ENROLLED"],
    [erroDoGoogle(401, "OAUTH_TOKEN_REVOKED", "UNAUTHENTICATED"), "nao_autenticado", 401, "OAUTH_TOKEN_REVOKED"],
    [erroDoGoogle(400, "DUPLICATE_NAME", "INVALID_ARGUMENT"), "outro", 400, "DUPLICATE_NAME"],
    [erroDoGoogle(400, "codigo com texto 123", "Também Texto"), "outro", 400, null],
    [() => new Response("<html>", { status: 404 }), "outro", 404, null],
    [() => new Response("<html>", { status: 200 }), "outro", 200, null],
  ];
  for (const [resposta, tipo, status, codigo] of casos) {
    const e = await erroDe(resposta);
    assert.deepEqual([e.tipo, e.status, e.codigo], [tipo, status, codigo]);
    assert.ok(!`${e.message} ${e.stack} ${JSON.stringify(e)}`.includes("mensagem-do-google"));
    assert.ok(!e.message.includes(TOKEN));
  }
});

test("rede, tempo esgotado e redirecionamento recusado são transitório", async () => {
  const e = await erroDe(() => {
    throw new TypeError(`fetch failed ${TOKEN}`);
  });
  assert.deepEqual([e.tipo, e.status, e.codigo], ["transitorio", null, null]);
  assert.ok(!e.message.includes(TOKEN));
});

test("id fora do formato, ou token fora do formato, não sai para a rede", async () => {
  const c = com([json({})]);
  for (const ruim of ["123", "1234567890/x", "123456789a", ""]) {
    await assert.rejects(pesquisar(TOKEN, { conta: ruim, loginConta: null, query: "q" }, c.opcoes), ErroGoogleAds);
    await assert.rejects(criarAcaoDeConversao(TOKEN, { conta: ruim, loginConta: null, nome: "n" }, c.opcoes), ErroGoogleAds);
  }
  await assert.rejects(pesquisar(TOKEN, { conta: CONTA, loginConta: "1\r\nx: y", query: "q" }, c.opcoes), ErroGoogleAds);
  await assert.rejects(listarAcessiveis("com espaço", c.opcoes), ErroGoogleAds);
  assert.equal(c.pedidos.length, 0);
});

test("tempo esgotado e corpo acima do teto", async () => {
  const lento = (async (_url: string, init: RequestInit) =>
    new Promise<Response>((_, recusar) => init.signal!.addEventListener("abort", () => recusar(init.signal!.reason)))) as unknown as typeof fetch;
  // O timer do AbortSignal não segura o processo: este segura até o tempo limite disparar.
  const segura = setTimeout(() => {}, 1_000);
  try {
    await assert.rejects(listarAcessiveis(TOKEN, { fetchImpl: lento, timeoutMs: 10, env: {} }), (e) => e instanceof ErroGoogleAds && e.tipo === "transitorio");
  } finally {
    clearTimeout(segura);
  }
  const enorme = com([() => new Response("x".repeat(5 * 1024 * 1024 + 1))]);
  await assert.rejects(listarAcessiveis(TOKEN, enorme.opcoes), (e) => e instanceof ErroGoogleAds && e.tipo === "outro");
});
