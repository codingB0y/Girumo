// apps/web/src/lib/stores/site-ajustes.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { ajustesDoSite, ajustesPorEndereco, salvarAjustesDoSite } from "./site-ajustes";

/** Dados da loja contra um PostgREST de mentira. Dados inventados (repo público). */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const LINHA = {
  tenant_id: "loja-a",
  slug: "loja-exemplo",
  brand: { nome: "Loja Exemplo" },
  menu: [{ nome: "Início", url: "/" }],
  tracking: { pixel: "123456789" },
  created_at: "2026-12-24T12:00:00.000Z",
  updated_at: "2026-12-24T12:00:00.000Z",
};
const erro = (code: string, message: string) => () => ({ status: code === "23505" ? 409 : 400, corpo: { code, message } });

beforeEach(() => {
  chamadas.length = 0;
  tabelas = {};
});

test("lê os dados da loja pedida; sem linha, null", async () => {
  tabelas = { "GET /rest/v1/site_settings": [LINHA] };
  assert.deepEqual(await ajustesDoSite("loja-a"), {
    tenantId: "loja-a",
    endereco: "loja-exemplo",
    marca: { nome: "Loja Exemplo" },
    menu: [{ nome: "Início", url: "/" }],
    rastreio: { pixel: "123456789", ga4: null },
    atualizadoEm: LINHA.updated_at,
  });
  assert.equal(chamadas[0].url.searchParams.get("tenant_id"), "eq.loja-a");
  tabelas = { "GET /rest/v1/site_settings": [] };
  assert.equal(await ajustesDoSite("loja-a"), null);
});

test("pelo endereço: acha a loja; endereço fora do formato nem consulta", async () => {
  tabelas = { "GET /rest/v1/site_settings": [LINHA] };
  assert.equal((await ajustesPorEndereco("loja-exemplo"))?.tenantId, "loja-a");
  assert.equal(chamadas[0].url.searchParams.get("slug"), "eq.loja-exemplo");
  chamadas.length = 0;
  for (const torto of ["_dominio", "Loja", "a", "", "loja-", "a".repeat(41)]) assert.equal(await ajustesPorEndereco(torto), null);
  assert.equal(chamadas.length, 0);
});

test("salvar muda só o que veio, com a loja no filtro", async () => {
  tabelas = { "PATCH /rest/v1/site_settings": [{ tenant_id: "loja-a" }] };
  assert.deepEqual(await salvarAjustesDoSite("loja-a", { menu: [] }), { ok: true });
  const [c] = chamadas;
  assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-a");
  assert.deepEqual(Object.keys(c.corpo as object).sort(), ["menu", "updated_at"]);
  assert.equal(chamadas.length, 1);
});

test("primeira vez: cria com o endereço; sem endereço, não cria", async () => {
  tabelas = { "PATCH /rest/v1/site_settings": [], "POST /rest/v1/site_settings": () => ({ status: 201 }) };
  assert.deepEqual(await salvarAjustesDoSite("loja-a", { marca: { nome: "x" } }), { ok: false, motivo: "sem_endereco" });
  assert.deepEqual(await salvarAjustesDoSite("loja-a", { endereco: "loja-exemplo", marca: { nome: "x" } }), { ok: true });
  const criou = chamadas.filter((c) => c.metodo === "POST");
  assert.equal(criou.length, 1);
  const corpo = criou[0].corpo as Record<string, unknown>;
  assert.equal(corpo.tenant_id, "loja-a");
  assert.equal(corpo.slug, "loja-exemplo");
});

test("criada por outra aba no meio do caminho: volta e atualiza", async () => {
  let vez = 0;
  tabelas = {
    "PATCH /rest/v1/site_settings": () => ({ status: 200, corpo: vez++ === 0 ? [] : [{ tenant_id: "loja-a" }] }),
    "POST /rest/v1/site_settings": erro("23505", 'duplicate key value violates unique constraint "site_settings_pkey"'),
  };
  assert.deepEqual(await salvarAjustesDoSite("loja-a", { endereco: "loja-exemplo" }), { ok: true });
});

test("endereço de outra loja ou fora do formato vira motivo; outro erro sobe", async () => {
  tabelas = { "PATCH /rest/v1/site_settings": erro("23505", 'duplicate key value violates unique constraint "site_settings_slug_key"') };
  assert.deepEqual(await salvarAjustesDoSite("loja-a", { endereco: "loja-exemplo" }), { ok: false, motivo: "endereco_em_uso" });
  chamadas.length = 0;
  assert.deepEqual(await salvarAjustesDoSite("loja-a", { endereco: "Loja Exemplo" }), { ok: false, motivo: "endereco_invalido" });
  assert.equal(chamadas.length, 0);
  tabelas = { "PATCH /rest/v1/site_settings": erro("23514", 'violates check constraint "site_settings_menu_limite"') };
  await assert.rejects(salvarAjustesDoSite("loja-a", { menu: [] }), /menu_limite/);
});

test("com `seAtualizadoEm`: só grava sobre a versão que foi lida", async () => {
  tabelas = { "PATCH /rest/v1/site_settings": [] };
  assert.deepEqual(await salvarAjustesDoSite("loja-a", { marca: {}, seAtualizadoEm: LINHA.updated_at }), { ok: false, motivo: "mudou" });
  const [c] = chamadas;
  assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-a");
  assert.equal(c.url.searchParams.get("updated_at"), `eq.${LINHA.updated_at}`);
  assert.equal(chamadas.length, 1);
});

test("`seAtualizadoEm: null` (loja sem linha): só cria; se outra pessoa criou antes, 'mudou'", async () => {
  tabelas = { "POST /rest/v1/site_settings": erro("23505", 'duplicate key value violates unique constraint "site_settings_pkey"') };
  assert.deepEqual(await salvarAjustesDoSite("loja-a", { endereco: "loja-exemplo", seAtualizadoEm: null }), { ok: false, motivo: "mudou" });
  assert.deepEqual(chamadas.map((c) => c.metodo), ["POST"]);
});
