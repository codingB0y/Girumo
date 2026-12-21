import assert from "node:assert/strict";
import { test } from "node:test";

import { ErroGoogleAds, type OpcoesApi } from "./api";
import { conferirConta, contasDoLogin } from "./contas";

const A = "1234567890";
const B = "0987654321";
const G = "5555555555";

const conta = (id: string, nome: string | undefined, manager = false, status = "ENABLED") => ({
  customer: { id, ...(nome === undefined ? {} : { descriptiveName: nome }), ...(manager ? { manager } : {}), status },
});
const cliente = (id: string, nome?: string) => ({ customerClient: { id, ...(nome ? { descriptiveName: nome } : {}), status: "ENABLED", level: "1" } });

type Falha = { status: number; codigo?: string };
type Mundo = {
  acessiveis: string[];
  contas?: Record<string, unknown | Falha>;
  clientes?: Record<string, unknown[] | Falha>;
};
const ehFalha = (v: unknown): v is Falha => typeof v === "object" && v !== null && "status" in v && typeof (v as Falha).status === "number";

function google(m: Mundo) {
  const pedidos: { id: string; login: string | null; query: string }[] = [];
  let emVoo = 0;
  let pico = 0;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    if (url.endsWith(":listAccessibleCustomers")) return Response.json({ resourceNames: m.acessiveis.map((i) => `customers/${i}`) });
    const id = /customers\/(\d+)\//.exec(url)![1];
    const query = (JSON.parse(String(init.body)) as { query: string }).query;
    pedidos.push({ id, login: new Headers(init.headers).get("login-customer-id"), query });
    pico = Math.max(pico, ++emVoo);
    await new Promise((r) => setImmediate(r));
    emVoo--;
    const doCliente = query.includes("FROM customer_client");
    const valor = doCliente ? (m.clientes?.[id] ?? []) : (m.contas?.[id] ?? conta(id, `Loja ${id}`));
    if (ehFalha(valor)) {
      return Response.json(
        { error: { code: valor.status, details: valor.codigo ? [{ errors: [{ errorCode: { x: valor.codigo } }] }] : [] } },
        { status: valor.status },
      );
    }
    return Response.json({ results: doCliente ? valor : [valor] });
  }) as unknown as typeof fetch;
  return { pedidos, pico: () => pico, opcoes: { fetchImpl, env: {} } satisfies OpcoesApi };
}

test("conta direta e contas por gerente, ordenadas por nome, sem nome no fim", async () => {
  const g = google({
    acessiveis: [A, G],
    contas: { [A]: conta(A, "Zebra"), [G]: conta(G, "Agência", true) },
    clientes: { [G]: [cliente(B, "Árvore"), cliente("1111111111")] },
  });
  assert.deepEqual(await contasDoLogin("t", g.opcoes), {
    contas: [
      { id: B, nome: "Árvore", viaGerente: G },
      { id: A, nome: "Zebra", viaGerente: null },
      { id: "1111111111", nome: null, viaGerente: G },
    ],
    truncado: false,
  });
  assert.deepEqual(g.pedidos.map((p) => [p.id, p.login]), [[A, A], [G, G], [G, G]]);
  assert.match(g.pedidos[0].query, /FROM customer LIMIT 1$/);
  assert.match(g.pedidos[2].query, /customer_client\.status = 'ENABLED' AND customer_client\.manager = FALSE/);
});

test("repetida: acesso direto ganha do acesso por gerente, em qualquer ordem", async () => {
  const g = google({ acessiveis: [G, A], contas: { [G]: conta(G, "Agência", true), [A]: conta(A, "Loja") }, clientes: { [G]: [cliente(A, "Loja")] } });
  assert.deepEqual((await contasDoLogin("t", g.opcoes)).contas, [{ id: A, nome: "Loja", viaGerente: null }]);
});

test("conta sem permissão, desativada ou cancelada é pulada", async () => {
  const g = google({
    acessiveis: [A, B, G],
    contas: { [A]: { status: 403, codigo: "CUSTOMER_NOT_ENABLED" }, [B]: conta(B, "Velha", false, "CANCELED"), [G]: conta(G, "Loja") },
  });
  assert.deepEqual(await contasDoLogin("t", g.opcoes), { contas: [{ id: G, nome: "Loja", viaGerente: null }], truncado: false });
});

test("acesso pendente, não autenticado e limite derrubam a lista", async () => {
  for (const [falha, tipo] of [
    [{ status: 403, codigo: "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION" }, "acesso_pendente"],
    [{ status: 401 }, "nao_autenticado"],
    [{ status: 429 }, "limite"],
  ] as const) {
    const g = google({ acessiveis: [A, B], contas: { [B]: falha } });
    await assert.rejects(contasDoLogin("t", g.opcoes), (e) => e instanceof ErroGoogleAds && e.tipo === tipo);
  }
});

test("instabilidade numa conta só a pula e avisa; se não sobra nenhuma, o erro sobe", async () => {
  const uma = google({ acessiveis: [A, B], contas: { [B]: { status: 503 } } });
  assert.deepEqual(await contasDoLogin("t", uma.opcoes), { contas: [{ id: A, nome: `Loja ${A}`, viaGerente: null }], truncado: true });
  const nenhuma = google({ acessiveis: [B], contas: { [B]: { status: 503 } } });
  await assert.rejects(contasDoLogin("t", nenhuma.opcoes), (e) => e instanceof ErroGoogleAds && e.tipo === "transitorio");
});

const ids = (n: number, base = 2_000_000_000) => Array.from({ length: n }, (_, i) => String(base + i));

test("teto de 20 contas do login, 5 por vez", async () => {
  const g = google({ acessiveis: ids(23) });
  const r = await contasDoLogin("t", g.opcoes);
  assert.equal(r.contas.length, 20);
  assert.equal(r.truncado, true);
  assert.equal(g.pedidos.length, 20);
  assert.equal(g.pico(), 5);
});

test("teto de 300 contas", async () => {
  const g = google({ acessiveis: [G], contas: { [G]: conta(G, "Agência", true) }, clientes: { [G]: ids(301).map((i) => cliente(i, "x")) } });
  const r = await contasDoLogin("t", g.opcoes);
  assert.equal(r.contas.length, 300);
  assert.equal(r.truncado, true);
});

test("conferirConta: direta e por gerente, com o login-customer-id certo", async () => {
  const g = google({ acessiveis: [], contas: { [A]: conta(A, "Loja Exemplo") } });
  assert.deepEqual(await conferirConta("t", { conta: A, viaGerente: null }, g.opcoes), { id: A, nome: "Loja Exemplo" });
  assert.deepEqual(await conferirConta("t", { conta: A, viaGerente: G }, g.opcoes), { id: A, nome: "Loja Exemplo" });
  assert.deepEqual(g.pedidos.map((p) => [p.id, p.login]), [[A, A], [A, G]]);
});

test("conferirConta: negada, gerente, desativada ou id trocado é null", async () => {
  for (const resposta of [{ status: 403, codigo: "USER_PERMISSION_DENIED" }, { status: 400 }, conta(A, "Agência", true), conta(A, "x", false, "SUSPENDED"), conta(B, "Outra")]) {
    const g = google({ acessiveis: [], contas: { [A]: resposta } });
    assert.equal(await conferirConta("t", { conta: A, viaGerente: null }, g.opcoes), null);
  }
});

test("conferirConta: o que não é recusa sobe", async () => {
  for (const falha of [{ status: 401 }, { status: 429 }, { status: 500 }, { status: 403, codigo: "DEVELOPER_TOKEN_NOT_APPROVED" }]) {
    const g = google({ acessiveis: [], contas: { [A]: falha } });
    await assert.rejects(conferirConta("t", { conta: A, viaGerente: null }, g.opcoes), ErroGoogleAds);
  }
});

test("conferirConta: resposta ilegível do Google é erro, não conta inválida", async () => {
  const fetchImpl = (async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(conferirConta("t", { conta: A, viaGerente: null }, { fetchImpl, env: {} }), ErroGoogleAds);
});
