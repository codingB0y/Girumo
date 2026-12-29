import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { comDepois } from "@/test/depois-da-resposta";
import { emitirCodigo, lerCodigo, type PedidoDeTroca } from "@/lib/auth/codigo-da-troca-de-email";
import { POST } from "./route";

/** A rota de verdade contra um Supabase falso em 127.0.0.1, que guarda o e-mail do login, e um Resend de mentira. */

type Falha = { status: number; code?: string };
type Chamada = { metodo: string; caminho: string; url: URL; corpo: Record<string, unknown> | undefined };

const LOJA = "11111111-1111-4111-8111-111111111111";
const SEGREDO = "segredo-do-teste";
const COPIAS = ["/rest/v1/users", "/rest/v1/memberships", "/rest/v1/platform_admins"];
const ATUAL = "dona@loja.test";
/** Outro a cada teste: o teto por endereço mora na memória do processo. */
let NOVO = "";
let quantos = 0;
const pedidoFeito = () => ({ email: ATUAL, new_email: NOVO, email_change_sent_at: "2026-12-28T12:00:00Z" });

const chamadas: Chamada[] = [];
const emails: { to: string; subject: string; html: string }[] = [];
const logs: string[] = [];
let pessoa = "";
let login: { identities?: unknown[]; app_metadata?: object; email: string; new_email?: string; email_change_sent_at?: string } | null = null;
let corte: string | null = null;
let falhaDaLeitura: Falha | null = null;
let falhaDaTroca: Falha | null = null;
let falhaDoCorte = false;
let falhaDaCopia = "";
let depois: (() => unknown)[] = [];
let tomado = false;
let resendRecusa = false;

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const corpo = bruto ? (JSON.parse(bruto) as Record<string, unknown>) : undefined;
    const metodo = req.method ?? "";
    chamadas.push({ metodo, caminho: url.pathname, url, corpo });
    const responde = (status: number, dados?: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      res.end(dados === undefined ? "" : JSON.stringify(dados));
    };
    const erro = (f: Falha) => responde(f.status, { code: f.status, error_code: f.code, msg: `falhou para ${NOVO}` });
    const usuario = () => ({ id: pessoa, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z", ...login });
    if (url.pathname === `/auth/v1/admin/users/${pessoa}`) {
      if (metodo === "GET") return falhaDaLeitura ? erro(falhaDaLeitura) : login ? responde(200, usuario()) : erro({ status: 404, code: "user_not_found" });
      // Endereço de outra conta: o Auth responde 500 sem código.
      if (falhaDaTroca || tomado) return erro(falhaDaTroca ?? { status: 500 });
      login = { ...login!, email: String(corpo?.email) };
      return responde(200, usuario());
    }
    if (url.pathname === "/auth/v1/admin/generate_link") {
      return tomado ? erro({ status: 422, code: "email_exists" }) : responde(200, { ...usuario(), action_link: "x", hashed_token: "x", verification_type: "email_change_new" });
    }
    if (url.pathname === "/rest/v1/session_revocations") {
      return falhaDoCorte ? responde(500, { message: "banco fora" }) : responde(200, corte ? [{ revoked_before: corte }] : []);
    }
    if (metodo === "PATCH" && COPIAS.includes(url.pathname)) {
      return url.pathname === falhaDaCopia ? responde(409, { code: "23505", message: `repetido: ${NOVO}`, details: `(${NOVO})` }) : responde(204);
    }
    if (url.pathname === "/rest/v1/memberships") return responde(200, [{ tenant_id: LOJA }]);
    if (url.pathname === "/rest/v1/organizations" || url.pathname === "/rest/v1/subscriptions") return responde(200, []);
    if (url.pathname === "/rest/v1/logs") return responde(201);
    responde(500, { message: `inesperado: ${metodo} ${url.pathname}` });
  });
});

const fetchOriginal = globalThis.fetch;
const consoleOriginal = { error: console.error, warn: console.warn };
before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.AUTH_SECRET = SEGREDO;
  process.env.RESEND_API_KEY = "re_chave_falsa";
  process.env.NEXT_PUBLIC_APP_URL = "https://app.exemplo.test";
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada);
    if (!url.startsWith("https://api.resend.com/")) return fetchOriginal(entrada, init);
    emails.push(JSON.parse(String(init?.body)));
    return resendRecusa
      ? new Response(JSON.stringify({ name: "validation_error", message: "recusado" }), { status: 422 })
      : new Response(JSON.stringify({ id: "e-1" }), { status: 200 });
  }) as typeof fetch;
  console.error = console.warn = (...partes: unknown[]) => void logs.push(partes.map(String).join(" "));
});
after(() => {
  globalThis.fetch = fetchOriginal;
  Object.assign(console, consoleOriginal);
  supabase.close();
});
beforeEach(() => {
  chamadas.length = emails.length = logs.length = 0;
  // Outra pessoa a cada teste: o teto por hora mora na memória do processo.
  pessoa = randomUUID();
  NOVO = `nova${quantos++}@loja.test`;
  login = pedidoFeito();
  corte = falhaDaLeitura = falhaDaTroca = null;
  falhaDoCorte = tomado = resendRecusa = false;
  falhaDaCopia = "";
  depois = [];
});

const codigo = (etapa: PedidoDeTroca["etapa"], extra: Partial<PedidoDeTroca> = {}, em?: number) =>
  emitirCodigo({ authUserId: pessoa, atual: ATUAL, novo: NOVO, etapa, ...extra }, SEGREDO, em);
async function confirmar(cod: string | null, cabecalhos: Record<string, string> = {}) {
  const headers: Record<string, string> = { ...cabecalhos, ...(cod !== null && { authorization: `Bearer ${cod}` }) };
  const feito = await comDepois(() => POST(new Request("https://app.exemplo.test/api/auth/confirm-email", { method: "POST", headers })));
  const res = feito.resposta;
  depois = feito.depois;
  assert.equal(res.headers.get("set-cookie"), null, "a rota não mexe em cookie");
  return { status: res.status, corpo: (await res.json()) as Record<string, unknown> };
}
const em = (caminho: string, metodo?: string) => chamadas.filter((c) => c.caminho === caminho && (!metodo || c.metodo === metodo));
const copias = () => chamadas.filter((c) => c.metodo === "PATCH");
const trocas = () => em(`/auth/v1/admin/users/${pessoa}`, "PUT");
function nadaMudou() {
  assert.deepEqual([trocas(), copias(), emails, depois], [[], [], [], []]);
}
const VENCIDO = { status: 401, corpo: { error: "Link vencido. Peça a troca de novo em Configurações, na aba Conta." } };

test("de outro site: 403, sem falar com o Supabase", async () => {
  assert.equal((await confirmar(codigo("novo"), { "sec-fetch-site": "cross-site" })).status, 403);
  assert.deepEqual(chamadas, []);
});

test("sem código, inventado, vencido ou de outro segredo: 401 em JSON, sem falar com o Supabase", async () => {
  const outro = emitirCodigo({ authUserId: pessoa, atual: ATUAL, novo: NOVO, etapa: "novo" }, "outro");
  for (const ruim of [null, "", "inventado", "a.b", outro, codigo("novo", {}, Date.now() - 3_600_001)]) assert.deepEqual(await confirmar(ruim), VENCIDO, String(ruim));
  assert.deepEqual(chamadas, []);
});

test("o primeiro link manda o segundo para o endereço novo, e não troca nada", async () => {
  assert.deepEqual(await confirmar(codigo("atual")), { status: 200, corpo: { ok: true, etapa: "atual", email: NOVO } });
  assert.deepEqual([trocas(), copias(), depois], [[], [], []]);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to, NOVO);

  // Pode cair na caixa de uma pessoa estranha: nem o endereço atual, nem a loja, nem dentro do código.
  const cod = decodeURIComponent(/\/confirm-email#codigo=([^"]+)"/.exec(emails[0].html)![1]);
  const aberto = Buffer.from(cod.split(".")[0], "base64url").toString("utf8");
  assert.doesNotMatch(JSON.stringify(emails[0]) + aberto, new RegExp(`${ATUAL}|dona|${LOJA}`));
  const lido = lerCodigo(cod, SEGREDO);
  assert.deepEqual([lido?.authUserId, lido?.novo, lido?.etapa, lido?.saiDe(ATUAL)], [pessoa, NOVO, "novo", true]);

  assert.equal(em("/rest/v1/logs")[0].corpo?.tenant_id, LOJA);
  assert.doesNotMatch(JSON.stringify(em("/rest/v1/logs")[0].corpo) + logs.join(), new RegExp(`${NOVO}|${ATUAL}|${cod}`));
});

test("o segundo troca o login e as cópias em todas as lojas da pessoa, e só as dela", async () => {
  const cod = codigo("novo");
  assert.deepEqual(await confirmar(cod), { status: 200, corpo: { ok: true, etapa: "novo", email: NOVO } });
  assert.deepEqual(trocas()[0].corpo, { email: NOVO, email_confirm: true, app_metadata: { email_provado: NOVO } });
  assert.deepEqual(
    copias().map((c) => [c.caminho, c.url.search, c.corpo]).sort(),
    [
      ["/rest/v1/memberships", `?user_id=eq.${pessoa}&invited_email=not.is.null`, { invited_email: NOVO }],
      ["/rest/v1/platform_admins", `?auth_user_id=eq.${pessoa}`, { email: NOVO }],
      ["/rest/v1/users", `?auth_user_id=eq.${pessoa}`, { email: NOVO }],
    ],
  );
  // A cobrança fica para depois da resposta.
  assert.deepEqual([depois.length, em("/rest/v1/organizations")], [1, []]);
  await depois[0]();
  assert.equal(em("/rest/v1/organizations")[0].url.searchParams.get("id"), `eq.${LOJA}`);
  assert.equal(emails.length, 0);

  chamadas.length = 0;
  assert.deepEqual(await confirmar(codigo("atual")), VENCIDO);
  nadaMudou();
});

test("o segundo tocado de novo depois da troca: diz que está pronto e só refaz as cópias e a cobrança, sem tocar no login", async () => {
  // A resposta que se perdeu no caminho: a pessoa tenta de novo, e o e-mail já é o novo.
  login = { email: NOVO };
  assert.deepEqual(await confirmar(codigo("novo")), { status: 200, corpo: { ok: true, etapa: "novo", email: NOVO } });
  assert.deepEqual([trocas(), emails], [[], []]);
  assert.deepEqual([copias().length, depois.length], [3, 1]);

  // Trocou outra vez depois: o link antigo não desfaz.
  login = { email: "terceiro@loja.test", new_email: "terceiro@loja.test" };
  chamadas.length = 0;
  assert.deepEqual(await confirmar(codigo("novo")), VENCIDO);
  nadaMudou();
});

test("outro pedido no meio, login que já mudou ou conta apagada: os dois links morrem", async () => {
  for (const agora of [{ ...pedidoFeito(), new_email: "outro@loja.test" }, { ...pedidoFeito(), new_email: undefined }, { ...pedidoFeito(), email: "mudou@loja.test" }, null]) {
    login = agora;
    for (const etapa of ["atual", "novo"] as const) assert.deepEqual(await confirmar(codigo(etapa)), VENCIDO, JSON.stringify(agora));
    nadaMudou();
  }
});

test("senha trocada depois de o link sair: os dois morrem; antes, não", async () => {
  const saiu = Date.now() - 60_000;
  for (const etapa of ["atual", "novo"] as const) {
    corte = new Date(saiu + 1).toISOString();
    assert.deepEqual(await confirmar(codigo(etapa, {}, saiu)), VENCIDO);
    // Sem o corte gravado, o Auth também conta: ele esquece a hora do pedido quando a senha muda.
    corte = null;
    login = { email: ATUAL, new_email: NOVO };
    assert.deepEqual(await confirmar(codigo(etapa, {}, saiu)), VENCIDO);
    nadaMudou();
    login = pedidoFeito();
  }
  corte = new Date(saiu - 1).toISOString();
  for (const etapa of ["atual", "novo"] as const) assert.equal((await confirmar(codigo(etapa, {}, saiu))).status, 200);
});

test("até 3 envios por hora para o mesmo endereço, mesmo vindo de contas diferentes", async () => {
  const novo = "estranha@loja.test";
  const respostas = [];
  for (let n = 0; n < 4; n++) {
    pessoa = randomUUID();
    login = { ...pedidoFeito(), new_email: novo };
    respostas.push((await confirmar(codigo("atual", { novo }))).status);
  }
  assert.deepEqual(respostas, [200, 200, 200, 429]);
  assert.equal(emails.length, 3);
});

test("Auth ou banco fora do ar: 503, e não 'link vencido'; nada muda", async () => {
  falhaDaLeitura = { status: 500, code: "unexpected_failure" };
  for (const etapa of ["atual", "novo"] as const) assert.equal((await confirmar(codigo(etapa))).status, 503);
  falhaDaLeitura = null;
  falhaDoCorte = true;
  assert.equal((await confirmar(codigo("novo"))).status, 503);
  nadaMudou();
  falhaDoCorte = false;
  falhaDaTroca = { status: 500 };
  const res = await confirmar(codigo("novo"));
  assert.deepEqual(res, { status: 503, corpo: { error: "Não foi possível trocar o e-mail. Tente de novo." } });
  assert.deepEqual([copias(), depois], [[], []]);
  assert.doesNotMatch(logs.join("\n"), /@loja/);
});

test("endereço tomado por outra conta no meio: diz isso, e nada muda", async () => {
  tomado = true;
  assert.deepEqual(await confirmar(codigo("novo")), { status: 409, corpo: { error: "Este e-mail já é usado por outra conta." } });
  assert.deepEqual([copias(), depois], [[], []]);
});

test("uma cópia falhou: a troca vale, as outras saem, e o log diz qual, sem o endereço", async () => {
  for (const caminho of COPIAS) {
    login = pedidoFeito();
    falhaDaCopia = caminho;
    chamadas.length = logs.length = 0;
    assert.equal((await confirmar(codigo("novo"))).status, 200);
    assert.deepEqual([copias().length, depois.length, logs.length], [3, 1, 1]);
    assert.match(logs[0], new RegExp(`cópia em ${caminho.split("/").at(-1)} .*23505`));
    assert.doesNotMatch(logs[0], /@loja/);
  }
});

test("o segundo e-mail não saiu: erro na tela, e o mesmo link serve de novo; até 3 envios por hora", async () => {
  resendRecusa = true;
  const falhou = await confirmar(codigo("atual"));
  assert.equal(falhou.status, 503);
  assert.match(String(falhou.corpo.error), /não saiu/i);
  resendRecusa = false;
  assert.deepEqual([(await confirmar(codigo("atual"))).status, (await confirmar(codigo("atual"))).status, (await confirmar(codigo("atual"))).status], [200, 200, 429]);
  assert.equal(emails.length, 3);
});

test("com o Google de outro endereço, sem marca: troca, mas não conta como provado; com a marca do atual, conta", async () => {
  for (const [app_metadata, marca] of [[{}, undefined], [{ email_provado: ATUAL }, { email_provado: NOVO }]] as const) {
    login = { ...pedidoFeito(), app_metadata, identities: [{ provider: "google", identity_data: { email: "outro@loja.test" } }] };
    chamadas.length = 0;
    assert.equal((await confirmar(codigo("novo"))).status, 200);
    assert.deepEqual(trocas()[0].corpo, { email: NOVO, email_confirm: true, ...(marca && { app_metadata: marca }) });
  }
});
