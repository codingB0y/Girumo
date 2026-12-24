import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import { segredoDoAviso } from "@/lib/jornada/conversa/estado";
import { classifyRequest } from "@/lib/security/request-access-policy";
import { conta, CONTA, mensagem } from "@/test/aviso-whatsapp";

import { POST as instagram } from "../../ig/webhook/route";
import { POST } from "./route";

const AUTH = "segredo-de-teste-com-24-caracteres";
const DO_INSTAGRAM = "segredo-do-instagram-com-24-letras";
const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const NUMERO = "aaaaaaaa-0000-4000-8000-000000000009";
const EM = "2026-12-24T12:00:00Z";
const TEXTO = "abacaxi-roxo-da-cliente";

let chamadas: { alvo: string; busca: string; corpo: string }[] = [];
let conhecida = true;
let liberada = true;
let foraDoAr: string[] = [];
let lentas: string[] = [];
let escrito: string[] = [];

const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const tabela = url.pathname.replace("/rest/v1/", "");
  let corpo = "";
  req.on("data", (p) => { corpo += p; }).on("end", () => {
    chamadas.push({ alvo: `${req.method} ${tabela}`, busca: url.search, corpo });
    const responder = (status: number, dados: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
    if (lentas.includes(tabela)) return void setTimeout(() => responder(200, null), 8_000).unref();
    if (foraDoAr.includes(tabela)) return responder(500, { code: "57014", message: `falhou com ${corpo}` });
    if (tabela === "tenant_settings") return responder(200, { journey_enabled: true, whatsapp_api_enabled: liberada });
    if (tabela === "journey_whatsapp" && req.method === "GET") return responder(200, conhecida ? [{ tenant_id: LOJA, id: NUMERO }] : []);
    if (tabela === "journey_whatsapp") return responder(200, [{ phone_key: "1100000009" }]);
    return responder(200, true);
  });
});

before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
  process.env.AUTH_SECRET = AUTH;
  process.env.ZERNIO_WEBHOOK_SECRET = DO_INSTAGRAM;
  for (const nivel of ["log", "info", "warn", "error", "debug"] as const) mock.method(console, nivel, (...a: unknown[]) => { escrito.push(a.map(String).join(" ")); });
});
after(() => { servidor.closeAllConnections(); servidor.close(); });
beforeEach(() => {
  chamadas = [];
  conhecida = true;
  liberada = true;
  foraDoAr = [];
  lentas = [];
  escrito = [];
});

const assinar = (corpo: string, segredo = segredoDoAviso(AUTH)) => createHmac("sha256", segredo).update(corpo).digest("hex");
const pedido = (corpo: string, assinatura: string | null = assinar(corpo), extra: Record<string, string> = {}) =>
  new Request("https://app.girumo.test/api/whatsapp/aviso", { method: "POST", body: corpo, headers: { ...(assinatura === null ? {} : { "x-zernio-signature": assinatura }), ...extra } });
const mandar = (corpo: unknown) => POST(pedido(JSON.stringify(corpo)));

test("sem sessão, e só o POST neste caminho exato", () => {
  assert.equal(classifyRequest("/api/whatsapp/aviso", "POST"), "webhook");
  assert.equal(classifyRequest("/api/whatsapp/aviso", "GET"), "user");
  assert.equal(classifyRequest("/api/whatsapp/aviso/x", "POST"), "user");
});

test("sem assinatura, com a de outro corpo ou a do Instagram: 401 e nenhuma consulta", async () => {
  const corpo = JSON.stringify(mensagem("message.received", TEXTO, EM));
  for (const ruim of [null, "", "x", assinar(`${corpo} `), assinar(corpo, DO_INSTAGRAM), assinar(corpo, AUTH)]) {
    const r = await POST(pedido(corpo, ruim));
    assert.deepEqual([r.status, await r.text()], [401, "Assinatura inválida."]);
  }
  assert.deepEqual(chamadas, []);
});

test("a assinatura daqui não vale no Instagram, e lá o que não é dele sai antes de tudo", async () => {
  const corpo = JSON.stringify(mensagem("message.received", TEXTO, EM));
  const la = (assinatura: string) => instagram(new Request("https://app.girumo.test/api/ig/webhook", { method: "POST", body: corpo, headers: { "x-zernio-signature": assinatura } }));
  assert.equal((await la(assinar(corpo))).status, 401);
  assert.equal((await la(assinar(corpo, DO_INSTAGRAM))).status, 202);
  assert.deepEqual(chamadas, []);
});

test("mensagem: acha a loja pela conta e conta só direção e hora", async () => {
  const r = await mandar(mensagem("message.received", `${TEXTO} (CAT·7K3F2)`, EM));
  assert.deepEqual([r.status, await r.text()], [202, ""]);
  assert.deepEqual(chamadas.map((c) => c.alvo), ["GET journey_whatsapp", "POST rpc/journey_talk_hit"]);
  assert.match(chamadas[0].busca, new RegExp(`account_ref=eq\\.${CONTA}`));
  assert.deepEqual(JSON.parse(chamadas[1].corpo), {
    p_tenant: LOJA, p_conta: CONTA, p_contato: "cccccccccccccccccccccc01", p_direcao: "chegou", p_em: "2026-12-24T12:00:00.000Z",
  });
});

test("nem o texto, nem o código, nem o telefone saem do aviso: consulta, log e resposta, também quando dá erro", async () => {
  const segredos = /abacaxi|7K3F2|5511900000001|Cliente Exemplo/;
  const corpo = mensagem("message.received", `${TEXTO} (7K3F2)`, EM);
  const respostas = [await mandar(corpo), await mandar(mensagem("message.sent", TEXTO, EM))];
  for (const fora of ["journey_whatsapp", "rpc/journey_talk_hit"]) {
    foraDoAr = [fora];
    const r = await mandar(corpo);
    assert.equal(r.status, 500);
    respostas.push(r);
  }
  // Assinado, mas cortado no meio do texto: o erro do JSON repetiria o pedaço.
  const cortado = JSON.stringify(corpo).slice(0, 260);
  respostas.push(await POST(pedido(cortado)));
  for (const r of respostas) assert.doesNotMatch(await r.text(), segredos);
  assert.doesNotMatch(JSON.stringify(chamadas), segredos);
  // Duas do banco fora, e uma do `after()`, que não existe fora de um pedido do Next: ligar falha, e a resposta não muda.
  assert.equal(escrito.length, 3);
  assert.doesNotMatch(escrito.join("\n"), segredos);
});

test("o que não é nosso: 202 sempre igual, sem dizer por quê", async () => {
  conhecida = false;
  const daConta = await mandar(mensagem("message.received", TEXTO, EM));
  conhecida = true;
  const outros = [
    mensagem("message.received", TEXTO, EM, { mensagem: { platform: "instagram" } }),
    mensagem("message.received", TEXTO, EM, { conversa: { participantId: "120363000000000001@g.us" } }),
    mensagem("message.received", TEXTO, EM, { raiz: { test: true } }),
    { event: "comment.received" }, [], "x", null,
  ];
  for (const r of [daConta, ...(await Promise.all(outros.map(mandar)))]) {
    assert.deepEqual([r.status, await r.text()], [202, ""]);
  }
  assert.ok(!chamadas.some((c) => c.alvo.includes("rpc/")));
});

test("corpo de 200 KB: recusado sem ler, e também sem o tamanho declarado", async () => {
  const grande = JSON.stringify(mensagem("message.received", "a".repeat(200 * 1024), EM));
  assert.equal((await POST(pedido(grande, assinar(grande), { "content-length": String(grande.length) }))).status, 413);
  let lidos = 0;
  const partes = new ReadableStream<Uint8Array>({
    pull(c) {
      if (lidos >= 2 * 1024 * 1024) return c.close();
      lidos += 16 * 1024;
      c.enqueue(new Uint8Array(16 * 1024).fill(97));
    },
  });
  const r = await POST(new Request("https://app.girumo.test/api/whatsapp/aviso", { method: "POST", body: partes, headers: { "x-zernio-signature": "x" }, duplex: "half" } as RequestInit));
  assert.equal(r.status, 413);
  assert.ok(lidos < 300 * 1024, `leu ${lidos}`);
  assert.deepEqual(chamadas, []);
  // O maior que a Zernio manda passa.
  const cheio = JSON.stringify(mensagem("message.received", "á".repeat(60 * 1024), EM));
  assert.equal((await POST(pedido(cheio))).status, 202);
});

test("queda e volta: só mudam a situação de um fato mais novo, e com a loja liberada", async () => {
  await mandar(conta("account.disconnected", EM));
  const virou = () => JSON.parse(chamadas.find((c) => c.alvo === "POST rpc/journey_whatsapp_turn")?.corpo ?? "{}");
  assert.deepEqual([virou().p_tenant, virou().p_id, virou().p_caiu, virou().p_motivo, virou().p_em], [LOJA, NUMERO, true, "desconectou", "2026-12-24T12:00:00.000Z"]);
  assert.doesNotMatch(JSON.stringify(virou()), /1100000009|Token/);

  chamadas = [];
  await mandar(conta("account.connected", EM));
  assert.deepEqual(chamadas.map((c) => c.alvo), ["GET journey_whatsapp", "GET tenant_settings", "POST rpc/journey_whatsapp_turn"]);
  assert.equal(virou().p_caiu, false);

  chamadas = [];
  liberada = false;
  await mandar(conta("account.disconnected", EM));
  liberada = true;
  await mandar(conta("account.disconnected", new Date(Date.now() + 3_600_000).toISOString()));
  assert.ok(!chamadas.some((c) => c.alvo.includes("rpc/")));
});

test("banco lento em qualquer passo da queda: responde antes dos 5 s da Zernio", async () => {
  const demora = await Promise.all(["journey_whatsapp", "tenant_settings", "rpc/journey_whatsapp_turn"].map(async (_, i, todas) => {
    lentas = todas;
    const antes = Date.now();
    assert.equal((await mandar(conta("account.disconnected", EM))).status, 500, String(i));
    return Date.now() - antes;
  }));
  assert.ok(Math.max(...demora) < 4_700, String(demora));
  lentas = ["tenant_settings"];
  const antes = Date.now();
  assert.equal((await mandar(conta("account.disconnected", EM))).status, 500);
  assert.ok(Date.now() - antes < 4_700);
});
