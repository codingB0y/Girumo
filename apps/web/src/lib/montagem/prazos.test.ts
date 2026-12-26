import assert from "node:assert/strict";
import { test } from "node:test";

import type { SetupOrder } from "@/lib/stores/setup-orders";

import { passarPelasMontagens, type DepsDosPrazos } from "./prazos";

/** A passada diária: quem é avisada, quem acaba, quem termina de voltar, e o que se repete quando algo falha. */

const AGORA = new Date("2026-12-26T12:00:00Z");
const emDias = (d: number) => new Date(AGORA.getTime() + d * 86_400_000).toISOString();
const ordem = (o: Partial<SetupOrder>): SetupOrder => ({
  id: "ordem-1", tenant_id: "loja-1", opened_by: "admin", opened_at: emDias(-25), expires_at: emDias(5), previous_subscription: null, previous_instagram_by_hand: false,
  previous_plan_features: null, warned_at: null, ok_by: null, ok_at: null, closed_at: null, closed_reason: null, settled_at: null, ended_notified_at: null, ...o,
});

function mundo(open: SetupOrder[], closed: SetupOrder[] = [], falha: { em?: string; semEmail?: boolean; okAntes?: boolean; foraDoAr?: SetupOrder[] } = {}) {
  const passos: string[] = [];
  const passo = (nome: string, o: { tenant_id: string | null }) => {
    if (falha.em === `${nome} ${o.tenant_id}`) throw new Error("banco fora");
    passos.push(`${nome} ${o.tenant_id}`);
  };
  const deps: DepsDosPrazos = {
    ler: async (avisarAte, desde) => {
      assert.deepEqual([avisarAte.toISOString(), desde.toISOString()], [emDias(5), emDias(-7)]);
      return { open, closed };
    },
    foraDoAr: async () => falha.foraDoAr ?? [],
    encerrar: async (tenant_id, motivo, o) => {
      if (falha.foraDoAr) return (passo(`encerra:${motivo}`, { tenant_id }), ordem({ tenant_id }));
      assert.deepEqual([motivo, o?.onlyExpired], ["sem_ok", true]);
      passo("encerra", { tenant_id });
      return falha.okAntes ? null : { ...open.find((x) => x.tenant_id === tenant_id)!, closed_at: AGORA.toISOString(), closed_reason: "sem_ok" };
    },
    desfazer: async (o) => passo("desfaz", o),
    carimbar: async (tenant_id, _id, coluna) => passo(coluna, { tenant_id }),
    avisarAdmin: async ([a]) => (passo(`sino:${a.title.includes("acabou") ? "fim" : "aviso"}`, a), 1),
    email: async (o, qual) => (passo(`email:${qual}`, o), !falha.semEmail),
  };
  return { passos, rodar: () => passarPelasMontagens(AGORA, deps) };
}

test("5 dias antes: sino, e-mail e carimbo, uma vez só", async () => {
  const m = mundo([ordem({ expires_at: emDias(4.5) }), ordem({ id: "o2", tenant_id: "loja-2", expires_at: emDias(1), warned_at: emDias(-3) })]);
  assert.deepEqual(await m.rodar(), { avisadas: 1, encerradas: 0, erros: 0 });
  assert.deepEqual(m.passos, ["sino:aviso loja-1", "email:aviso loja-1", "warned_at loja-1"]);
});

test("venceu sem ok: encerra e só então conta o fim, mesmo sem ter avisado antes", async () => {
  const m = mundo([ordem({ expires_at: emDias(-0.1) })]);
  assert.deepEqual(await m.rodar(), { avisadas: 0, encerradas: 1, erros: 0 });
  assert.deepEqual(m.passos, ["encerra loja-1", "sino:fim loja-1", "email:fim loja-1", "ended_notified_at loja-1"]);
});

test("o ok chegou primeiro: ninguém ouve que acabou", async () => {
  const m = mundo([ordem({ expires_at: emDias(-0.1) })], [], { okAntes: true });
  assert.deepEqual(await m.rodar(), { avisadas: 0, encerradas: 0, erros: 0 });
  assert.deepEqual(m.passos, ["encerra loja-1"]);
});

test("a que fechou e parou no meio termina hoje; a encerrada pelo admin não recebe e-mail do fim", async () => {
  const m = mundo([], [
    ordem({ closed_at: emDias(-1), closed_reason: "sem_ok" }),
    ordem({ id: "o2", tenant_id: "loja-2", closed_at: emDias(-1), closed_reason: "cancelada" }),
    ordem({ id: "o3", tenant_id: "loja-3", closed_at: emDias(-1), closed_reason: "sem_ok", settled_at: emDias(-1) }),
  ]);
  await m.rodar();
  assert.deepEqual(m.passos, [
    "desfaz loja-1", "sino:fim loja-1", "email:fim loja-1", "ended_notified_at loja-1", "desfaz loja-2", "sino:fim loja-3", "email:fim loja-3", "ended_notified_at loja-3",
  ]);
});

test("falha numa loja não segura as outras, e e-mail que não saiu fica para amanhã", async (t) => {
  t.mock.method(console, "error", () => {});
  const duas = [ordem({ expires_at: emDias(-1) }), ordem({ id: "o2", tenant_id: "loja-2", expires_at: emDias(-1) })];
  const m = mundo(duas, [], { em: "encerra loja-1" });
  assert.deepEqual(await m.rodar(), { avisadas: 0, encerradas: 1, erros: 1 });
  assert.ok(m.passos.includes("ended_notified_at loja-2"));

  const semEmail = mundo([ordem({})], [], { semEmail: true });
  assert.deepEqual(await semEmail.rodar(), { avisadas: 0, encerradas: 0, erros: 1 });
  assert.ok(!semEmail.passos.some((p) => p.startsWith("warned_at")));
});

test("loja fora do ar com montagem aberta: encerra como cancelada, sem e-mail nem aviso de prazo", async () => {
  const fora = ordem({ expires_at: emDias(3) });
  const m = mundo([fora], [], { foraDoAr: [fora] });
  assert.deepEqual(await m.rodar(), { avisadas: 0, encerradas: 1, erros: 0 });
  assert.deepEqual(m.passos, ["encerra:cancelada loja-1"]);
});
