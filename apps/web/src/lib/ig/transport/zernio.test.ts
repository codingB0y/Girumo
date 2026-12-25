import assert from "node:assert/strict";
import { test } from "node:test";
import { ZernioError } from "./types";
import { createZernioTransport } from "./zernio";

type Pedido = { url: URL; metodo: string; headers: Record<string, string>; corpo: unknown };

function fetchFalso(respostas: Array<{ status: number; body: unknown }>) {
  const pedidos: Pedido[] = [];
  const fetchImpl = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    pedidos.push({ url: new URL(String(entrada)), metodo: init?.method ?? "GET", headers, corpo: init?.body ? JSON.parse(String(init.body)) : null });
    const r = respostas.shift() ?? { status: 200, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { fetchImpl, pedidos };
}

test("todo pedido leva a chave no Authorization e o Idempotency-Key quando há", async () => {
  const { fetchImpl, pedidos } = fetchFalso([{ status: 200, body: { success: true } }]);
  const z = createZernioTransport({ apiKey: "chave-x", fetchImpl });
  await z.privateReply({ accountId: "c1", platformPostId: "p1", commentId: "k1", message: "oi", idempotencyKey: "run:no" });
  assert.equal(pedidos[0].url.toString(), "https://zernio.com/api/v1/inbox/comments/p1/k1/private-reply");
  assert.equal(pedidos[0].metodo, "POST");
  assert.equal(pedidos[0].headers.authorization, "Bearer chave-x");
  assert.equal(pedidos[0].headers["idempotency-key"], "run:no");
  assert.deepEqual(pedidos[0].corpo, { accountId: "c1", message: "oi" });
});

test("resposta pública e direct na conversa batem no caminho certo com o corpo certo", async () => {
  const { fetchImpl, pedidos } = fetchFalso([{ status: 200, body: {} }, { status: 200, body: {} }]);
  const z = createZernioTransport({ apiKey: "k", fetchImpl });
  await z.publicReply({ accountId: "c1", platformPostId: "p/1", commentId: "k1", message: "Te chamei", idempotencyKey: "a" });
  await z.sendMessage({ accountId: "c1", conversationId: "v1", message: "Link", idempotencyKey: "b" });
  assert.equal(pedidos[0].url.pathname, "/api/v1/inbox/comments/p%2F1");
  assert.deepEqual(pedidos[0].corpo, { accountId: "c1", message: "Te chamei", commentId: "k1" });
  assert.equal(pedidos[1].url.pathname, "/api/v1/inbox/conversations/v1/messages");
  assert.deepEqual(pedidos[1].corpo, { accountId: "c1", message: "Link" });
});

test("direct com botão leva `buttons` no corpo; sem botão, o campo nem vai", async () => {
  const { fetchImpl, pedidos } = fetchFalso([{ status: 200, body: {} }, { status: 200, body: {} }]);
  const z = createZernioTransport({ apiKey: "k", fetchImpl });
  await z.sendMessage({ accountId: "c1", conversationId: "v1", message: "Entra aí", buttons: [{ type: "url", title: "Entrar no grupo VIP", url: "https://x/r/vip?ig=r" }], idempotencyKey: "a" });
  await z.sendMessage({ accountId: "c1", conversationId: "v1", message: "Oi", buttons: [], idempotencyKey: "b" });
  assert.deepEqual(pedidos[0].corpo, { accountId: "c1", message: "Entra aí", buttons: [{ type: "url", title: "Entrar no grupo VIP", url: "https://x/r/vip?ig=r" }] });
  assert.deepEqual(pedidos[1].corpo, { accountId: "c1", message: "Oi" });
});

test("direct com respostas rápidas leva `quickReplies`; o envio devolve o id da mensagem (ou null)", async () => {
  const { fetchImpl, pedidos } = fetchFalso([{ status: 200, body: { success: true, data: { messageId: "mid-1" } } }, { status: 200, body: {} }]);
  const z = createZernioTransport({ apiKey: "k", fetchImpl });
  const a = await z.sendMessage({ accountId: "c1", conversationId: "v1", message: "Qual?", quickReplies: [{ title: "Sim, quero", payload: "r:n:0" }], idempotencyKey: "a" });
  const b = await z.sendMessage({ accountId: "c1", conversationId: "v1", message: "Oi", quickReplies: [], idempotencyKey: "b" });
  assert.deepEqual(pedidos[0].corpo, { accountId: "c1", message: "Qual?", quickReplies: [{ title: "Sim, quero", payload: "r:n:0" }] });
  assert.deepEqual(pedidos[1].corpo, { accountId: "c1", message: "Oi" });
  assert.deepEqual(a, { messageId: "mid-1" });
  assert.deepEqual(b, { messageId: null });
});

test("ensureProfile devolve o _id criado ou, no 409, o perfil que já existe", async () => {
  const { fetchImpl } = fetchFalso([
    { status: 201, body: { profile: { _id: "novo" } } },
    { status: 409, body: { error: "dup", type: "invalid_request_error", code: "duplicate", details: { existingProfileId: "velho" } } },
  ]);
  const z = createZernioTransport({ apiKey: "k", fetchImpl });
  assert.equal(await z.ensureProfile("tenant-1"), "novo");
  assert.equal(await z.ensureProfile("tenant-1"), "velho");
});

test("connectUrl pede só comentário e mensagem; listAccounts filtra o perfil e a plataforma", async () => {
  const { fetchImpl, pedidos } = fetchFalso([
    { status: 200, body: { authUrl: "https://zernio.com/x" } },
    { status: 200, body: { accounts: [{ _id: "c1", username: "loja", isActive: true, needsReconnection: false, platform: "instagram" }] } },
  ]);
  const z = createZernioTransport({ apiKey: "k", fetchImpl });
  assert.equal(await z.connectUrl("perfil", "https://app/x?state=s"), "https://zernio.com/x");
  assert.equal(pedidos[0].url.pathname, "/api/v1/connect/instagram");
  assert.deepEqual(Object.fromEntries(pedidos[0].url.searchParams), { profileId: "perfil", redirect_url: "https://app/x?state=s", scopes: "comments,messaging" });
  assert.deepEqual(await z.listAccounts("perfil"), [{ id: "c1", username: "loja", isActive: true, needsReconnection: false }]);
  assert.deepEqual(Object.fromEntries(pedidos[1].url.searchParams), { profileId: "perfil", platform: "instagram" });
});

test("erro vira ZernioError com o envelope, e privateReplyConsumed é lido de details", async () => {
  const { fetchImpl } = fetchFalso([{ status: 400, body: { error: "spent", type: "invalid_request_error", code: "private_reply_consumed", details: { privateReplyConsumed: true } } }]);
  const z = createZernioTransport({ apiKey: "k", fetchImpl });
  await assert.rejects(
    () => z.privateReply({ accountId: "c", platformPostId: "p", commentId: "k", message: "m", idempotencyKey: "i" }),
    (e: unknown) => e instanceof ZernioError && e.status === 400 && e.code === "private_reply_consumed" && e.privateReplyConsumed && !e.transient,
  );
});

test("sem chave não sai pedido nenhum; rede fora vira erro passageiro; 404 ao apagar conta é sucesso", async () => {
  const { fetchImpl, pedidos } = fetchFalso([]);
  await assert.rejects(() => createZernioTransport({ apiKey: "", fetchImpl }).listAccounts("p"), (e: unknown) => e instanceof ZernioError && e.code === "zernio_api_key_missing");
  assert.equal(pedidos.length, 0);
  const caiu = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
  await assert.rejects(() => createZernioTransport({ apiKey: "k", fetchImpl: caiu }).listAccounts("p"), (e: unknown) => e instanceof ZernioError && e.status === 0 && e.transient);
  const { fetchImpl: f404 } = fetchFalso([{ status: 404, body: { error: "no", type: "not_found", code: "account_not_found" } }]);
  await createZernioTransport({ apiKey: "k", fetchImpl: f404 }).deleteAccount("sumiu");
});

test("apagar a conta: desconectar deixa a Zernio guardar por 30 dias; de vez vai com purge, e conta que ficou viva é erro", async () => {
  const { fetchImpl, pedidos } = fetchFalso([{ status: 200, body: {} }, { status: 200, body: { purged: true } }, { status: 200, body: { purged: false } }]);
  const z = createZernioTransport({ apiKey: "k", fetchImpl });
  await z.deleteAccount("c1");
  await z.deleteAccount("c1", true);
  assert.deepEqual(pedidos.map((p) => `${p.metodo} ${p.url.pathname}${p.url.search}`), ["DELETE /api/v1/accounts/c1", "DELETE /api/v1/accounts/c1?purge=true"]);
  await assert.rejects(() => z.deleteAccount("c1", true), (e: unknown) => e instanceof ZernioError && e.code === "account_not_purged");
});

test("connectUrl recusa authUrl que não é https", async () => {
  const { fetchImpl } = fetchFalso([{ status: 200, body: { authUrl: "javascript:alert(1)" } }]);
  await assert.rejects(() => createZernioTransport({ apiKey: "k", fetchImpl }).connectUrl("p", "https://app/x"), (e: unknown) => e instanceof ZernioError && e.code === "auth_url_missing");
});

test("foto ou vídeo vai na conversa com attachmentUrl e attachmentType, sem texto nem botões", async () => {
  const pedidos: Array<{ url: string; corpo: unknown }> = [];
  const z = createZernioTransport({ apiKey: "k", fetchImpl: (async (url: URL, init: RequestInit) => {
    pedidos.push({ url: String(url), corpo: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ data: { messageId: "m1" } }), { status: 200 });
  }) as unknown as typeof fetch });
  assert.deepEqual(await z.sendMedia({ accountId: "c1", conversationId: "v1", attachmentUrl: "https://a/b.mp4", attachmentType: "video", idempotencyKey: "r:n" }), { messageId: "m1" });
  assert.ok(pedidos[0].url.endsWith("/v1/inbox/conversations/v1/messages"));
  assert.deepEqual(pedidos[0].corpo, { accountId: "c1", attachmentUrl: "https://a/b.mp4", attachmentType: "video" });
});

test("followStatus pergunta na hora (refresh) e só devolve sim ou não quando o Instagram diz", async () => {
  const { fetchImpl, pedidos } = fetchFalso([
    { status: 200, body: { isFollower: true } },
    { status: 200, body: { isFollower: false } },
    { status: 200, body: { isFollower: null, unavailableReason: "consent_required" } },
    { status: 200, body: {} },
    { status: 403, body: { error: "no", type: "permission_error", code: "forbidden" } },
  ]);
  const z = createZernioTransport({ apiKey: "k", fetchImpl });
  assert.equal(await z.followStatus("c/1", "u1"), true);
  assert.equal(await z.followStatus("c1", "u1"), false);
  assert.equal(await z.followStatus("c1", "u1"), null);
  assert.equal(await z.followStatus("c1", "u1"), null);
  await assert.rejects(() => z.followStatus("c1", "u1"), (e: unknown) => e instanceof ZernioError && !e.transient);
  assert.ok(String(pedidos[0].url).endsWith("/v1/accounts/c%2F1/follow-status/u1?refresh=true"));
});

test("resposta que trava no meio do corpo vira erro passageiro da Zernio", async () => {
  const fetchImpl = (async () => ({ ok: true, status: 200, text: async () => { throw new DOMException("timeout", "TimeoutError"); } })) as unknown as typeof fetch;
  await assert.rejects(() => createZernioTransport({ apiKey: "k", fetchImpl }).followStatus("c1", "u1"), (e: unknown) => e instanceof ZernioError && e.transient);
});
