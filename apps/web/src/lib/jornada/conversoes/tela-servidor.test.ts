import assert from "node:assert/strict";
import { test } from "node:test";

import type { Conversoes } from "./config";
import { notaDaMeta, opcoesDasConversoes, resumoDasConversoes, type DepsDaTela } from "./tela-servidor";

/** A nota da Meta e as opções, sem rede. Dados inventados. */

const CAMPANHA = "55555555-5555-4555-8555-555555555555";
const escolha: Conversoes = { yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: CAMPANHA, google: null };
const campanha = { id: CAMPANHA, name: "Campanha", metadata: { settings: { integracoes: { meta: { pixel_id: "123456789", capi_token: "token-secreto", test_code: "TEST9" } } } } };
const responde = (status: number, corpo: unknown) => (async () => new Response(JSON.stringify(corpo), { status })) as typeof fetch;
const boa = { web: [{ event_name: "Purchase", event_match_quality: { composite_score: 9 } }, { event_name: "Lead", event_match_quality: { composite_score: 6.2 } }] };

function deps(muda: Partial<DepsDaTela> = {}): DepsDaTela {
  return {
    agora: () => new Date("2026-12-24T12:00:00Z"),
    conversoes: async () => escolha,
    conexao: async () => null,
    linhas: async () => ({ linhas: [], parcial: false }),
    problema: async () => null,
    campanhas: async () => [campanha],
    fetch: responde(200, boa),
    token: async () => ({ ok: false, motivo: "sem_conexao" }),
    pesquisar: async () => [],
    ...muda,
  };
}

test("a nota é a do Lead; o token vai no cabeçalho e não na URL", async () => {
  const pedidos: [string, RequestInit | undefined][] = [];
  const espia = (async (url: string, init?: RequestInit) => { pedidos.push([String(url), init]); return new Response(JSON.stringify(boa)); }) as typeof fetch;
  assert.equal(await notaDaMeta("123456789", "token-secreto", espia), 6.2);
  const [url, init] = pedidos[0];
  assert.match(url, /^https:\/\/graph\.facebook\.com\/v\d+\.\d+\/dataset_quality\?dataset_id=123456789&fields=/);
  assert.doesNotMatch(url, /token-secreto|access_token/);
  assert.equal((init?.headers as Record<string, string>).authorization, "Bearer token-secreto");
});

test("qualquer falha ou forma inesperada é nota nula", async () => {
  const casos: typeof fetch[] = [
    responde(400, boa), responde(200, {}), responde(200, { web: "x" }), responde(200, { web: [] }),
    responde(200, { web: [{ event_name: "Lead" }] }), responde(200, { web: [{ event_name: "Lead", event_match_quality: { composite_score: 11 } }] }),
    (async () => new Response("<html>")) as typeof fetch, (async () => { throw new Error("rede"); }) as typeof fetch,
  ];
  for (const f of casos) assert.equal(await notaDaMeta("123456789", "t", f), null);
});

test("a nota só é pedida com o envio ligado", async () => {
  assert.equal((await resumoDasConversoes("loja", deps())).notaDaMeta, 6.2);
  const desligada = await resumoDasConversoes("loja", deps({ conversoes: async () => null, fetch: (async () => { throw new Error("não era para chamar"); }) as typeof fetch }));
  assert.deepEqual([desligada.ligado, desligada.notaDaMeta, desligada.desde], [false, null, "2026-12-17T12:00:00.000Z"]);
});

test("opções: os pixels sem o código de acesso, e as ações de importação ativas", async () => {
  const consultas: string[] = [];
  const conexao = { customerId: "1000000001", loginCustomerId: null };
  const conectada = async () => ({ status: "ativa", customerId: "1000000001" }) as unknown as Awaited<ReturnType<DepsDaTela["conexao"]>>;
  const comGoogle = deps({
    conexao: conectada,
    token: (async () => ({ ok: true, token: "t", conexao })) as unknown as DepsDaTela["token"],
    pesquisar: async (_t, p) => { consultas.push(p.query); return [{ conversionAction: { id: "11", name: "Venda" } }, { lixo: true }]; },
  });
  const r = await opcoesDasConversoes("loja", comGoogle);
  assert.deepEqual(r, {
    pixels: [{ campanhaId: CAMPANHA, nome: "Campanha", pixelId: "123456789", temCodigoDeTeste: true }],
    google: { situacao: "ok", conta: "1000000001", acoes: [{ id: "11", nome: "Venda" }] },
  });
  assert.doesNotMatch(JSON.stringify(r), /token-secreto|TEST9/);
  assert.match(consultas[0], /UPLOAD_CLICKS/);
  assert.match(consultas[0], /ENABLED/);
  const situacao = async (muda: Partial<DepsDaTela>) => (await opcoesDasConversoes("loja", deps(muda))).google.situacao;
  assert.equal(await situacao({}), "sem_conexao");
  assert.equal(await situacao({ conexao: conectada, token: async () => ({ ok: false, motivo: "falhou" }) }), "sem_resposta");
  assert.equal(await situacao({ conexao: async () => ({ status: "ativa", customerId: null }) as unknown as Awaited<ReturnType<DepsDaTela["conexao"]>> }), "sem_conta");
});
