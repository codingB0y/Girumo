import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { DEPS_DOS_PUBLICOS } from "./tarefa";

/** Quem pode pôr gente na plataforma, contra um PostgREST de mentira. O que sai da lista não passa por aqui. */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });
const loja = (linha: Record<string, unknown>) => {
  tabelas = { "GET /rest/v1/tenant_settings": [linha] };
};
beforeEach(() => void (chamadas.length = 0));
const perguntar = async () => [await DEPS_DOS_PUBLICOS.liberada("loja-b", "google"), await DEPS_DOS_PUBLICOS.liberada("loja-b", "meta")];

test("lista nula ou com o recurso: a regra de sempre (a Meta pede a liberação do admin)", async () => {
  for (const plan_features of [null, ["audiences"]]) {
    loja({ plan_features, meta_ads_enabled: true });
    assert.deepEqual(await perguntar(), [true, true]);
    loja({ plan_features, meta_ads_enabled: false });
    assert.deepEqual(await perguntar(), [true, false]);
  }
});

test("lista sem o recurso: ninguém entra em nenhuma das duas", async () => {
  loja({ plan_features: [], meta_ads_enabled: true });
  assert.deepEqual(await perguntar(), [false, false]);
  for (const c of chamadas) assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-b");
});

test("plano ilegível: lança, não libera", async () => {
  tabelas = { "GET /rest/v1/tenant_settings": () => ({ status: 500, corpo: { message: "caiu" } }) };
  await assert.rejects(DEPS_DOS_PUBLICOS.liberada("loja-b", "google"));
});
