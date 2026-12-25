import assert from "node:assert/strict";
import test from "node:test";

import { encerramentosEmail } from "@/lib/email/templates";
import type { AvisoAoAdmin, LojaEncerrada } from "@/lib/stores/encerramentos";

import { avisarPrazos } from "./avisar";
import { somarDias } from "./prazo";

const AGORA = new Date("2026-12-25T12:37:00.000Z");
const loja = (n: number, encerradaHaDias: number, suspensa = false): LojaEncerrada => ({
  id: `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`,
  nome: `Loja Exemplo ${n}`,
  suspensa,
  encerradaEm: somarDias(AGORA, -encerradaHaDias),
});

/** O banco de mentira guarda pelo código, como a chave primária: o repetido não conta. */
function bancada(lojas: LojaEncerrada[], email: () => Promise<boolean> = async () => true) {
  const sino = new Map<string, AvisoAoAdmin>();
  const emails: [number, number][] = [];
  const limites: Date[] = [];
  return {
    sino, emails, limites,
    deps: {
      lojas: async (limite: Date) => {
        limites.push(limite);
        return lojas.filter((l) => l.encerradaEm <= limite);
      },
      gravar: async (avisos: AvisoAoAdmin[]) => {
        const novos = avisos.filter((a) => !sino.has(a.id));
        for (const a of novos) sino.set(a.id, a);
        return novos.length;
      },
      email: async (vencidas: number, aVencer: number) => {
        emails.push([vencidas, aVencer]);
        return email();
      },
    },
  };
}

test("avisa de quem venceu e de quem vence em até 30 dias, e deixa o resto quieto", async () => {
  const b = bancada([loja(1, 95), loja(2, 60, true), loja(3, 59)]);
  assert.deepEqual(await avisarPrazos(AGORA, b.deps), { vencidas: 1, aVencer: 1, avisosNovos: 2, email: true });
  assert.equal(b.limites[0].toISOString(), somarDias(AGORA, -60).toISOString());

  const [vencida, aVencer] = [...b.sino.values()];
  assert.deepEqual([vencida.tenant_id, vencida.severity], [loja(1, 95).id, "critical"]);
  assert.equal(vencida.title, "Loja encerrada: passou do prazo de apagar os dados");
  assert.equal(vencida.message, "A política de privacidade promete apagar até 20/12/2026. Confira e apague em Encerramentos, no menu.");
  assert.deepEqual([aVencer.tenant_id, aVencer.severity], [loja(2, 60).id, "warning"]);
  // A suspensa pode voltar: o aviso lembra disso.
  assert.equal(aVencer.title, "Loja suspensa: está chegando a hora de apagar os dados");
  assert.match(aVencer.message, /até 24\/01\/2027\..*, ou reative a loja\.$/);
  assert.match(vencida.id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  // O sino guarda o texto para sempre; o nome da loja a tela busca pelo código, enquanto ela existir.
  assert.doesNotMatch(JSON.stringify([...b.sino.values()]), /Loja Exemplo/);
});

test("rodar de novo no mesmo dia não repete o aviso nem o e-mail; na outra semana, repete", async () => {
  const b = bancada([loja(1, 91)]);
  await avisarPrazos(AGORA, b.deps);
  assert.deepEqual(await avisarPrazos(somarDias(AGORA, 1), b.deps), { vencidas: 1, aVencer: 0, avisosNovos: 0, email: false });
  assert.equal(b.emails.length, 1);
  assert.equal((await avisarPrazos(somarDias(AGORA, 7), b.deps)).avisosNovos, 1);
  assert.equal(b.emails.length, 2);
});

test("a loja que vence entre uma rodada e outra ganha um aviso novo na hora", async () => {
  const b = bancada([loja(1, 89)]);
  assert.equal((await avisarPrazos(AGORA, b.deps)).aVencer, 1);
  assert.deepEqual(await avisarPrazos(somarDias(AGORA, 1), b.deps), { vencidas: 1, aVencer: 0, avisosNovos: 1, email: true });
});

test("o e-mail que falha não derruba o aviso", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const b = bancada([loja(1, 91)], async () => {
    throw new Error("RESEND_API_KEY não configurada.");
  });
  assert.deepEqual(await avisarPrazos(AGORA, b.deps), { vencidas: 1, aVencer: 0, avisosNovos: 1, email: false });
  assert.equal(erros.mock.callCount(), 1);
});

test("sem loja na janela, não sai e-mail", async () => {
  const b = bancada([loja(1, 10)]);
  assert.deepEqual(await avisarPrazos(AGORA, b.deps), { vencidas: 0, aVencer: 0, avisosNovos: 0, email: false });
  assert.equal(b.emails.length, 0);
});

test("o e-mail diz só a quantidade e leva à tela", () => {
  const { subject, html } = encerramentosEmail(1, 2, "https://app.girumo.test");
  assert.equal(subject, "Dados de loja encerrada passaram do prazo");
  assert.match(html, /1 loja encerrada já passou do prazo de 90 dias e 2 lojas encerradas chegam ao prazo nos próximos 30 dias\./);
  assert.match(html, /href="https:\/\/app\.girumo\.test\/admin\/encerramentos"/);
  assert.match(encerramentosEmail(0, 1, "").html, /\s1 loja encerrada chega ao prazo nos próximos 30 dias\./);
});
