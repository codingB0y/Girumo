import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import { selar } from "@/lib/security/secret-box";
import { filtrar, type Linha } from "@/test/postgrest-filtrante";

/** Os parceiros de verdade contra um servidor de mentira, que é o Supabase, a Evolution e (pelo fetch) todos os outros. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const VIZINHA = "99999999-9999-4999-8999-999999999999";
const NUMERO = "22222222-2222-4222-8222-222222222222";
const CHAVE = Buffer.alloc(32, 7);

const pedidos: string[] = [];
let tabelas: Record<string, Linha[]> = {};
/** `METODO caminho` → status, ou o corpo de um 200. O que não está aqui responde 200. */
let respostas: Record<string, number | object> = {};
let m: typeof import("./parceiros");

const servidor = createServer((req, res) => {
  req.resume().on("end", () => {
    const url = new URL(req.url ?? "/", "http://falso");
    const doBanco = url.pathname.startsWith("/rest/v1/");
    const chave = `${req.method} ${url.pathname}`;
    if (!doBanco) pedidos.push(url.searchParams.get("purge") === "true" ? `${chave} de vez` : chave);
    const resposta = respostas[chave] ?? 200;
    res.setHeader("Content-Type", "application/json");
    res.statusCode = typeof resposta === "number" ? resposta : 200;
    const corpo = doBanco ? filtrar(tabelas[url.pathname.replace("/rest/v1/", "")] ?? [], url) : typeof resposta === "number" ? { accounts: [] } : resposta;
    res.end(JSON.stringify(corpo));
  });
});

before(async () => {
  await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  Object.assign(process.env, {
    SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: "chave", EVOLUTION_API_URL: base, EVOLUTION_API_KEY: "chave", ZERNIO_API_KEY: "chave",
    INTEGRATIONS_ENCRYPTION_KEY: CHAVE.toString("base64"), BLING_CLIENT_ID: "id", BLING_CLIENT_SECRET: "segredo", VERCEL_API_TOKEN: "token",
  });
  const fetchDeVerdade = globalThis.fetch;
  // `https://zernio.com/x` vira `<servidor>/zernio.com/x`.
  mock.method(globalThis, "fetch", (alvo: string | URL | Request, init?: RequestInit) =>
    fetchDeVerdade(String(alvo instanceof Request ? alvo.url : alvo).replace(/^https:\//, base), init));
  for (const nivel of ["error", "warn"] as const) mock.method(console, nivel, () => {});
  m = await import("./parceiros");
});
after(() => void servidor.close());
beforeEach(() => {
  pedidos.length = 0;
  tabelas = {};
  respostas = {};
});

const SAIU = { presos: [], faltaram: [] };

test("tenta todos os que travam mesmo que um falhe, e só depois deles os outros, que nunca travam", async () => {
  const chamados: string[] = [];
  const saida = (nome: string, falha = false) => async () => {
    chamados.push(nome);
    if (falha) throw new Error("fora");
  };
  const comPresos = await m.soltarParceiros(LOJA, { travam: { a: saida("a", true), b: saida("b"), c: saida("c", true) }, tentam: { d: saida("d") } });
  assert.deepEqual([comPresos, chamados], [{ presos: ["a", "c"], faltaram: [] }, ["a", "b", "c"]]);

  chamados.length = 0;
  const semPresos = await m.soltarParceiros(LOJA, { travam: { a: saida("a") }, tentam: { d: saida("d", true), e: saida("e") } });
  assert.deepEqual([semPresos, chamados], [{ presos: [], faltaram: ["d"] }, ["a", "d", "e"]]);
});

test("loja sem parceiro nenhum: ninguém é chamado, nem os da vizinha", async () => {
  tabelas = { instances: [{ id: NUMERO, tenant_id: VIZINHA }], ig_accounts: [{ id: "linha", tenant_id: VIZINHA, provider_account_id: "conta-1" }] };
  assert.deepEqual(await m.soltarParceiros(LOJA), SAIU);
  assert.deepEqual(pedidos, []);
});

test("Evolution: tira o aparelho e a instância de cada número; o que já não existe conta como saído", async () => {
  tabelas = { instances: [{ id: NUMERO, tenant_id: LOJA, provider_instance_id: null }, { id: "outro", tenant_id: LOJA, provider_instance_id: "nome-antigo" }] };
  respostas = { [`DELETE /instance/logout/gr_${NUMERO}`]: 400, "DELETE /instance/delete/nome-antigo": 404 };
  assert.deepEqual(await m.soltarParceiros(LOJA), SAIU);
  assert.deepEqual(pedidos, [
    `DELETE /instance/logout/gr_${NUMERO}`, `DELETE /instance/delete/gr_${NUMERO}`,
    "DELETE /instance/logout/nome-antigo", "DELETE /instance/delete/nome-antigo",
  ]);

  respostas = { "DELETE /instance/delete/nome-antigo": 500 };
  assert.deepEqual((await m.soltarParceiros(LOJA)).presos, ["o número do WhatsApp"]);
});

test("Instagram: a conta sai da Zernio de vez, e sem isso trava", async () => {
  tabelas = { ig_accounts: [{ id: "linha", tenant_id: LOJA, provider_account_id: "conta-1" }] };
  assert.deepEqual(await m.soltarParceiros(LOJA), SAIU);
  assert.deepEqual(pedidos, ["DELETE /zernio.com/api/v1/accounts/conta-1 de vez"]);

  respostas = { "DELETE /zernio.com/api/v1/accounts/conta-1": 500 };
  assert.deepEqual((await m.soltarParceiros(LOJA)).presos, ["o Instagram"]);
});

test("Meta: a conexão que ficou na Zernio trava", async () => {
  tabelas = { meta_ads_connections: [{ tenant_id: LOJA, profile_id: "perfil-1", status: "active", can_write: false, audience_account: null }] };
  respostas = { "GET /zernio.com/api/v1/accounts": 500 };
  assert.deepEqual((await m.soltarParceiros(LOJA)).presos, ["os anúncios da Meta"]);
  assert.ok(pedidos.includes("GET /zernio.com/api/v1/accounts"));

  respostas = {};
  assert.deepEqual(await m.soltarParceiros(LOJA), SAIU);
});

test("Google Ads, Yampi, Bling e Vercel: saem com o acesso que a loja guardava, e o que ficar lá é contado, sem travar", async () => {
  const selado = (texto: string, contexto: string) => selar(texto, contexto, CHAVE);
  const dominio = { tenant_id: LOJA, verification_token: "t", status: "active", last_error: null };
  tabelas = {
    googleads_connections: [{ tenant_id: LOJA, account_email: "dona@loja.test", refresh_token_enc: selado("token-do-google", `googleads:${LOJA}:refresh`) }],
    yampi_connections: [{
      id: "conexao-1", tenant_id: LOJA, alias: "loja", status: "ativa",
      user_token: selado("token-da-yampi-000", `yampi:${LOJA}:user_token`), user_secret_key: selado("segredo-da-yampi-0", `yampi:${LOJA}:user_secret_key`),
    }],
    bling_connections: [{ tenant_id: LOJA, status: "ativa", token_version: 1, refresh_token_enc: selado("token-do-bling", `bling:${LOJA}:refresh`) }],
    custom_domains: [
      { ...dominio, id: "d1", purpose: "links", hostname: "links.loja.com.br", alias_hostname: null },
      { ...dominio, id: "d2", purpose: "site", hostname: "loja.com.br", alias_hostname: "www.loja.com.br" },
      { ...dominio, id: "d3", tenant_id: VIZINHA, purpose: "site", hostname: "vizinha.com.br", alias_hostname: null },
    ],
  };
  const avisos = "GET /api.dooki.com.br/v2/loja/webhooks";
  const avisosDaYampi = { data: [{ id: 7, url: "https://app.girumo.test/api/integracoes/yampi/webhook?c=conexao-1" }, { id: 8, url: "https://outro.test/x" }] };
  respostas = { [avisos]: avisosDaYampi };
  assert.deepEqual(await m.soltarParceiros(LOJA), SAIU);
  const naVercel = pedidos.filter((p) => p.includes("api.vercel.com")).map((p) => [p.split(" ")[0], p.split("/").at(-1)]);
  assert.deepEqual(naVercel, [["DELETE", "links.loja.com.br"], ["DELETE", "www.loja.com.br"], ["DELETE", "loja.com.br"]]);
  assert.deepEqual(pedidos.filter((p) => !p.includes("api.vercel.com")).sort(), [
    "DELETE /api.dooki.com.br/v2/loja/webhooks/7", avisos, "POST /api.bling.com.br/Api/v3/oauth/revoke", "POST /oauth2.googleapis.com/revoke",
  ]);

  // O token já saiu do banco: se o Google ou o Bling não revogou, só agora dá para dizer.
  const daVercel = pedidos.find((p) => p.endsWith("/www.loja.com.br"))!;
  respostas = { [avisos]: 401, [daVercel]: 403, "POST /oauth2.googleapis.com/revoke": 503, "POST /api.bling.com.br/Api/v3/oauth/revoke": 500 };
  assert.deepEqual(await m.soltarParceiros(LOJA), { presos: [], faltaram: ["o Google Ads", "a Yampi", "o Bling", "o domínio na Vercel"] });

  // Já desconectada pela tela: a linha ficou, sem token, e não há o que revogar.
  tabelas = { bling_connections: [{ tenant_id: LOJA, status: "desconectada", token_version: 2, refresh_token_enc: null }] };
  assert.deepEqual(await m.soltarParceiros(LOJA), SAIU);
  // O token não abre (a chave trocou): o acesso ficou lá, e daqui não sai mais.
  tabelas = { bling_connections: [{ tenant_id: LOJA, status: "ativa", token_version: 1, refresh_token_enc: "lixo" }] };
  assert.deepEqual((await m.soltarParceiros(LOJA)).faltaram, ["o Bling"]);
});

test("Bling sem as variáveis do app: não há com o que revogar, e isso é dito", async (t) => {
  delete process.env.BLING_CLIENT_ID;
  t.after(() => void (process.env.BLING_CLIENT_ID = "id"));
  tabelas = { bling_connections: [{ tenant_id: LOJA, status: "ativa", token_version: 1, refresh_token_enc: selar("token-do-bling", `bling:${LOJA}:refresh`, CHAVE) }] };
  assert.deepEqual((await m.soltarParceiros(LOJA)).faltaram, ["o Bling"]);
});
