import assert from "node:assert/strict";
import test from "node:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { EvolutionSender } from "./evolution-sender.js";
import { makeSendDeps, STUCK_WAIT_MS } from "./send-loop.js";

/** Banco que falha nas primeiras `falhas` chamadas e depois responde. */
function bancoQueFalha(falhas: number) {
  const calls: unknown[] = [];
  const supabase = {
    async rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, ...args });
      return { data: null, error: calls.length <= falhas ? { message: "TypeError: fetch failed" } : null };
    },
  } as unknown as SupabaseClient;
  return { deps: makeSendDeps(supabase, {} as EvolutionSender), calls };
}

const SAIU = { fn: "complete_engine_command", target_command_id: "cmd-1", success: true, error_message: null };

test("gravar o desfecho: o banco falha por um instante e a segunda tentativa grava", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const b = bancoQueFalha(1);
  const gravou = b.deps.completeCommand("cmd-1", true);
  await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(10_000);
  await gravou;
  assert.deepEqual(b.calls, [SAIU, SAIU]);
});

test("gravar o desfecho: banco fora de vez desiste com erro, em poucos segundos (cabe no lease)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const b = bancoQueFalha(Infinity);
  const falhou = assert.rejects(b.deps.completeCommand("cmd-1", false, "ECONNREFUSED"), /complete_engine_command: .*fetch failed/);
  for (let s = 0; s < 10; s += 1) {
    await new Promise((r) => setImmediate(r));
    t.mock.timers.tick(1_000);
  }
  await falhou;
  assert.equal(b.calls.length, 3);
});

/** Tabela que anota o `update` e os filtros. */
function tabelaQueAnota(error: { message: string } | null) {
  const calls: unknown[] = [];
  const filtros = {
    eq(coluna: string, valor: unknown) {
      calls.push([coluna, valor]);
      return filtros;
    },
    then(pronto: (r: { error: typeof error }) => void) {
      pronto({ error });
    },
  };
  const supabase = {
    from: (tabela: string) => ({
      update(valores: unknown) {
        calls.push(tabela, valores);
        return filtros;
      },
    }),
  } as unknown as SupabaseClient;
  return { deps: makeSendDeps(supabase, {} as EvolutionSender), calls };
}

const PRESA = {
  command_id: "cmd-1",
  tenant_id: "loja-1",
  instance_id: "n-1",
  type: "send_media",
  payload: { jid: "12036@g.us", mediaId: "m", mentionAll: true },
  attempts: 0,
};

test("post preso volta para a fila em 5 min, com o payload inteiro e a hora do envio, só da loja dele e só se ainda está em voo", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T13:18:31.000Z") });
  assert.equal(STUCK_WAIT_MS, 300_000);
  const b = tabelaQueAnota(null);
  await b.deps.requeueStuck(PRESA, new Date("2026-12-29T13:16:41.200Z"));
  const [tabela, valores, ...filtros] = b.calls;
  assert.equal(tabela, "engine_commands");
  assert.deepEqual(valores, {
    status: "queued",
    attempts: 1,
    available_at: "2026-12-29T13:23:31.000Z",
    lease_expires_at: null,
    payload: { ...PRESA.payload, presoEm: "2026-12-29T13:16:41.200Z" },
    error: "O número travou no meio do envio: confere se o post chegou antes de mandar de novo.",
  });
  assert.deepEqual(filtros, [
    ["tenant_id", "loja-1"],
    ["command_id", "cmd-1"],
    ["status", "processing"],
  ]);
});

test("post preso e o banco não gravou: lança, e o lease vencido fecha o post como sem confirmação", async () => {
  const b = tabelaQueAnota({ message: "fetch failed" });
  await assert.rejects(b.deps.requeueStuck(PRESA, new Date()), /requeueStuck: fetch failed/);
});
