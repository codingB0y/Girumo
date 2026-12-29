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

/** Tabela que anota o que foi pedido, na ordem, e responde `resposta` no fim da linha. */
function tabelaQueAnota(resposta: { data?: unknown[] | null; error: { message: string } | null }) {
  const calls: unknown[][] = [];
  const consulta: unknown = new Proxy(
    {},
    {
      get(_, metodo: string) {
        if (metodo === "then") return (pronto: (r: typeof resposta) => void) => pronto(resposta);
        return (...args: unknown[]) => {
          calls.push([metodo, ...args]);
          return consulta;
        };
      },
    },
  );
  return { deps: makeSendDeps(consulta as SupabaseClient, {} as EvolutionSender), calls };
}

const PRESA = {
  command_id: "cmd-1",
  tenant_id: "loja-1",
  instance_id: "n-1",
  type: "send_media",
  payload: { jid: "12036@g.us", mediaId: "m", mentionAll: true },
  attempts: 0,
};

test("post preso volta para a fila em 10 min, com o payload inteiro e a hora do envio, só da loja dele e só se ainda está em voo", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T13:18:31.000Z") });
  assert.equal(STUCK_WAIT_MS, 600_000);
  const b = tabelaQueAnota({ error: null });
  await b.deps.requeueStuck(PRESA, new Date("2026-12-29T13:16:41.200Z"));
  assert.deepEqual(b.calls, [
    ["from", "engine_commands"],
    [
      "update",
      {
        status: "queued",
        attempts: 1,
        available_at: "2026-12-29T13:28:31.000Z",
        lease_expires_at: null,
        payload: { ...PRESA.payload, presoEm: "2026-12-29T13:16:41.200Z" },
        error: "O número travou no meio do envio: confere se o post chegou antes de mandar de novo.",
      },
    ],
    ["eq", "tenant_id", "loja-1"],
    ["eq", "command_id", "cmd-1"],
    ["eq", "status", "processing"],
  ]);
});

test("post preso e o banco não gravou: lança, e o lease vencido fecha o post como sem confirmação", async () => {
  const b = tabelaQueAnota({ error: { message: "fetch failed" } });
  await assert.rejects(b.deps.requeueStuck(PRESA, new Date()), /requeueStuck: fetch failed/);
});

test("o número já postou depois? Só conta post deste número, em grupo, pego 1 min depois do preso e pronto há mais de 1 min", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T13:28:33.000Z") });
  const b = tabelaQueAnota({ data: [{ command_id: "cmd-2" }], error: null });
  assert.equal(await b.deps.postedSince(PRESA, new Date("2026-12-29T13:16:41.200Z")), true);
  assert.deepEqual(b.calls, [
    ["from", "engine_commands"],
    ["select", "command_id"],
    ["eq", "tenant_id", "loja-1"],
    ["eq", "instance_id", "n-1"],
    ["in", "type", ["send_media"]],
    ["eq", "status", "done"],
    ["like", "payload->>jid", "%@g.us"],
    ["gt", "claimed_at", "2026-12-29T13:17:41.200Z"],
    ["lt", "completed_at", "2026-12-29T13:27:33.000Z"],
    ["limit", 1],
  ]);
  assert.equal(await tabelaQueAnota({ data: [], error: null }).deps.postedSince(PRESA, new Date(0)), false);
});

test("o número já postou depois? Para um post de texto, qualquer post serve", async () => {
  const b = tabelaQueAnota({ data: [], error: null });
  await b.deps.postedSince({ ...PRESA, type: "send_message" }, new Date(0));
  assert.deepEqual(b.calls.find((c) => c[0] === "in"), ["in", "type", ["send_message", "send_media", "send_poll"]]);
});

test("o número já postou depois? Banco fora não é resposta: lança, e o post fecha como sem confirmação", async () => {
  const b = tabelaQueAnota({ data: null, error: { message: "fetch failed" } });
  await assert.rejects(b.deps.postedSince(PRESA, new Date(0)), /postedSince: fetch failed/);
});
