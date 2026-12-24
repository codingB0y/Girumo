import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET as planilha } from "./planilha/route";
import { GET as palavras } from "./route";

/** As rotas da tela Palavras, com a sessão por Bearer contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const BANCO = {
  gastoGoogle: 165, googleLidoAte: "2026-12-20", custoPalavras: 110, totalPagas: 1,
  pagas: [{ chave: "calca", nome: "calça", custo: 110, cliques: 9, contatos: 1, pedidos: 4, pagos: 4, vendido: 900, pagina: "loja-exemplo.com.br/comprar", perdido: 40, posicaoDeGraca: null }],
  demais: null, resumoPago: { pedidos: 4, pagos: 4, vendido: 900, semPalavra: 0 }, resumoGraca: { pedidos: 0, pagos: 0, vendido: 0 },
  totalGraca: 0, graca: [], grupos: [], posicao: { agora: null, antes: null }, buscaNoPeriodo: false, buscaLidaAte: null,
};

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    "POST /rest/v1/rpc/journey_words": BANCO,
    "GET /rest/v1/googleads_connections": [],
    "GET /rest/v1/organic_properties": [],
    "GET /rest/v1/journey_visits": [],
  };
});

const pedir = (caminho: string) => new Request(`http://painel.test/api/jornada/${caminho}`, { headers: { authorization: "Bearer sessao" } });
const PERIODO = "de=2026-12-01&ate=2026-12-20";

test("a loja é a da sessão em toda leitura, nunca a da URL", async () => {
  const r = await palavras(pedir(`palavras?${PERIODO}&tenant_id=loja-x&p_tenant=loja-x`));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const rpc = chamadas.find((c) => c.url.pathname.endsWith("/journey_words"))!.corpo as Record<string, unknown>;
  assert.notEqual(rpc.p_tenant, "loja-x");
  for (const c of chamadas.filter((x) => /googleads|organic_properties|journey_visits/.test(x.url.pathname))) {
    assert.equal(c.url.searchParams.get("tenant_id"), `eq.${rpc.p_tenant}`, c.url.pathname);
  }
});

test("Jornada desligada: 403 sem ler palavra nenhuma", async () => {
  tabelas["GET /rest/v1/tenant_settings"] = [{ journey_enabled: false }];
  for (const rota of [() => palavras(pedir("palavras")), () => planilha(pedir("palavras/planilha"))]) {
    assert.equal((await rota()).status, 403);
  }
  assert.equal(chamadas.some((c) => c.url.pathname.includes("journey_words")), false);
});

test("operação não recebe gasto, retorno nem recomendação com dinheiro, na tela e na planilha", async () => {
  papel = "operator";
  const corpo = await (await palavras(pedir(`palavras?${PERIODO}`))).json();
  assert.equal(corpo.veGasto, false);
  assert.deepEqual(corpo.linhas.map((l: { gasto: unknown; retorno: unknown }) => [l.gasto, l.retorno]), [[null, null]]);
  assert.deepEqual(corpo.recomendacoes, []);
  assert.doesNotMatch(JSON.stringify(corpo), /110|165/);
  assert.doesNotMatch(await (await planilha(pedir(`palavras/planilha?${PERIODO}`))).text(), /Gasto|Retorno|110|165/);
});

test("a planilha tem as linhas e os números da tela, e recusa tipo desconhecido", async () => {
  const tela = await (await palavras(pedir(`palavras?${PERIODO}`))).json();
  const r = await planilha(pedir(`palavras/planilha?${PERIODO}&tipo=anuncio`));
  const linhas = (await r.text()).trim().split("\r\n");
  assert.equal(linhas.length, 1 + tela.linhas.length);
  assert.match(linhas[1], /"calça";"\/comprar";"No anúncio";"–";"9";"1";"R\$\u00a0900";"R\$\u00a0110,00";"8,2×"/);
  assert.match(linhas[2], /"sem palavra \(outras campanhas\)".*"R\$\u00a055,00"/);
  assert.equal((await planilha(pedir("palavras/planilha?tipo=x"))).status, 400);
});

test("parâmetro errado não chega ao banco", async () => {
  assert.equal((await palavras(pedir("palavras?credito=meio"))).status, 400);
  assert.equal(chamadas.some((c) => c.url.pathname.includes("journey_words")), false);
});
