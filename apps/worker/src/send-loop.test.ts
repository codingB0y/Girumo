import assert from "node:assert/strict";
import test from "node:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { EvolutionSender } from "./evolution-sender.js";
import { makeSendDeps } from "./send-loop.js";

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
