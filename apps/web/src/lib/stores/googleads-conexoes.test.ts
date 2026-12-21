import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import {
  contextoDoRefreshGoogle,
  escolherConta,
  linhaParaSalvar,
  marcarReautorizar,
  outraLojaUsaOLogin,
} from "./googleads-conexoes";

/** O cliente real do Supabase contra um PostgREST de mentira (molde de `chat-flows.test.ts`). */
const chamadas: { metodo: string; url: URL; corpo: string }[] = [];
let linhas: unknown[] = [];

const postgrest = createServer((req, res) => {
  let corpo = "";
  req.on("data", (d) => (corpo += d));
  req.on("end", () => {
    chamadas.push({ metodo: req.method ?? "", url: new URL(req.url ?? "/", "http://postgrest.falso"), corpo });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(linhas));
  });
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => {
  postgrest.close();
});

const C = { refreshTokenEnc: "v1.selado", email: "pessoa@exemplo.com.br", conectadaPor: "usuario-1" };
const AGORA = new Date("2026-12-20T12:00:00Z");

test("primeira conexão: sem conta escolhida", () => {
  const l = linhaParaSalvar("loja-a", null, C, AGORA);
  assert.deepEqual(l, {
    tenant_id: "loja-a",
    status: "ativa",
    refresh_token_enc: "v1.selado",
    account_email: "pessoa@exemplo.com.br",
    customer_id: null,
    login_customer_id: null,
    customer_name: null,
    last_error: null,
    connected_by: "usuario-1",
    updated_at: AGORA.toISOString(),
  });
});

test("reconectar com o mesmo e-mail mantém a conta escolhida (colunas fora do payload)", () => {
  const l = linhaParaSalvar("loja-a", { email: "Pessoa@Exemplo.com.br" }, C, AGORA);
  for (const k of ["customer_id", "login_customer_id", "customer_name"]) assert.ok(!(k in l), k);
  assert.equal(l.status, "ativa");
  assert.equal(l.last_error, null);
});

test("reconectar com outro e-mail zera a conta escolhida", () => {
  const l = linhaParaSalvar("loja-a", { email: "outra@exemplo.com.br" }, C, AGORA);
  assert.equal(l.customer_id, null);
  assert.equal(l.login_customer_id, null);
  assert.equal(l.customer_name, null);
});

test("e-mail desconhecido (id_token sem e-mail) também zera: não dá para provar que é o mesmo login", () => {
  const l = linhaParaSalvar("loja-a", { email: "pessoa@exemplo.com.br" }, { ...C, email: null }, AGORA);
  assert.equal(l.customer_id, null);
});

test("contexto do selo é por loja", () => {
  assert.equal(contextoDoRefreshGoogle("loja-a"), "googleads:loja-a:refresh");
});

test("e-mail é gravado em minúsculas", () => {
  assert.equal(linhaParaSalvar("loja-a", null, { ...C, email: "Pessoa@Exemplo.COM.br" }, AGORA).account_email, "pessoa@exemplo.com.br");
});

test("escolherConta: update só da loja, com ids conferidos", async () => {
  chamadas.length = 0;
  linhas = [{ tenant_id: "loja-a" }];
  const conta = { customerId: "1234567890", loginCustomerId: null, customerName: "Loja Exemplo" };
  assert.equal(await escolherConta("loja-a", conta, "v1.lido"), true);
  const [c] = chamadas;
  assert.equal(c.metodo, "PATCH");
  assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-a");
  assert.equal(c.url.searchParams.get("refresh_token_enc"), "eq.v1.lido");
  const corpo = JSON.parse(c.corpo) as Record<string, unknown>;
  assert.deepEqual([corpo.customer_id, corpo.login_customer_id, corpo.customer_name], ["1234567890", null, "Loja Exemplo"]);
  assert.ok(!("refresh_token_enc" in corpo));

  linhas = [];
  assert.equal(await escolherConta("loja-a", conta, "v1.velho"), false);

  chamadas.length = 0;
  await assert.rejects(escolherConta("loja-a", { ...conta, customerId: "123" }, "v1.lido"));
  await assert.rejects(escolherConta("loja-a", { ...conta, loginCustomerId: "x" }, "v1.lido"));
  assert.equal(chamadas.length, 0);
});

test("outraLojaUsaOLogin: procura SÓ nas outras lojas, pelo e-mail em minúsculas ou nulo", async () => {
  chamadas.length = 0;
  linhas = [{ tenant_id: "loja-b" }];
  assert.equal(await outraLojaUsaOLogin("loja-a", "Pessoa@Exemplo.com.br"), true);
  assert.equal(chamadas[0].url.searchParams.get("tenant_id"), "neq.loja-a");
  assert.equal(chamadas[0].url.searchParams.get("account_email"), "eq.pessoa@exemplo.com.br");
  assert.equal(chamadas[0].url.searchParams.get("select"), "tenant_id");

  linhas = [];
  assert.equal(await outraLojaUsaOLogin("loja-a", null), false);
  assert.equal(chamadas[1].url.searchParams.get("account_email"), "is.null");
});

test("marcarReautorizar: só a conexão que falhou, não uma refeita no meio", async () => {
  chamadas.length = 0;
  await marcarReautorizar("loja-a", "api_401", "v1.lido");
  assert.equal(chamadas[0].url.searchParams.get("tenant_id"), "eq.loja-a");
  assert.equal(chamadas[0].url.searchParams.get("refresh_token_enc"), "eq.v1.lido");
});
