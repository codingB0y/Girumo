import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirBanco } from "@/test/banco-em-memoria";

import { ITENS_DA_MONTAGEM, mensagemDaMontagem } from "./itens";

/** Cada linha da lista sai do banco, só da loja, e leitura que falhou não vira "falta". */

const LOJA = "11111111-1111-4111-8111-111111111111";
const OUTRA = "11111111-1111-4111-8111-222222222222";
const banco = servirBanco();
const estados = async (loja = LOJA) => Object.fromEntries((await (await import("./lista")).listaDaMontagem(loja)).map((i) => [i.id, i.estado]));
const tudo = (estado: string, fora: Record<string, string> = {}) => ({ ...Object.fromEntries(ITENS_DA_MONTAGEM.map((i) => [i.id, estado])), ...fora });

beforeEach(() => {
  banco.falhar = null;
  banco.tabelas = Object.fromEntries(
    ["instances", "groups", "campaign_groups", "site_pages", "landing_pages", "broadcasts", "ig_accounts", "ig_flows", "bling_connections", "bling_orders", "googleads_connections", "memberships"].map((t) => [t, []]),
  );
});

test("loja vazia: tudo falta. A loja pronta não conta para a outra", async () => {
  assert.deepEqual(await estados(), tudo("falta"));
  const da = (linha: Record<string, unknown>) => ({ tenant_id: LOJA, ...linha });
  Object.assign(banco.tabelas, {
    instances: [da({ purpose: "grupos", status: "connected" })],
    groups: [da({ whatsapp_group_id: "g1", community_role: null })],
    site_pages: [da({ status: "no_ar" })],
    broadcasts: [da({ sent: 1 })],
    ig_accounts: [da({ status: "active" })],
    ig_flows: [da({ status: "live" })],
    bling_connections: [da({ status: "ativa" })],
    bling_orders: [da({ kind: "pedido" })],
    googleads_connections: [da({ status: "ativa", customer_id: "1234567890" })],
    memberships: [da({ user_id: "u1", accepted_at: "2026-12-01" }), da({ user_id: "u2", accepted_at: "2026-12-01" })],
  });
  assert.deepEqual(await estados(), tudo("pronto", { link: "falta" }));
  assert.deepEqual(await estados(OUTRA), tudo("falta"));
});

test("pela metade ainda falta: conta sem fluxo, conexão sem pedido, Google sem conta escolhida, convite não aceito", async () => {
  const da = (linha: Record<string, unknown>) => ({ tenant_id: LOJA, ...linha });
  Object.assign(banco.tabelas, {
    instances: [da({ purpose: "grupos", status: "disconnected" }), da({ purpose: "privado", status: "connected" })],
    groups: [da({ whatsapp_group_id: "g1", community_role: "announce" })],
    site_pages: [da({ status: "rascunho" })],
    broadcasts: [da({ sent: 0 })],
    ig_accounts: [da({ status: "active" })],
    bling_connections: [da({ status: "ativa" })],
    googleads_connections: [da({ status: "ativa", customer_id: null })],
    memberships: [da({ user_id: "u1", accepted_at: "2026-12-01" }), da({ user_id: null, accepted_at: null })],
  });
  assert.deepEqual(await estados(), tudo("falta"));
});

test("leitura que falhou diz que não deu para conferir, e as outras seguem", async (t) => {
  t.mock.method(console, "error", () => {});
  banco.falhar = (_m, tabela) => tabela === "bling_connections";
  assert.deepEqual(await estados(), tudo("falta", { bling: "sem_leitura" }));
});

test("a mensagem do WhatsApp leva o link, o prazo e a promessa da cobrança", () => {
  const m = mensagemDaMontagem("https://app.exemplo/painel/montagem", "25/01");
  for (const trecho of ["https://app.exemplo/painel/montagem", "até 25/01", "só vem depois do seu ok", "sem cobrança"]) assert.ok(m.includes(trecho), trecho);
});
