// apps/web/src/lib/stores/jornada-paginas-do-modelo.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { registrarPaginasDoModelo } from "./jornada-paginas-do-modelo";

/** As páginas que o modelo publica, registradas no funil. Dados inventados (repo público). */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const TABELA = "/rest/v1/journey_pages";
const PAGINAS = [
  { host: "www.girumo.test", path: "/s/loja/grupo-vip" },
  { host: "links.loja.test", path: "/s/grupo-vip" },
];

beforeEach(() => {
  chamadas.length = 0;
  tabelas = { [`POST ${TABELA}`]: [], [`PATCH ${TABELA}`]: [] };
});

test("insere o que falta sem sobrescrever e só corrige o que não é da loja", async () => {
  await registrarPaginasDoModelo("loja-a", PAGINAS, "vip");

  const [inserido, ...mudancas] = chamadas;
  assert.equal(inserido.metodo, "POST");
  assert.equal(inserido.url.searchParams.get("on_conflict"), "tenant_id,host,path");
  assert.deepEqual(
    inserido.corpo,
    PAGINAS.map((p) => ({ tenant_id: "loja-a", ...p, funnel: "vip", source: "modelo" })),
  );

  assert.equal(mudancas.length, 2);
  mudancas.forEach((c, i) => {
    assert.equal(c.metodo, "PATCH");
    assert.deepEqual(c.corpo, { funnel: "vip", source: "modelo" });
    assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-a");
    assert.equal(c.url.searchParams.get("host"), `eq.${PAGINAS[i].host}`);
    assert.equal(c.url.searchParams.get("path"), `eq.${PAGINAS[i].path}`);
    assert.equal(c.url.searchParams.get("source"), "in.(auto,modelo)");
  });
});

test("sem endereço não consulta nada", async () => {
  await registrarPaginasDoModelo("loja-a", [], "vip");
  assert.equal(chamadas.length, 0);
});

test("erro do banco sobe", async () => {
  tabelas = { [`POST ${TABELA}`]: () => ({ status: 500, corpo: { message: "fora" } }) };
  await assert.rejects(registrarPaginasDoModelo("loja-a", PAGINAS, "vip"));
});
