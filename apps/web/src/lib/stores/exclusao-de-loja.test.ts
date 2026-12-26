import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, before, beforeEach, test } from "node:test";

/** Os caminhos de erro e os lotes, contra um Supabase e um R2 de mentira. O banco de verdade é o apagar-loja.banco-local.test.ts. */

const LOJA = "11111111-1111-4111-8111-111111111111";
type Pedido = { metodo: string; url: URL; corpo: unknown };
type Resposta = { status?: number; corpo?: unknown };

const pedidos: Pedido[] = [];
let responder: (p: Pedido) => Resposta = () => ({});
let m: typeof import("./exclusao-de-loja");
const fetchDeVerdade = globalThis.fetch;

const servidor = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const pedido = { metodo: req.method ?? "", url: new URL(req.url ?? "/", "http://falso"), corpo: bruto ? JSON.parse(bruto) : undefined };
    pedidos.push(pedido);
    const { status = 200, corpo = [] } = responder(pedido);
    res.setHeader("Content-Type", "application/json");
    res.statusCode = status;
    res.end(JSON.stringify(corpo));
  });
});

before(async () => {
  await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  m = await import("./exclusao-de-loja");
});
after(() => void servidor.close());
beforeEach(() => {
  pedidos.length = 0;
  responder = () => ({});
});
afterEach(() => {
  globalThis.fetch = fetchDeVerdade;
  for (const nome of ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]) delete process.env[nome];
});

const caminho = (p: Pedido) => `${p.metodo} ${p.url.pathname}`;
const apagados = () => pedidos.filter((p) => p.metodo === "DELETE").map((p) => p.url.searchParams.get("id"));

/** O R2 de mentira, em memória. Devolve as chaves que ainda estão lá. */
function ligarR2(chaves: string[]): Set<string> {
  Object.assign(process.env, { R2_ACCOUNT_ID: "conta", R2_BUCKET: "midia", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s" });
  const la = new Set(chaves);
  globalThis.fetch = async (alvo, init) => {
    const url = new URL(String(alvo instanceof Request ? alvo.url : alvo));
    if (url.hostname !== "conta.r2.cloudflarestorage.com") return fetchDeVerdade(alvo, init);
    if (init?.method === "DELETE") {
      la.delete(decodeURIComponent(url.pathname.replace("/midia/", "")));
      return new Response(null, { status: 204 });
    }
    const itens = [...la].filter((c) => c.startsWith(url.searchParams.get("prefix")!)).map((c) => `<Contents><Key>${encodeURIComponent(c)}</Key><Size>10</Size></Contents>`);
    return new Response(`<ListBucketResult><IsTruncated>false</IsTruncated>${itens.join("")}</ListBucketResult>`);
  };
  return la;
}

test("apagarLinhas: até um lote, um comando só; acima disso, de 2.000 em 2.000 pelo id, e sempre só da loja", async () => {
  await m.apagarLinhas("leads", LOJA, 2000);
  assert.deepEqual(pedidos.map(caminho), ["DELETE /rest/v1/leads"]);

  pedidos.length = 0;
  const fins = ["id-2000", "id-4000"];
  responder = (p) => ({ corpo: p.metodo === "GET" ? fins.splice(0, 1).map((id) => ({ id })) : [] });
  await m.apagarLinhas("leads", LOJA, 4500);
  assert.deepEqual(pedidos.map(caminho), ["GET", "DELETE", "GET", "DELETE", "GET", "DELETE"].map((v) => `${v} /rest/v1/leads`));
  assert.deepEqual(apagados(), ["lte.id-2000", "lte.id-4000", null]);
  assert.ok(pedidos.every((p) => p.url.searchParams.get("tenant_id") === `eq.${LOJA}`));
  assert.deepEqual(pedidos.filter((p) => p.metodo === "GET").map((p) => [p.url.searchParams.get("offset"), p.url.searchParams.get("limit")]), Array(3).fill(["1999", "1"]));
});

test("apagarLinhas: o banco cortou por tempo, o lote encolhe; no menor lote, o erro sobe", async () => {
  const tempo = { status: 500, corpo: { code: "57014", message: "canceling statement due to statement timeout" } };
  const respostas: Resposta[] = [tempo, { corpo: [{ id: "id-500" }] }, tempo, { corpo: [{ id: "id-125" }] }, {}, { corpo: [] }, {}];
  responder = () => respostas.shift()!;
  await m.apagarLinhas("orders", LOJA, 1000);
  assert.deepEqual(apagados(), [null, "lte.id-500", "lte.id-125", null]);
  assert.deepEqual(pedidos.filter((p) => p.metodo === "GET").map((p) => p.url.searchParams.get("offset")), ["499", "124", "124"]);

  responder = (p) => (p.metodo === "DELETE" ? tempo : { corpo: [{ id: "x" }] });
  await assert.rejects(m.apagarLinhas("orders", LOJA, 1000), /orders: canceling statement/);
});

test("apagarLinhas: tabela sem id vai inteira, e lote que não sai é erro", async () => {
  responder = (p) => (p.metodo === "GET" ? { status: 400, corpo: { code: "42703", message: "column id does not exist" } } : {});
  await m.apagarLinhas("bio_contagens", LOJA, 9000);
  assert.deepEqual(apagados(), [null]);

  responder = (p) => (p.metodo === "GET" ? { corpo: [{ id: "sempre-o-mesmo" }] } : {});
  await assert.rejects(m.apagarLinhas("leads", LOJA, 9000), /a linha continua lá/);
  responder = () => ({ status: 400, corpo: { code: "23503", message: "violates foreign key" } });
  await assert.rejects(m.apagarLinhas("leads", LOJA, 5), /leads: violates foreign key/);
});

test("apagarLogin: a revogação só sai depois do login, senão uma sessão encerrada voltaria a valer; o que já não existe conta como apagado", async () => {
  const [REVOGACAO, LOGIN] = ["DELETE /rest/v1/session_revocations", `DELETE /auth/v1/admin/users/${LOJA}`];
  responder = (p) => (p.url.pathname.startsWith("/auth/") ? { status: 404, corpo: { code: "user_not_found", msg: "User not found" } } : {});
  await m.apagarLogin(LOJA);
  assert.deepEqual(pedidos.map(caminho), [LOGIN, REVOGACAO]);
  assert.equal(pedidos[1].url.searchParams.get("auth_user_id"), `eq.${LOJA}`);

  pedidos.length = 0;
  responder = (p) => (caminho(p) === LOGIN ? { status: 500, corpo: { msg: "Database error deleting user" } } : {});
  await assert.rejects(m.apagarLogin(LOJA), /^Error: login: /);
  assert.deepEqual(pedidos.map(caminho), [LOGIN], "o login ficou, e a revogação dele saiu");

  responder = (p) => (caminho(p) === REVOGACAO ? { status: 500, corpo: { code: "XX000", message: "fora" } } : {});
  await assert.rejects(m.apagarLogin(LOJA), /session_revocations: fora/);
});

test("marcarEncerrada e fecharExclusao: gravam só na linha certa, e o erro sobe. Quem nós tiramos do ar fica suspensa, e não encerrada pelo dono", async () => {
  await m.marcarEncerrada(LOJA);
  await m.fecharExclusao("registro", 3);
  assert.deepEqual(pedidos.map((p) => [caminho(p), Object.fromEntries(p.url.searchParams)]), [
    ["PATCH /rest/v1/organizations", { id: `eq.${LOJA}`, tenant_id: `eq.${LOJA}`, status: "neq.suspended" }],
    ["PATCH /rest/v1/store_deletions", { id: "eq.registro", finished_at: "is.null" }],
  ]);
  const [loja, registro] = pedidos.map((p) => p.corpo as Record<string, unknown>);
  assert.deepEqual([loja.status, typeof loja.suspended_at, registro.access_record_count, typeof registro.finished_at], ["suspended", "string", 3, "string"]);

  responder = () => ({ status: 500, corpo: { code: "XX000", message: "fora" } });
  await assert.rejects(m.marcarEncerrada(LOJA), /organizations: fora/);
  await assert.rejects(m.fecharExclusao("registro", 3), /store_deletions: fora/);
});

test("lojaParaApagar: suspensa é a que nós tiramos do ar, mesmo que o dono tenha apagado a conta depois", async () => {
  const dia = "2026-09-20T12:00:00+00:00";
  for (const [status, suspended_at, suspensa] of [["canceled", null, false], ["canceled", dia, true], ["suspended", dia, true], ["suspended", null, true]] as const) {
    responder = () => ({ corpo: [{ name: "Loja Exemplo", status, closed_at: dia, suspended_at }] });
    assert.deepEqual(await m.lojaParaApagar(LOJA), { nome: "Loja Exemplo", status, suspensa, encerradaEm: new Date(dia) });
  }
  assert.deepEqual([pedidos[0].url.searchParams.get("id"), pedidos[0].url.searchParams.get("tenant_id")], [`eq.${LOJA}`, `eq.${LOJA}`]);
});

test("apagarArquivos: página por página, cada bucket pela API do Storage, até não sobrar", async () => {
  const paginas = [[{ bucket_id: "uploads", name: `${LOJA}/a` }, { bucket_id: "recuperar-depoimentos", name: `${LOJA}/b` }], [{ bucket_id: "uploads", name: `${LOJA}/c` }], []];
  responder = (p) => ({ corpo: p.metodo === "POST" ? paginas.shift() : [] });
  await m.apagarArquivos(LOJA);
  assert.deepEqual(pedidos.filter((p) => p.metodo === "DELETE").map((p) => [p.url.pathname, p.corpo]), [
    ["/storage/v1/object/uploads", { prefixes: [`${LOJA}/a`] }],
    ["/storage/v1/object/recuperar-depoimentos", { prefixes: [`${LOJA}/b`] }],
    ["/storage/v1/object/uploads", { prefixes: [`${LOJA}/c`] }],
  ]);

  responder = (p) => ({ corpo: p.metodo === "POST" ? [{ bucket_id: "uploads", name: `${LOJA}/preso` }] : [] });
  await assert.rejects(m.apagarArquivos(LOJA), /o arquivo continua lá/);

  const lista = [{ bucket_id: "uploads", name: `${LOJA}/a` }];
  responder = (p) => (p.metodo === "POST" ? { corpo: lista } : { status: 500, corpo: { statusCode: "500", error: "Internal", message: "disco fora" } });
  await assert.rejects(m.apagarArquivos(LOJA), /Storage: disco fora/);
});

test("com o Cloudflare R2 alcançável, os arquivos de lá entram na conta e saem também, só os da loja", async () => {
  const deOutras = [`${LOJA}0/media/0.jpg`, "22222222-2222-4222-8222-222222222222/media/0.jpg"];
  const la = ligarR2([...Array.from({ length: 45 }, (_, i) => `${LOJA}/media/${i}.jpg`), ...deOutras]);
  responder = (p) => ({ corpo: p.url.pathname.endsWith("store_contents") ? { tables: ["leads"], stores: { [LOJA]: { rows: { leads: 1 }, files: 2, bytes: 5, logins: 1 } } } : [] });
  const { tabelas, lojas } = await m.conteudoDasLojas([LOJA]);
  assert.deepEqual([tabelas, lojas.get(LOJA)], [["leads"], { linhas: { leads: 1 }, arquivos: 47, bytes: 455, logins: 1 }]);

  await m.apagarArquivos(LOJA);
  assert.deepEqual([...la], deOutras);
});

test("abrirExclusao: dois toques ao mesmo tempo seguem na mesma linha, e com a loja de volta, ou já apagada, o banco não deixa começar", async () => {
  const i = { tenantId: LOJA, encerradaEm: new Date("2026-09-20T12:00:00.000Z"), pedidaPor: "admin", conteudo: { linhas: { leads: 1 }, arquivos: 2, bytes: 3, logins: 4 } };
  responder = (p) =>
    p.metodo === "POST" ? { status: 409, corpo: { code: "23505", message: "duplicate key" } } : { corpo: [{ id: "a-outra", row_counts: { leads: 9 }, file_count: 8, login_count: 7 }] };
  assert.deepEqual(await m.abrirExclusao(i), { id: "a-outra", linhas: { leads: 9 }, arquivos: 8, logins: 7 });
  assert.deepEqual(pedidos[0].corpo, { tenant_id: LOJA, closed_at: "2026-09-20T12:00:00.000Z", requested_by: "admin", automatic: false, row_counts: { leads: 1 }, file_count: 2, file_bytes: 3, login_count: 4 });

  pedidos.length = 0;
  await m.abrirExclusao({ ...i, pedidaPor: null });
  const { requested_by, automatic } = pedidos[0].corpo as Record<string, unknown>;
  assert.deepEqual([requested_by, automatic], [null, true]);

  responder = () => ({ status: 400, corpo: { code: "EN001", message: "loja ativa, ou que ja saiu: a exclusao nao comeca" } });
  assert.equal(await m.abrirExclusao(i), null);
  responder = () => ({ status: 500, corpo: { code: "XX000", message: "fora" } });
  await assert.rejects(m.abrirExclusao(i), /store_deletions: fora/);
});
