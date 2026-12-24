// apps/web/src/lib/modelos/endereco-da-loja.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { garantirEnderecoDaLoja } from "./endereco-da-loja";

/** O `<loja>` de `/s/<loja>/…`, criado na primeira publicação. Dados inventados (repo público). */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const AJUSTES = "/rest/v1/site_settings";
const LINHA = { tenant_id: "loja-a", slug: "ja-escolhido", brand: {}, menu: [], tracking: {}, updated_at: "2026-12-24T12:00:00Z" };

const inseridos = () => chamadas.filter((c) => c.metodo === "POST").map((c) => (c.corpo as { slug: string }).slug);
const ocupado = () => ({ status: 409, corpo: { code: "23505", message: 'violates unique constraint "site_settings_slug_key"' } });

function loja(nome: string, inserir: Resposta = []) {
  tabelas = {
    [`GET ${AJUSTES}`]: [],
    "GET /rest/v1/organizations": [{ name: nome, niche: null }],
    [`POST ${AJUSTES}`]: inserir,
  };
}

beforeEach(() => {
  chamadas.length = 0;
});

test("quem já tem endereço fica com ele, sem escrita", async () => {
  tabelas = { [`GET ${AJUSTES}`]: [LINHA] };
  assert.equal(await garantirEnderecoDaLoja("loja-a"), "ja-escolhido");
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url.searchParams.get("tenant_id"), "eq.loja-a");
});

test("sem endereço, nasce do nome da loja", async () => {
  loja("Atacado São João");
  assert.equal(await garantirEnderecoDaLoja("loja-a"), "atacado-sao-joao");
  assert.deepEqual(inseridos(), ["atacado-sao-joao"]);
  assert.equal((chamadas.at(-1)?.corpo as { tenant_id: string }).tenant_id, "loja-a");
});

test("e-mail no nome da organização não vira endereço público", async () => {
  loja("maria.teste@exemplo.test");
  assert.equal(await garantirEnderecoDaLoja("loja-a"), "maria-teste");
});

test("nome comprido é cortado em 40 e endereço em uso ganha sufixo", async () => {
  let vez = 0;
  loja("a".repeat(60), () => (vez++ === 0 ? ocupado() : { status: 201, corpo: [] }));
  const endereco = await garantirEnderecoDaLoja("loja-a");
  assert.equal(inseridos()[0], "a".repeat(40));
  assert.match(endereco, /^a{35}-[a-z0-9]{4}$/);
});

test("outra aba criou a linha no meio: vale o endereço dela, sem sobrescrever", async () => {
  let leituras = 0;
  loja("Loja", () => ({ status: 409, corpo: { code: "23505", message: 'violates unique constraint "site_settings_pkey"' } }));
  tabelas[`GET ${AJUSTES}`] = () => ({ status: 200, corpo: leituras++ === 0 ? [] : [LINHA] });
  assert.equal(await garantirEnderecoDaLoja("loja-a"), "ja-escolhido");
  assert.equal(chamadas.filter((c) => c.metodo === "PATCH").length, 0);
});

test("só endereços ocupados: desiste com erro", async () => {
  loja("Loja", ocupado);
  await assert.rejects(garantirEnderecoDaLoja("loja-a"));
  assert.ok(inseridos().length <= 5);
});
