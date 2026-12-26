import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

/** Rota de ponta a ponta com um PostgREST e um Resend de mentira: o que ela lê, o que grava, o que manda e o que nunca faz. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DIA = 86_400_000;
const SEM_MONTAGEM = { avisadas: 0, encerradas: 0, erros: 0 };
const CRON_SECRET = "segredo-do-cron-com-mais-de-24-caracteres";

type Chamada = { metodo: string; tabela: string; url: URL; corpo: unknown; prefere: string };
const chamadas: Chamada[] = [];
const sino = new Set<string>();
const haDias = (dias: number) => new Date(Date.now() - dias * DIA).toISOString();
let encerradaEm = haDias(91);
let admins: unknown[] = [];
let falhaEm = "";
let GET: typeof import("./route").GET;

const servidor = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const tabela = url.pathname.replace("/rest/v1/", "");
    const corpo = bruto ? JSON.parse(bruto) : undefined;
    chamadas.push({ metodo: req.method ?? "", tabela, url, corpo, prefere: String(req.headers.prefer ?? "") });
    res.setHeader("Content-Type", "application/json");
    if (tabela === falhaEm) {
      res.statusCode = 500;
      res.end(JSON.stringify({ code: "XX000", message: "senha do banco errada", details: null, hint: null }));
      return;
    }
    if (tabela === "organizations") {
      const ate = url.searchParams.get("closed_at")!.replace("lte.", "");
      res.end(JSON.stringify(encerradaEm <= ate ? [{ id: LOJA, name: "Loja Exemplo", status: "canceled", closed_at: encerradaEm }] : []));
      return;
    }
    if (tabela === "admin_alerts") {
      // Como o banco com ignore-duplicates: só volta o que era novo.
      const novos = (corpo as { id: string }[]).filter(({ id }) => !sino.has(id));
      for (const { id } of novos) sino.add(id);
      res.end(JSON.stringify(novos.map(({ id }) => ({ id }))));
      return;
    }
    if (tabela === `/auth/v1/admin/users/${ADMIN}`) {
      res.end(JSON.stringify({ id: ADMIN, email: "quem-administra@girumo.test" }));
      return;
    }
    if (tabela === "/emails") {
      res.end(JSON.stringify({ id: "e1" }));
      return;
    }
    res.end(JSON.stringify(tabela === "platform_admins" ? admins : []));
  });
});

before(async () => {
  await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_URL = base;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  // O Resend lê a base ao carregar o módulo: env antes do import.
  process.env.RESEND_BASE_URL = base;
  process.env.RESEND_API_KEY = "re_falso";
  ({ GET } = await import("./route"));
});
beforeEach(() => {
  process.env.CRON_SECRET = CRON_SECRET;
  chamadas.length = 0;
  sino.clear();
  encerradaEm = haDias(91);
  admins = [{ auth_user_id: ADMIN, email: "rotulo@girumo.test", note: null }];
  falhaEm = "";
});
after(() => {
  servidor.close();
});

const chamar = (autorizacao: string | null = `Bearer ${CRON_SECRET}`) =>
  GET(new Request("http://girumo.test/api/cron/encerramentos", { headers: autorizacao === null ? {} : { authorization: autorizacao } }));
const escritas = () => chamadas.filter((c) => c.metodo !== "GET").map((c) => `${c.metodo} ${c.tabela}`);

test("sem o secret certo: 401 e o banco nem é tocado", async () => {
  for (const autorizacao of [null, "Bearer outro-segredo-qualquer-com-24-chars", CRON_SECRET]) {
    assert.equal((await chamar(autorizacao)).status, 401, String(autorizacao));
  }
  delete process.env.CRON_SECRET;
  assert.equal((await chamar("Bearer ")).status, 401);
  assert.equal(chamadas.length, 0);
});

test("loja vencida: grava o aviso, manda o e-mail ao login do admin, e não apaga nem altera nada", async () => {
  const r = await chamar();
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, vencidas: 1, aVencer: 0, comPlano: 0, avisosNovos: 1, email: true, montagens: SEM_MONTAGEM });

  const [aviso] = chamadas.filter((c) => c.tabela === "admin_alerts");
  assert.equal((aviso.corpo as { tenant_id: string }[])[0].tenant_id, LOJA);
  assert.equal(aviso.url.searchParams.get("on_conflict"), "id");
  assert.match(aviso.prefere, /resolution=ignore-duplicates/);
  const email = chamadas.find((c) => c.tabela === "/emails")!.corpo as { to: string[]; subject: string; html: string };
  assert.deepEqual([email.to, email.subject], [["quem-administra@girumo.test"], "Dados de loja encerrada passaram do prazo"]);
  assert.doesNotMatch(email.html, /Loja Exemplo/);
  assert.deepEqual(escritas(), ["POST admin_alerts", "POST /emails"]);
});

test("de novo no mesmo dia: o aviso não é novo, e o e-mail não sai", async () => {
  await chamar();
  chamadas.length = 0;
  assert.deepEqual(await (await chamar()).json(), { ok: true, vencidas: 1, aVencer: 0, comPlano: 0, avisosNovos: 0, email: false, montagens: SEM_MONTAGEM });
  assert.deepEqual(escritas(), ["POST admin_alerts"]);
});

test("sem administrador para receber: o sino guarda o aviso, e o log diz por que o e-mail não saiu", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  admins = [];
  assert.deepEqual(await (await chamar()).json(), { ok: true, vencidas: 1, aVencer: 0, comPlano: 0, avisosNovos: 1, email: false, montagens: SEM_MONTAGEM });
  assert.match(String(erros.mock.calls[0].arguments[0]), /e-mail ao admin não saiu: nenhum administrador/);
});

test("o Resend recusou: o sino guarda o aviso, e o log diz", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  falhaEm = "/emails";
  assert.equal(((await (await chamar()).json()) as { email: boolean }).email, false);
  assert.equal(erros.mock.callCount(), 1);
});

test("ninguém na janela: só lê", async () => {
  encerradaEm = haDias(20);
  assert.deepEqual(await (await chamar()).json(), { ok: true, vencidas: 0, aVencer: 0, comPlano: 0, avisosNovos: 0, email: false, montagens: SEM_MONTAGEM });
  assert.deepEqual(chamadas.map((c) => `${c.metodo} ${c.tabela}`).sort(), ["GET organizations", "GET setup_orders", "GET setup_orders", "GET setup_orders"]);
});

test("banco fora: 500 sem vazar a mensagem", async (t) => {
  t.mock.method(console, "error", () => {});
  for (falhaEm of ["organizations", "subscriptions", "admin_alerts", "setup_orders"]) {
    const r = await chamar();
    assert.equal(r.status, 500, falhaEm);
    assert.deepEqual(await r.json(), { error: "falhou" });
  }
});

test("a leitura das montagens caiu: os avisos das lojas encerradas saem assim mesmo", async (t) => {
  t.mock.method(console, "error", () => {});
  falhaEm = "setup_orders";
  assert.equal((await chamar()).status, 500);
  assert.deepEqual(escritas(), ["POST admin_alerts", "POST /emails"]);
});
