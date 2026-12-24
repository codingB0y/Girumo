import assert from "node:assert/strict";
import { test } from "node:test";

import { ZernioError } from "@/lib/ig/transport/types";

import { LinhaRuim } from "./meta-linhas";
import { clienteDeAnuncios, Interrompido } from "./meta-zernio";

type Pedido = { method: string; path: string; query: Record<string, string> };

/** A linha como a Zernio a devolve para o filtro pedido; `profileId` vem como texto ou objeto. */
const linhaDe = (_id: string, p: Pedido, extra: Record<string, unknown> = {}) => ({ _id, platform: p.query.platform, profileId: { _id: p.query.profileId }, ...extra });

function zernio(responder: (p: Pedido) => unknown) {
  const pedidos: Pedido[] = [];
  const fetchImpl = (async (url: URL | string, init: RequestInit) => {
    const u = new URL(url);
    const p = { method: init.method ?? "GET", path: u.pathname.replace("/api/", ""), query: Object.fromEntries(u.searchParams) };
    pedidos.push(p);
    const r = responder(p);
    return r instanceof Response ? r : Response.json(r ?? {});
  }) as unknown as typeof fetch;
  return { pedidos, api: clienteDeAnuncios({ apiKey: "chave-de-teste", fetchImpl }) };
}

test("conectar pede só leitura, e force só quando é reconexão", async () => {
  const z = zernio(() => ({ authUrl: "https://exemplo.test/oauth" }));
  assert.deepEqual(await z.api.urlDeConexao("perfil1", "https://app.test/volta?state=x"), { authUrl: "https://exemplo.test/oauth" });
  assert.deepEqual(z.pedidos[0], {
    method: "GET", path: "v1/connect/facebook/ads",
    query: { profileId: "perfil1", redirect_url: "https://app.test/volta?state=x", scopes: "ads_read", welcome: "true", brandName: "Girumo" },
  });
  await z.api.urlDeConexao("perfil1", "https://app.test/volta", true);
  assert.equal(z.pedidos[1].query.force, "true");
});

test("já conectada, e authUrl que não é https é recusada", async () => {
  assert.deepEqual(await zernio(() => ({ alreadyConnected: true })).api.urlDeConexao("p", "u"), { jaConectada: true });
  await assert.rejects(zernio(() => ({ authUrl: "javascript:alert(1)" })).api.urlDeConexao("p", "u"), ZernioError);
  await assert.rejects(zernio(() => ({})).api.urlDeConexao("p", "u"), ZernioError);
});

test("conexões e contas: conta fora da seleção é pulada; resposta sem a lista lança", async () => {
  const z = zernio((p) =>
    p.path === "v1/accounts"
      ? { accounts: [linhaDe("c1", p, { isActive: true }), linhaDe("c2", p, { isActive: true, needsReconnection: true })] }
      : { accounts: [{ id: "act_1", name: "Conta", currency: "BRL", timezoneName: "America/Sao_Paulo" }, { id: "act_2", selected: false }] },
  );
  assert.deepEqual(await z.api.conexoes("perfil1"), [{ id: "c1", sadia: true }, { id: "c2", sadia: false }]);
  assert.deepEqual(z.pedidos[0].query, { profileId: "perfil1", platform: "metaads", adAccountRows: "true" });
  assert.deepEqual(await z.api.contas("c1"), [{ id: "act_1", nome: "Conta", moeda: "BRL", fuso: "America/Sao_Paulo" }]);
  await assert.rejects(zernio(() => ({})).api.conexoes("p"), ZernioError);
  await assert.rejects(zernio(() => ({ data: [] })).api.contas("c"), ZernioError);
});

const PEDIDO = { conexao: "c1", conta: "act_1", nivel: "ad" as const, de: "2026-12-18", ate: "2026-12-24" };

test("insights: segue todas as páginas", async () => {
  const z = zernio((p) => (p.query.after ? { data: [{ n: 2 }], paging: { after: null } } : { data: [{ n: 1 }], paging: { after: "x" } }));
  assert.deepEqual(await z.api.insights(PEDIDO), [{ n: 1 }, { n: 2 }]);
  assert.deepEqual(z.pedidos[0].query, {
    accountId: "c1", objectId: "act_1", level: "ad", timeIncrement: "1", fromDate: "2026-12-18", toDate: "2026-12-24", limit: "500",
    fields: "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks,actions",
  });
});

test("insights: a campanha também pede as ações, sem filtro", async () => {
  const z = zernio(() => ({ data: [] }));
  await z.api.insights({ ...PEDIDO, nivel: "campaign" });
  assert.equal(z.pedidos[0].query.fields, "campaign_id,campaign_name,spend,impressions,clicks,actions");
  assert.equal("filtering" in z.pedidos[0].query, false);
});

test("insights: sem `data`, cursor repetido ou página sem fim lançam: janela pela metade nunca é gravada", async () => {
  await assert.rejects(zernio(() => ({ paging: {} })).api.insights(PEDIDO), LinhaRuim);
  await assert.rejects(zernio(() => ({ data: [], paging: { after: "mesmo" } })).api.insights(PEDIDO), ZernioError);
  let n = 0;
  const sem = zernio(() => ({ data: [], paging: { after: String(++n) } }));
  await assert.rejects(sem.api.insights(PEDIDO), ZernioError);
  assert.equal(n, 200);
});

test("desconectar apaga só metaads e facebook do perfil, com purge; 404 vale; o Instagram fica", async () => {
  const z = zernio((p) => {
    if (p.method === "DELETE") return p.path.endsWith("/f1") ? new Response("{}", { status: 404 }) : {};
    return { accounts: (p.query.platform === "metaads" ? ["m1", "m2"] : ["f1"]).map((id) => linhaDe(id, p)) };
  });
  await z.api.desconectar("perfil1");
  assert.deepEqual(z.pedidos.filter((p) => p.method === "GET").map((p) => p.query.platform), ["metaads", "facebook"]);
  assert.deepEqual(z.pedidos.filter((p) => p.method === "DELETE").map((p) => [p.path, p.query.purge]), [["v1/accounts/m1", "true"], ["v1/accounts/m2", "true"], ["v1/accounts/f1", "true"]]);
});

test("erro do provedor: nem mensagem, nem chave, nem endereço no erro", async () => {
  const z = zernio(() => new Response(JSON.stringify({ error: "mensagem-do-provedor", code: "rate_limited" }), { status: 429 }));
  await assert.rejects(z.api.conexoes("p"), (e: ZernioError) => e.status === 429 && !/mensagem-do-provedor|chave-de-teste|zernio\.com/.test(e.message));
  await assert.rejects(clienteDeAnuncios({ apiKey: "" }).conexoes("p"), ZernioError);
});

test("só leitura: conectar, ler e desconectar não fazem nenhuma outra escrita", async () => {
  const z = zernio((p) => {
    if (p.path === "v1/profiles") return { profile: { _id: "perfil1" } };
    if (p.path === "v1/connect/facebook/ads") return { authUrl: "https://exemplo.test/oauth" };
    if (p.path === "v1/accounts") return { accounts: [linhaDe("c1", p, { isActive: true })] };
    if (p.path === "v1/ads/accounts") return { accounts: [{ id: "act_1" }] };
    return { data: [] };
  });
  const perfil = await z.api.perfil("loja-1");
  await z.api.urlDeConexao(perfil, "https://app.test/volta");
  for (const c of await z.api.conexoes(perfil)) for (const a of await z.api.contas(c.id)) await z.api.insights({ ...PEDIDO, conexao: c.id, conta: a.id });
  await z.api.desconectar(perfil);
  const escritas = z.pedidos.filter((p) => p.method !== "GET").map((p) => `${p.method} ${p.path}`);
  assert.deepEqual(escritas, ["POST v1/profiles", "DELETE v1/accounts/c1", "DELETE v1/accounts/c1"]);
});

test("linha de outra plataforma ou de outro perfil: lança, e nada é apagado", async () => {
  for (const ruim of [{ platform: "instagram", profileId: "perfil1" }, { platform: "metaads", profileId: "outro" }, { platform: "metaads", profileId: { _id: "outro" } }, { platform: "metaads" }]) {
    const z = zernio((p) => ({ accounts: [linhaDe("ok", p), { _id: "x", ...ruim }] }));
    await assert.rejects(z.api.desconectar("perfil1"), ZernioError);
    await assert.rejects(z.api.conexoes("perfil1"), ZernioError);
    assert.equal(z.pedidos.some((p) => p.method !== "GET"), false);
  }
  const texto = zernio((p) => ({ accounts: [{ _id: "c1", platform: "metaads", profileId: p.query.profileId }] }));
  assert.equal((await texto.api.conexoes("perfil1")).length, 1);
});

test("parada no meio das páginas: lança Interrompido; nível da conta pede só os números", async () => {
  let n = 0;
  const z = zernio(() => ({ data: [], paging: { after: String(++n) } }));
  await assert.rejects(z.api.insights({ ...PEDIDO, parar: () => n >= 2 }), Interrompido);
  assert.equal(n, 2);
  const conta = zernio(() => ({ data: [] }));
  await conta.api.insights({ ...PEDIDO, nivel: "account" });
  assert.equal(conta.pedidos[0].query.fields, "spend,impressions,clicks");
});
