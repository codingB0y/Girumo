import assert from "node:assert/strict";
import { test } from "node:test";

import type { Reprocesso } from "@/lib/jornada/vendas/reprocessar";

import { responder, type DepsDaRota } from "./executar";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const FEITO: Reprocesso = { terminou: false, visitas: 3, puladas: 1, vendas: 0 };

function montar(muda: Partial<DepsDaRota> = {}) {
  const chamadas: unknown[] = [];
  const logs: unknown[] = [];
  const deps: DepsDaRota = {
    admin: async () => ({ authUserId: "admin-1", email: "admin@exemplo.com" }),
    existe: async () => true,
    ligada: async () => true,
    agora: () => 1_000,
    reprocessar: async (...a) => { chamadas.push(a.slice(0, 2)); return FEITO; },
    registrar: async (l) => { logs.push(l); },
    ...muda,
  };
  const pedir = async (corpo: unknown, id = LOJA) => {
    const r = await responder(new Request("https://x.test", { method: "POST", body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) }), id, deps);
    return [r.status, await r.json()];
  };
  return { pedir, chamadas, logs };
}

test("só admin da plataforma, só loja que existe", async () => {
  const m = montar({ admin: async () => null });
  assert.equal((await m.pedir({ dias: 90 }))[0], 401);
  assert.equal((await montar({ existe: async () => false }).pedir({ dias: 90 }))[0], 404);
  assert.equal((await montar().pedir({ dias: 90 }, "torto"))[0], 404);
  assert.deepEqual(m.chamadas, []);
});

test("dias: inteiro de 1 a 90, e mais nada no corpo", async () => {
  const m = montar();
  for (const corpo of [{}, { dias: 0 }, { dias: 91 }, { dias: 1.5 }, { dias: "90" }, { dias: 90, tenantId: "x" }, [], null, "torto"]) {
    assert.equal((await m.pedir(corpo))[0], 400, JSON.stringify(corpo));
  }
  assert.deepEqual(m.chamadas, []);
  assert.equal((await m.pedir({ dias: 1 }))[0], 200);
});

test("responde as contas e se terminou; o registro diz quem foi pelo id, nunca pelo e-mail", async () => {
  const m = montar();
  assert.deepEqual(await m.pedir({ dias: 90 }), [200, FEITO]);
  assert.deepEqual(m.chamadas, [[LOJA, 90]]);
  assert.deepEqual(m.logs, [{ tenantId: LOJA, adminId: "admin-1", dias: 90, terminou: false, visitas: 3 }]);
  assert.doesNotMatch(JSON.stringify(m.logs), /@/);
});

test("Jornada desligada ou outra rodada no ar: 409, e nada é registrado", async () => {
  const desligada = montar({ ligada: async () => false });
  assert.equal((await desligada.pedir({ dias: 90 }))[0], 409);
  assert.deepEqual(desligada.chamadas, []);
  const ocupada = montar({ reprocessar: async () => ({ ocupado: true }) });
  assert.equal((await ocupada.pedir({ dias: 90 }))[0], 409);
  assert.deepEqual(ocupada.logs, []);
});

test("erro: 500 sem a mensagem, nem na resposta nem no log; registro que falha não derruba a resposta", async (t) => {
  const log = t.mock.method(console, "error", () => undefined);
  const r = await montar({ reprocessar: async () => { throw new Error("falhou para +5511900000001"); } }).pedir({ dias: 90 });
  assert.equal(r[0], 500);
  assert.deepEqual(await montar({ registrar: async () => { throw new Error("+5511900000001"); } }).pedir({ dias: 90 }), [200, FEITO]);
  assert.equal(log.mock.callCount(), 2);
  assert.doesNotMatch(JSON.stringify([r, log.mock.calls.map((c) => c.arguments)]), /5511900000001/);
});

test("a rodada que cai no meio também fica registrada: ela pode ter gravado", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const m = montar({ reprocessar: async () => { throw new Error("journey_ingest: 57014"); } });
  assert.equal((await m.pedir({ dias: 90 }))[0], 500);
  assert.deepEqual(m.logs, [{ tenantId: LOJA, adminId: "admin-1", dias: 90, terminou: false, visitas: null }]);
});

test("o prazo é de 240 s", async () => {
  let agora = 0;
  const vistos: boolean[] = [];
  const m = montar({ agora: () => agora, reprocessar: async (_t, _d, { acabou }) => { for (agora of [239_999, 240_000]) vistos.push(acabou()); return FEITO; } });
  await m.pedir({ dias: 90 });
  assert.deepEqual(vistos, [false, true]);
});
