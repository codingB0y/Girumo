import assert from "node:assert/strict";
import { test } from "node:test";

import { acharOuCriarAcao, NOME_DA_ACAO } from "./acao";
import { ErroGoogleAds, type OpcoesApi } from "./api";

const CONTA = "1234567890";
const GERENTE = "0987654321";

type Acao = { id: string; type: string; status: string };

function google(existentes: Record<string, Acao>, duplicados: string[] = [], falhaNaCriacao?: number) {
  const buscados: string[] = [];
  const criados: string[] = [];
  const logins: (string | null)[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    logins.push(new Headers(init.headers).get("login-customer-id"));
    const corpo = JSON.parse(String(init.body)) as { query?: string; operations?: { create: { name: string } }[] };
    if (url.endsWith("googleAds:search")) {
      const nome = /conversion_action\.name = '([^']*)'$/.exec(corpo.query!)![1];
      buscados.push(nome);
      const a = existentes[nome];
      return Response.json({ results: a ? [{ conversionAction: { ...a, name: nome } }] : [] });
    }
    const nome = corpo.operations![0].create.name;
    if (falhaNaCriacao) return Response.json({ error: { code: falhaNaCriacao } }, { status: falhaNaCriacao });
    if (duplicados.includes(nome) || existentes[nome]) {
      return Response.json({ error: { code: 400, details: [{ errors: [{ errorCode: { conversionActionError: "DUPLICATE_NAME" } }] }] } }, { status: 400 });
    }
    criados.push(nome);
    return Response.json({ results: [{ resourceName: `customers/${CONTA}/conversionActions/987654321` }] });
  }) as unknown as typeof fetch;
  return { buscados, criados, logins, opcoes: { fetchImpl, env: {} } satisfies OpcoesApi };
}

const PEDIDO = { conta: CONTA, loginConta: null };

test("nome fixo", () => assert.equal(NOME_DA_ACAO, "Girumo: conversa do chat"));

test("reaproveita a ação UPLOAD_CLICKS ativa", async () => {
  const g = google({ [NOME_DA_ACAO]: { id: "111", type: "UPLOAD_CLICKS", status: "ENABLED" } });
  assert.deepEqual(await acharOuCriarAcao("t", PEDIDO, g.opcoes), { id: "111", nome: NOME_DA_ACAO, criada: false });
  assert.deepEqual(g.criados, []);
});

test("cria quando não existe, pela gerente quando há", async () => {
  const g = google({});
  assert.deepEqual(await acharOuCriarAcao("t", { conta: CONTA, loginConta: GERENTE }, g.opcoes), { id: "987654321", nome: NOME_DA_ACAO, criada: true });
  assert.deepEqual(g.logins, [GERENTE, GERENTE]);
});

test("nome ocupado por outro tipo ou escondida: tenta o 2, e reaproveita o 2 se já for o certo", async () => {
  for (const ocupada of [{ type: "WEBPAGE", status: "ENABLED" }, { type: "UPLOAD_CLICKS", status: "HIDDEN" }]) {
    const g = google({ [NOME_DA_ACAO]: { id: "1", ...ocupada } });
    assert.deepEqual(await acharOuCriarAcao("t", PEDIDO, g.opcoes), { id: "987654321", nome: `${NOME_DA_ACAO} 2`, criada: true });
  }
  const g = google({ [`${NOME_DA_ACAO} 2`]: { id: "222", type: "UPLOAD_CLICKS", status: "ENABLED" } }, [NOME_DA_ACAO]);
  assert.deepEqual(await acharOuCriarAcao("t", PEDIDO, g.opcoes), { id: "222", nome: `${NOME_DA_ACAO} 2`, criada: false });
});

test("esgotou os três nomes: DUPLICATE_NAME", async () => {
  const g = google({}, [NOME_DA_ACAO, `${NOME_DA_ACAO} 2`, `${NOME_DA_ACAO} 3`]);
  await assert.rejects(acharOuCriarAcao("t", PEDIDO, g.opcoes), (e) => e instanceof ErroGoogleAds && e.codigo === "DUPLICATE_NAME");
  assert.deepEqual(g.buscados, [NOME_DA_ACAO, `${NOME_DA_ACAO} 2`, `${NOME_DA_ACAO} 3`]);
});

test("outro erro na criação sobe sem tentar outro nome", async () => {
  const g = google({}, [], 403);
  await assert.rejects(acharOuCriarAcao("t", PEDIDO, g.opcoes), (e) => e instanceof ErroGoogleAds && e.tipo === "sem_permissao");
  assert.equal(g.buscados.length, 1);
});
