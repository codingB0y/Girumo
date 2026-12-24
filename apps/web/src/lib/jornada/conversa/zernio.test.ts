import assert from "node:assert/strict";
import { test } from "node:test";

import { ZernioError } from "@/lib/ig/transport/types";

import { clienteDoWhatsapp, e164DaChave, EVENTOS_DO_AVISO, PERMITIDOS, type ClienteDoWhatsapp } from "./zernio";

type Pedido = { metodo: string; url: string; caminho: string; query: Record<string, string>; corpo: unknown; repeticao: string | null };

function zernio(responder: (p: Pedido) => unknown) {
  const pedidos: Pedido[] = [];
  const fetchImpl = (async (alvo: URL, init: RequestInit) => {
    const u = new URL(alvo);
    const p: Pedido = {
      metodo: init.method ?? "GET", url: u.origin + u.pathname, caminho: u.pathname.replace(/^\/api\//, "").replace(/^\/v2/, "v2"),
      query: Object.fromEntries(u.searchParams), corpo: init.body ? JSON.parse(init.body as string) : undefined,
      repeticao: new Headers(init.headers).get("idempotency-key"),
    };
    pedidos.push(p);
    const r = responder(p);
    return r instanceof Response ? r : Response.json(r ?? {});
  }) as unknown as typeof fetch;
  return { pedidos, api: clienteDoWhatsapp({ apiKey: "chave-de-teste", fetchImpl }) };
}

const PERFIL = "perfil01";
const linha = (_id: string, extra: object = {}) => ({ _id, platform: "whatsapp", profileId: { _id: PERFIL }, isActive: true, username: "Loja", metadata: { displayPhoneNumber: "+55 11 90000-0009" }, ...extra });

test("o perfil do número nasce guardando só identificadores", async () => {
  const z = zernio(() => ({ profile: { _id: PERFIL, contentRetention: "none" } }));
  assert.equal(await z.api.perfil("loja-1", "1100000009"), PERFIL);
  assert.deepEqual(z.pedidos.map((p) => [p.metodo, p.caminho, p.corpo]), [["POST", "v1/profiles", { name: "whatsapp-loja-1-1100000009", contentRetention: "none" }]]);
});

test("perfil que já existe é conferido e acertado; se a Zernio não aceita o modo, não segue", async () => {
  let modo = "standard";
  const existe = (aceita: boolean) => (p: Pedido) => {
    if (p.metodo === "POST") return Response.json({ error: "existe", details: { existingProfileId: PERFIL } }, { status: 409 });
    if (p.metodo === "PUT" && aceita) modo = "none";
    return { profile: { _id: PERFIL, contentRetention: modo } };
  };
  await assert.rejects(zernio(existe(false)).api.perfil("loja-1", "1100000009"), (e) => e instanceof ZernioError && e.code === "retention_refused");
  const z = zernio(existe(true));
  assert.equal(await z.api.perfil("loja-1", "1100000009"), PERFIL);
  assert.deepEqual(z.pedidos.map((p) => p.metodo), ["POST", "GET", "PUT", "GET"]);
  await assert.rejects(
    zernio((p) => (p.metodo === "POST" ? { profile: { _id: PERFIL } } : p.metodo === "PUT" ? Response.json({ code: "insufficient_permissions" }, { status: 403 }) : { profile: { _id: PERFIL } })).api.perfil("l", "1100000009"),
    (e) => e instanceof ZernioError && e.status === 403,
  );
});

test("conectar: número esperado, continua no aplicativo, página em português; endereço que não é https é recusado", async () => {
  const z = zernio(() => ({ authUrl: "https://exemplo.test/pagina" }));
  assert.deepEqual(await z.api.urlDeConexao(PERFIL, "https://app.test/volta?state=x", "1190000009", "Loja Exemplo"), { authUrl: "https://exemplo.test/pagina" });
  assert.deepEqual([z.pedidos[0].caminho, z.pedidos[0].query], ["v1/connect/whatsapp", {
    profileId: PERFIL, redirect_url: "https://app.test/volta?state=x", onboarding: "business_app", signup: "hosted", language: "pt-BR",
    brandName: "Girumo · Loja Exemplo", expectedPhoneNumber: "+5511990000009",
  }]);
  await assert.rejects(zernio(() => ({ authUrl: "javascript:alert(1)" })).api.urlDeConexao(PERFIL, "u", "1100000009", ""), ZernioError);
  assert.deepEqual(await zernio(() => ({ account: {} })).api.urlDeConexao(PERFIL, "u", "1100000009", ""), { jaLigada: true });
});

test("a chave vira número: celular ganha o nono dígito, fixo não", () => {
  assert.equal(e164DaChave("1190000009"), "+5511990000009");
  assert.equal(e164DaChave("1130000009"), "+551130000009");
});

test("contas: só as deste perfil; uma linha de fora derruba tudo antes de apagar", async () => {
  const z = zernio(() => ({ accounts: [linha("c1"), linha("c2", { needsReconnection: true, metadata: {}, username: "+55 11 3000-0009" }), linha("c3", { isActive: false, metadata: null })] }));
  assert.deepEqual(await z.api.contas(PERFIL), [
    { id: "c1", sadia: true, chave: "1100000009" }, { id: "c2", sadia: false, chave: "1130000009" }, { id: "c3", sadia: false, chave: null },
  ]);
  for (const fora of [{ platform: "instagram" }, { profileId: "outro" }, { _id: "../x" }]) {
    const r = zernio(() => ({ accounts: [linha("c1"), linha("c9", fora)] }));
    await assert.rejects(r.api.desligar(PERFIL), ZernioError);
    assert.deepEqual(r.pedidos.map((p) => p.metodo), ["GET"]);
  }
});

test("desligar apaga de vez, e conta que já não existe não é erro", async () => {
  const z = zernio((p) => (p.metodo === "DELETE" ? Response.json({}, { status: 404 }) : { accounts: [linha("c1")] }));
  await z.api.desligar(PERFIL);
  assert.deepEqual([z.pedidos[1].metodo, z.pedidos[1].caminho, z.pedidos[1].query], ["DELETE", "v1/accounts/c1", { purge: "true" }]);
  await assert.rejects(zernio((p) => (p.metodo === "DELETE" ? new Response("", { status: 500 }) : { accounts: [linha("c1")] })).api.desligar(PERFIL), ZernioError);
});

test("saúde: o que a Meta não respondeu fica sem resposta", async () => {
  const de = (r: object) => zernio(() => r).api.saude("c1");
  assert.deepEqual(await de({}), { conexao: null, semAviso: false, outroProvedor: false, historicoVeio: false });
  assert.deepEqual(await de({ platformConnection: { status: "unknown", inboundWebhookSubscribed: null } }), { conexao: null, semAviso: false, outroProvedor: false, historicoVeio: false });
  assert.deepEqual(
    await de({ platformConnection: { status: "disconnected", inboundWebhookSubscribed: false, movedToAnotherProvider: true }, coexistenceHistorySync: { status: "imported" } }),
    { conexao: "desligada", semAviso: true, outroProvedor: true, historicoVeio: true },
  );
});

test("apagar o histórico: só daquela conta, na API nova, com chave de repetição", async () => {
  const z = zernio(() => ({ purged: true }));
  await z.api.apagarHistorico("c1", "chave-1");
  assert.deepEqual([z.pedidos[0].url, z.pedidos[0].corpo, z.pedidos[0].repeticao], ["https://api.zernio.com/v2/conversations/purge", { confirm: true, accountId: "c1" }, "chave-1"]);
  await assert.rejects(z.api.apagarHistorico("", "chave-1"), ZernioError);
  assert.equal(z.pedidos.length, 1);
});

test("endereço de aviso nunca sai sem perfil: lista vazia lá é a conta inteira", async () => {
  const z = zernio(() => ({}));
  await assert.rejects(z.api.criarEnderecoDeAviso({ nome: "n", url: "u", segredo: "s", perfis: [] }), ZernioError);
  await assert.rejects(z.api.acertarEnderecoDeAviso("w1", { nome: "n", url: "u", segredo: "s", perfis: [] }), ZernioError);
  assert.equal(z.pedidos.length, 0);
  await z.api.acertarEnderecoDeAviso("w1", { nome: "n", url: "u", segredo: "s", perfis: ["p1"] });
  assert.deepEqual(z.pedidos[0].corpo, { webhookId: "w1", name: "n", url: "u", secret: "s", events: [...EVENTOS_DO_AVISO], isActive: true, profileIds: ["p1"] });
});

test("erro nunca leva a mensagem do provedor nem o endereço", async () => {
  const z = zernio(() => Response.json({ error: "o número +5511900000009 já existe", code: "com espaço" }, { status: 400 }));
  await assert.rejects(z.api.urlDeConexao(PERFIL, "u", "1100000009", ""), (e) => e instanceof ZernioError && e.message === "Zernio: http_400" && e.code === "http_400");
  const semRede = clienteDoWhatsapp({ apiKey: "x", fetchImpl: (async () => { throw new Error("https://zernio.com/api?expectedPhoneNumber=+5511900000009"); }) as typeof fetch });
  await assert.rejects(semRede.urlDeConexao(PERFIL, "u", "1100000009", ""), (e) => e instanceof ZernioError && !/5511/.test(e.message));
});

/** Uma chamada de cada função do cliente. Função nova sem linha aqui não passa no `tsc`. */
const TODAS: { [F in keyof ClienteDoWhatsapp]: (api: ClienteDoWhatsapp) => Promise<unknown> } = {
  perfil: (a) => a.perfil("loja-1", "1100000009"),
  urlDeConexao: (a) => a.urlDeConexao(PERFIL, "https://app.test", "1100000009", "Loja Exemplo com um nome comprido demais para caber na página da Meta"),
  contas: (a) => a.contas(PERFIL),
  perfilExiste: (a) => a.perfilExiste(PERFIL),
  apagarConta: (a) => a.apagarConta("c1"),
  saude: (a) => a.saude("c1"),
  apagarHistorico: (a) => a.apagarHistorico("c1", "x"),
  desligar: (a) => a.desligar(PERFIL),
  enderecosDeAviso: (a) => a.enderecosDeAviso(),
  criarEnderecoDeAviso: (a) => a.criarEnderecoDeAviso({ nome: "n", url: "u", segredo: "s", perfis: ["p"] }),
  acertarEnderecoDeAviso: (a) => a.acertarEnderecoDeAviso("w1", { nome: "n", url: "u", segredo: "s", perfis: ["p"] }),
};

test("não existe caminho de mandar mensagem: cada função só fala com a lista fechada", async () => {
  const z = zernio((p) => {
    if (p.metodo === "POST" && p.caminho === "v1/profiles") return Response.json({ details: { existingProfileId: PERFIL } }, { status: 409 });
    if (p.metodo === "PUT") return { profile: { _id: PERFIL, contentRetention: "none" } };
    return { profile: { _id: PERFIL }, accounts: [linha("c1")], webhooks: [], authUrl: "https://exemplo.test" };
  });
  assert.deepEqual(Object.keys(z.api).sort(), Object.keys(TODAS).sort());
  for (const [nome, chamar] of Object.entries(TODAS)) await chamar(z.api).catch((e) => assert.ok(e instanceof ZernioError && e.code === "retention_refused", nome));
  const usados = new Set<string>();
  for (const p of z.pedidos) {
    const i = PERMITIDOS.findIndex(([m, c]) => m === p.metodo && c.test(p.caminho));
    assert.ok(i >= 0, `${p.metodo} ${p.caminho}`);
    usados.add(String(i));
  }
  assert.equal(usados.size, PERMITIDOS.length, "caminho liberado que ninguém usa");
  for (const caminho of ["v1/inbox/conversations/c/messages", "v1/whatsapp/bulk", "v1/broadcasts", "v2/messages", "v2/conversations/c/messages", "v1/posts", "v1/whatsapp/templates", "v1/inbox/conversations"]) {
    for (const m of ["GET", "POST", "PUT", "DELETE"]) assert.ok(!PERMITIDOS.some(([pm, c]) => pm === m && c.test(caminho)), `${m} ${caminho}`);
  }
});

test("id com caminho dentro não vira outro endereço: nem sai pedido", async () => {
  const z = zernio(() => ({}));
  for (const torto of ["c1/../../inbox/conversations/x/messages", "c1?x=1", "", "c 1"]) {
    await assert.rejects(z.api.saude(torto), (e) => e instanceof ZernioError && e.code === "path_not_allowed", torto);
    await assert.rejects(z.api.apagarConta(torto), ZernioError);
  }
  assert.equal(z.pedidos.length, 0);
});

test("perfil apagado no painel da Zernio: sem conta; qualquer outra recusa continua sendo erro", async () => {
  const z = (perfil: number) => zernio((p) => Response.json({}, { status: p.caminho === "v1/accounts" ? 400 : perfil })).api;
  assert.deepEqual(await z(404).contas(PERFIL), []);
  await z(404).desligar(PERFIL);
  await assert.rejects(z(200).contas(PERFIL), ZernioError);
  await assert.rejects(z(500).contas(PERFIL), ZernioError);
});

test("conta que a Zernio diz que não apagou não conta como desligada", async () => {
  await assert.rejects(zernio((p) => (p.metodo === "DELETE" ? { purged: false } : { accounts: [linha("c1")] })).api.desligar(PERFIL), (e) => e instanceof ZernioError && e.code === "account_not_purged");
});
