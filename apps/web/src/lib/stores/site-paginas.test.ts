// apps/web/src/lib/stores/site-paginas.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import {
  criarPagina,
  excluirPagina,
  gravarRedirecionamento,
  listarEnderecosAntigos,
  listarRedirecionamentos,
  listarPaginas,
  lojaNoAr,
  listarVersoes,
  paginaDaLoja,
  paginaNoAr,
  paginasParaABusca,
  gravarRedirecionamentos,
  publicadaDaPagina,
  publicarPagina,
  redirecionamentoDe,
  salvarPagina,
  versaoDaPagina,
} from "./site-paginas";

/** Páginas do site contra um PostgREST de mentira. Dados inventados (repo público). */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const LOJA = "loja-a";
const ID = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const FOTO = { conteudo: { titulo: "Oi" }, escondidas: ["prova"], versao_do_modelo: 1 };
const LINHA = {
  id: ID,
  path: "/grupo-vip",
  name: "Grupo VIP",
  model: "grupo-vip",
  model_version: 2,
  draft: { titulo: "Oi de novo" },
  published: FOTO,
  published_version: 3,
  published_at: "2026-12-24T12:00:00.000Z",
  status: "no_ar",
  hidden: [],
  confirmed: ["prova.titulo"],
  seo: { titulo: "Grupo" },
  rev: 7,
  created_at: "2026-12-24T11:00:00.000Z",
  updated_at: "2026-12-24T12:00:00.000Z",
};
const erro = (code: string, message: string) => () => ({ status: code === "23505" ? 409 : 400, corpo: { code, message } });
const filtro = (c: Chamada, nome: string) => c.url.searchParams.get(nome);
const PAGINAS = "/rest/v1/site_pages";
const REDIRECIONAMENTOS = "/rest/v1/site_redirects";

beforeEach(() => {
  chamadas.length = 0;
  tabelas = {};
});

test("toda leitura leva a loja", async () => {
  tabelas = {
    [`GET ${PAGINAS}`]: [LINHA],
    "GET /rest/v1/site_page_versions": [{ version: 3, model_version: 1, published_at: LINHA.published_at, content: FOTO }],
    [`GET ${REDIRECIONAMENTOS}`]: [{ to_path: "/novo" }],
  };
  await listarPaginas(LOJA);
  await paginaDaLoja(LOJA, ID);
  await paginaNoAr(LOJA, "/grupo-vip");
  await listarVersoes(LOJA, ID);
  await versaoDaPagina(LOJA, ID, 3);
  await redirecionamentoDe(LOJA, "/velho");
  assert.equal(chamadas.length, 6);
  for (const c of chamadas) assert.equal(filtro(c, "tenant_id"), "eq.loja-a", c.url.href);
});

test("a página no ar vem da foto publicada, nunca do rascunho, e só com situação no_ar", async () => {
  tabelas = { [`GET ${PAGINAS}`]: [LINHA] };
  assert.deepEqual(await paginaNoAr(LOJA, "/grupo-vip"), {
    id: ID,
    caminho: "/grupo-vip",
    modelo: "grupo-vip",
    versao: 3,
    publicada: { conteudo: { titulo: "Oi" }, escondidas: ["prova"], versaoDoModelo: 1 },
    publicadaEm: LINHA.published_at,
    busca: { titulo: "Grupo" },
    teste: null,
  });
  assert.equal(filtro(chamadas[0], "status"), "eq.no_ar");
  assert.equal(filtro(chamadas[0], "path"), "eq./grupo-vip");
  assert.ok(!filtro(chamadas[0], "select")?.includes("draft"));
  tabelas = { [`GET ${PAGINAS}`]: [] };
  assert.equal(await paginaNoAr(LOJA, "/x"), null);
});

test("o teste A/B vem na mesma consulta da página; sem a tabela no banco, a página abre sem ele", async () => {
  const teste = { id: ID, field: "titulo", part: "chamada", options: ["Oi", "Olá"], status: "rodando" };
  tabelas = { [`GET ${PAGINAS}`]: [{ ...LINHA, site_tests: [teste] }] };
  chamadas.length = 0;
  assert.deepEqual((await paginaNoAr(LOJA, "/grupo-vip"))?.teste, { id: ID, field: "titulo", options: ["Oi", "Olá"] });
  assert.equal(chamadas.length, 1);
  assert.equal(filtro(chamadas[0], "site_tests.status"), "eq.rodando");
  assert.equal(filtro(chamadas[0], "site_tests.tenant_id"), "eq.loja-a");
  // Parte escondida no que está no ar: não há o que testar.
  tabelas = { [`GET ${PAGINAS}`]: [{ ...LINHA, site_tests: [{ ...teste, part: "prova" }] }] };
  assert.equal((await paginaNoAr(LOJA, "/grupo-vip"))?.teste, null);

  tabelas = {
    [`GET ${PAGINAS}`]: (c: Chamada) =>
      filtro(c, "select")?.includes("site_tests")
        ? { status: 400, corpo: { code: "PGRST200", message: "Could not find a relationship" } }
        : { status: 200, corpo: [LINHA] },
  };
  assert.equal((await paginaNoAr(LOJA, "/grupo-vip"))?.teste, null);
});

test("listar passa das 1.000 linhas, em ordem estável", async () => {
  tabelas = {
    [`GET ${PAGINAS}`]: (c: Chamada) => ({ status: 200, corpo: Array(filtro(c, "offset") === "1000" ? 2 : 1000).fill(LINHA) }),
  };
  assert.equal((await listarPaginas(LOJA)).length, 1002);
  assert.equal(filtro(chamadas[0], "order"), "created_at.desc,path.asc"); // same instant: by address, not by random id
});

test("criar: devolve o id; caminho repetido, reservado ou torto vira motivo", async () => {
  const nova = { caminho: "/loja", nome: "Loja", modelo: "loja", versaoDoModelo: 1, rascunho: {} };
  tabelas = { [`POST ${PAGINAS}`]: () => ({ status: 201, corpo: { id: ID } }) };
  assert.deepEqual(await criarPagina(LOJA, nova), { ok: true, id: ID });
  assert.equal((chamadas[0].corpo as Record<string, unknown>).tenant_id, LOJA);
  for (const [codigo, constraint, motivo] of [
    ["23505", "site_pages_tenant_path_key", "caminho_em_uso"],
    ["23514", "site_pages_path_reservado", "caminho_reservado"],
    ["23514", "site_pages_path_formato", "caminho_invalido"],
  ]) {
    tabelas = { [`POST ${PAGINAS}`]: erro(codigo, `violates constraint "${constraint}"`) };
    assert.deepEqual(await criarPagina(LOJA, nova), { ok: false, motivo });
  }
  tabelas = { [`POST ${PAGINAS}`]: erro("23514", 'violates check constraint "site_pages_nome_tamanho"') };
  await assert.rejects(criarPagina(LOJA, nova), /nome_tamanho/);
});

test("salvar leva a loja e o rev no filtro; ninguém casou = rev", async () => {
  tabelas = { [`PATCH ${PAGINAS}`]: [{ rev: 8 }] };
  assert.deepEqual(await salvarPagina(LOJA, ID, 7, { rascunho: { titulo: "x" }, escondidas: ["prova"] }), { ok: true, rev: 8 });
  const [c] = chamadas;
  assert.deepEqual(["tenant_id", "id", "rev"].map((n) => filtro(c, n)), ["eq.loja-a", `eq.${ID}`, "eq.7"]);
  assert.deepEqual(Object.keys(c.corpo as object).sort(), ["draft", "hidden", "rev", "updated_at"]);
  tabelas = { [`PATCH ${PAGINAS}`]: [] };
  assert.deepEqual(await salvarPagina(LOJA, ID, 6, { nome: "x" }), { ok: false, motivo: "rev" });
  tabelas = { [`PATCH ${PAGINAS}`]: erro("23505", '"site_pages_tenant_path_key"') };
  assert.deepEqual(await salvarPagina(LOJA, ID, 7, { caminho: "/loja" }), { ok: false, motivo: "caminho_em_uso" });
});

test("pausar e voltar só em página já publicada", async () => {
  tabelas = { [`PATCH ${PAGINAS}`]: [{ rev: 8 }] };
  await salvarPagina(LOJA, ID, 7, { situacao: "pausada" });
  assert.equal(filtro(chamadas[0], "published_version"), "not.is.null");
  assert.equal((chamadas[0].corpo as Record<string, unknown>).status, "pausada");
});

test("publicar passa pela RPC com a loja; os dois erros dela viram motivo", async () => {
  tabelas = { "POST /rest/v1/rpc/site_publish": () => ({ status: 200, corpo: 4 }) };
  assert.deepEqual(await publicarPagina(LOJA, ID, 7, "usuario-1"), { ok: true, versao: 4, rev: 8 });
  assert.deepEqual(chamadas[0].corpo, { p_tenant: LOJA, p_page: ID, p_rev: 7, p_por: "usuario-1" });
  tabelas = { "POST /rest/v1/rpc/site_publish": erro("P0001", "versao") };
  assert.deepEqual(await publicarPagina(LOJA, ID, 6, null), { ok: false, motivo: "rev" });
  tabelas = { "POST /rest/v1/rpc/site_publish": erro("P0001", "pagina_nao_encontrada") };
  assert.deepEqual(await publicarPagina(LOJA, ID, 7, null), { ok: false, motivo: "nao_encontrada" });
  tabelas = { "POST /rest/v1/rpc/site_publish": erro("XX000", "banco fora") };
  await assert.rejects(publicarPagina(LOJA, ID, 7, null), /banco fora/);
});

test("excluir só o que nunca foi ao ar", async () => {
  tabelas = { [`DELETE ${PAGINAS}`]: [{ id: ID }] };
  assert.equal(await excluirPagina(LOJA, ID), true);
  assert.equal(filtro(chamadas[0], "tenant_id"), "eq.loja-a");
  assert.equal(filtro(chamadas[0], "published_version"), "is.null");
  tabelas = { [`DELETE ${PAGINAS}`]: [] };
  assert.equal(await excluirPagina(LOJA, ID), false);
});

test("redirecionar: quem apontava para o endereço velho passa a apontar para o novo, num comando só", async () => {
  tabelas = {
    [`GET ${REDIRECIONAMENTOS}`]: [{ from_path: "/primeiro", to_path: "/b" }, { from_path: "/c", to_path: "/b" }, { from_path: "/outro", to_path: "/x" }],
    [`DELETE ${REDIRECIONAMENTOS}`]: () => ({ status: 204 }),
    [`POST ${REDIRECIONAMENTOS}`]: () => ({ status: 201 }),
  };
  assert.deepEqual(await gravarRedirecionamento(LOJA, "/b", "/c"), { ok: true });
  const de = (m: string) => chamadas.find((c) => c.metodo === m) as Chamada;
  assert.equal(filtro(de("GET"), "tenant_id"), "eq.loja-a");
  // O endereço novo é página no ar: o que saía dele (a loja voltou a um endereço antigo) sai antes.
  assert.deepEqual(["tenant_id", "from_path"].map((n) => filtro(de("DELETE"), n)), ["eq.loja-a", "eq./c"]);
  assert.equal(filtro(de("POST"), "on_conflict"), "tenant_id,from_path");
  assert.deepEqual(de("POST").corpo, [
    { tenant_id: LOJA, from_path: "/primeiro", to_path: "/c" },
    { tenant_id: LOJA, from_path: "/b", to_path: "/c" },
  ]);
});

test("redirecionar: para ele mesmo nem consulta; teto, círculo e formato viram motivo", async () => {
  assert.deepEqual(await gravarRedirecionamento(LOJA, "/b", "/b"), { ok: false, motivo: "mesmo_caminho" });
  assert.equal(chamadas.length, 0);
  for (const [codigo, mensagem, motivo] of [
    ["P0001", "limite_de_redirecionamentos", "limite"],
    ["P0001", "redirecionamento_em_circulo", "circulo"],
    ["23514", 'violates check constraint "site_redirects_to_formato"', "caminho_invalido"],
    ["23514", 'violates check constraint "site_redirects_to_reservado"', "caminho_reservado"],
  ]) {
    tabelas = {
      [`GET ${REDIRECIONAMENTOS}`]: [],
      [`DELETE ${REDIRECIONAMENTOS}`]: () => ({ status: 204 }),
      [`POST ${REDIRECIONAMENTOS}`]: erro(codigo, mensagem),
    };
    assert.deepEqual(await gravarRedirecionamento(LOJA, "/b", "/c"), { ok: false, motivo });
  }
});

test("para a busca: só no ar, da loja, e sai a que a loja tirou", async () => {
  tabelas = { [`GET ${PAGINAS}`]: [
    { path: "/", published_at: "2026-12-24T12:00:00Z", seo: {} },
    { path: "/fora", published_at: "2026-12-24T12:00:00Z", seo: { indexar: false } },
    { path: "/vip", published_at: null, seo: { indexar: true } },
  ] };
  assert.deepEqual(await paginasParaABusca(LOJA), [{ caminho: "/", publicadaEm: "2026-12-24T12:00:00Z" }, { caminho: "/vip", publicadaEm: null }]);
  assert.equal(filtro(chamadas[0], "tenant_id"), "eq.loja-a");
  assert.equal(filtro(chamadas[0], "status"), "eq.no_ar");
});

test("a lista de endereços antigos entra num comando só, com a loja em cada linha", async () => {
  tabelas = { "POST /rest/v1/site_redirects": [] };
  assert.deepEqual(await gravarRedirecionamentos(LOJA, []), { ok: true });
  assert.equal(chamadas.length, 0);
  await gravarRedirecionamentos(LOJA, [{ de: "/a.html", para: "/vip" }, { de: "/b", para: "/" }]);
  assert.equal(chamadas.length, 1);
  assert.equal(filtro(chamadas[0], "on_conflict"), "tenant_id,from_path");
  assert.deepEqual(chamadas[0].corpo, [{ tenant_id: LOJA, from_path: "/a.html", to_path: "/vip" }, { tenant_id: LOJA, from_path: "/b", to_path: "/" }]);
});

test("a foto publicada vem com a loja; sem publicação é null", async () => {
  tabelas = { [`GET ${PAGINAS}`]: [{ published: FOTO }] };
  assert.deepEqual(await publicadaDaPagina(LOJA, ID), { conteudo: { titulo: "Oi" }, escondidas: ["prova"], versaoDoModelo: 1 });
  assert.equal(filtro(chamadas[0], "tenant_id"), "eq.loja-a");
  tabelas = { [`GET ${PAGINAS}`]: [{ published: null }] };
  assert.equal(await publicadaDaPagina(LOJA, ID), null);
  tabelas = { [`GET ${PAGINAS}`]: [] };
  assert.equal(await publicadaDaPagina(LOJA, ID), null);
});

test("a Loja no ar: só os campos das prateleiras, sempre com a loja", async () => {
  tabelas = {
    [`GET ${PAGINAS}`]: [{
      path: "/loja", escondidas: [], versao_do_modelo: 1, destaque_menu: "Mais levados", destaque_titulo: null, destaque_produtos: ["a"], prateleiras: null, destaque_bolha: "Levados",
    }],
  };
  assert.deepEqual(await lojaNoAr(LOJA), {
    caminho: "/loja", escondidas: [], versaoDoModelo: 1, conteudo: { destaque_menu: "Mais levados", destaque_produtos: ["a"], destaque_bolha: "Levados" },
  });
  const [c] = chamadas;
  assert.equal(filtro(c, "tenant_id"), "eq.loja-a");
  assert.equal(filtro(c, "model"), "eq.loja");
  assert.equal(filtro(c, "status"), "eq.no_ar");
  assert.match(filtro(c, "select")!, /destaque_bolha:published->conteudo->destaque_bolha/);
  assert.doesNotMatch(filtro(c, "select")!, /(^|,)published(,|$)/);
  tabelas = { [`GET ${PAGINAS}`]: [] };
  assert.equal(await lojaNoAr(LOJA), null);
});

test("endereços antigos: o mantido sai à parte, e o banco ainda sem a coluna `keep` responde como antes", async () => {
  tabelas = { [`GET ${REDIRECIONAMENTOS}`]: [{ from_path: "/a", to_path: "/vip" }] };
  assert.deepEqual(await listarEnderecosAntigos(LOJA), { redirecionamentos: { "/a": "/vip" }, mantidos: {} });
  assert.equal(await redirecionamentoDe(LOJA, "/a"), "/vip");

  const mantida = { from_path: "/comprar/kit-exemplo", to_path: "/produto/x", keep: true };
  tabelas = { [`GET ${REDIRECIONAMENTOS}`]: [{ from_path: "/a", to_path: "/vip", keep: false }, mantida] };
  assert.deepEqual(await listarEnderecosAntigos(LOJA), { redirecionamentos: { "/a": "/vip" }, mantidos: { "/comprar/kit-exemplo": "/produto/x" } });
  assert.deepEqual(await listarRedirecionamentos(LOJA), { "/a": "/vip" });
  tabelas = { [`GET ${REDIRECIONAMENTOS}`]: [mantida] };
  assert.equal(await redirecionamentoDe(LOJA, "/comprar/kit-exemplo"), null);

  for (const c of chamadas) {
    assert.equal(filtro(c, "tenant_id"), "eq.loja-a");
    assert.equal(c.url.search.includes("keep"), false, "citar a coluna derrubaria as páginas antes da migração");
    assert.equal(filtro(c, "select"), "*");
  }
});

test("redirecionar: linha mantida que passa a levar a uma página sai antes, e volta como redirecionamento comum", async () => {
  tabelas = {
    [`GET ${REDIRECIONAMENTOS}`]: [
      { from_path: "/b", to_path: "/produto/x", keep: true }, { from_path: "/k1", to_path: "/b", keep: true },
      { from_path: "/k2", to_path: "/produto/y", keep: true }, { from_path: "/a", to_path: "/b", keep: false },
    ],
    [`DELETE ${REDIRECIONAMENTOS}`]: () => ({ status: 204 }),
    [`POST ${REDIRECIONAMENTOS}`]: () => ({ status: 201 }),
  };
  assert.deepEqual(await gravarRedirecionamento(LOJA, "/b", "/c"), { ok: true });
  assert.deepEqual(chamadas.filter((c) => c.metodo === "DELETE").map((c) => filtro(c, "from_path")), ["eq./c", "eq./k1", "eq./b"]);
  assert.deepEqual((chamadas.at(-1)!.corpo as { from_path: string; to_path: string }[]).map((l) => [l.from_path, l.to_path]), [["/a", "/c"], ["/k1", "/c"], ["/b", "/c"]]);
});
