import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { GET } from "./route";

/** Rota de ponta a ponta com um PostgREST de mentira: o que ela lê, o que grava e o que nunca faz. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const DIA = 86_400_000;
const CRON_SECRET = "segredo-do-cron-com-mais-de-24-caracteres";

type Chamada = { metodo: string; tabela: string; url: URL; corpo: unknown; prefere: string };
const banco: Chamada[] = [];
let encerradaHaDias = 91;
let falha = false;

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const tabela = url.pathname.replace("/rest/v1/", "");
    const corpo = bruto ? JSON.parse(bruto) : undefined;
    banco.push({ metodo: req.method ?? "", tabela, url, corpo, prefere: String(req.headers.prefer ?? "") });
    res.setHeader("Content-Type", "application/json");
    if (falha) {
      res.statusCode = 500;
      res.end(JSON.stringify({ code: "XX000", message: "senha do banco errada", details: null, hint: null }));
      return;
    }
    if (tabela === "organizations") {
      const closed_at = new Date(Date.now() - encerradaHaDias * DIA).toISOString();
      const ate = url.searchParams.get("closed_at")!.replace("lte.", "");
      res.end(JSON.stringify(closed_at <= ate ? [{ id: LOJA, name: "Loja Exemplo", status: "canceled", closed_at }] : []));
      return;
    }
    // admin_alerts devolve o que era novo; platform_admins, ninguém para receber e-mail.
    res.end(JSON.stringify(tabela === "admin_alerts" ? (corpo as { id: string }[]).map(({ id }) => ({ id })) : []));
  });
});

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
beforeEach(() => {
  process.env.CRON_SECRET = CRON_SECRET;
  banco.length = 0;
  encerradaHaDias = 91;
  falha = false;
});
after(() => {
  supabase.close();
});

const chamar = (autorizacao: string | null = `Bearer ${CRON_SECRET}`) =>
  GET(new Request("http://girumo.test/api/cron/encerramentos", { headers: autorizacao === null ? {} : { authorization: autorizacao } }));

test("sem o secret certo: 401 e o banco nem é tocado", async () => {
  for (const autorizacao of [null, "Bearer outro-segredo-qualquer-com-24-chars", CRON_SECRET]) {
    assert.equal((await chamar(autorizacao)).status, 401, String(autorizacao));
  }
  delete process.env.CRON_SECRET;
  assert.equal((await chamar("Bearer ")).status, 401);
  assert.equal(banco.length, 0);
});

test("loja vencida: grava o aviso sem repetir, e não apaga nem altera nada", async () => {
  const r = await chamar();
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, vencidas: 1, aVencer: 0, avisosNovos: 1, email: false });

  const [aviso] = banco.filter((c) => c.tabela === "admin_alerts");
  assert.equal((aviso.corpo as { tenant_id: string }[])[0].tenant_id, LOJA);
  assert.equal(aviso.url.searchParams.get("on_conflict"), "id");
  assert.match(aviso.prefere, /resolution=ignore-duplicates/);
  assert.deepEqual(banco.filter((c) => c.metodo !== "GET").map((c) => `${c.metodo} ${c.tabela}`), ["POST admin_alerts"]);
});

test("ninguém na janela: só lê", async () => {
  encerradaHaDias = 20;
  assert.deepEqual(await (await chamar()).json(), { ok: true, vencidas: 0, aVencer: 0, avisosNovos: 0, email: false });
  assert.deepEqual(banco.map((c) => `${c.metodo} ${c.tabela}`), ["GET organizations"]);
});

test("banco fora: 500 sem vazar a mensagem", async (t) => {
  t.mock.method(console, "error", () => {});
  falha = true;
  const r = await chamar();
  assert.equal(r.status, 500);
  assert.deepEqual(await r.json(), { error: "falhou" });
});
