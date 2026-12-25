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
function bancada(lojas: LojaEncerrada[], { email = async () => {}, comPlano = [] as string[] } = {}) {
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
      temPlano: async (id: string) => comPlano.includes(id),
      gravar: async (avisos: AvisoAoAdmin[]) => {
        const antes = sino.size;
        for (const a of avisos) if (!sino.has(a.id)) sino.set(a.id, a);
        return sino.size - antes;
      },
      email: async (vencidas: number, aVencer: number) => {
        emails.push([vencidas, aVencer]);
        await email();
      },
    },
  };
}

test("avisa de quem venceu e de quem vence em até 30 dias, e deixa o resto quieto", async () => {
  const b = bancada([loja(1, 95), loja(2, 60, true), loja(3, 59)]);
  assert.deepEqual(await avisarPrazos(AGORA, b.deps), { vencidas: 1, aVencer: 1, comPlano: 0, avisosNovos: 2, email: true });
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
  assert.deepEqual(await avisarPrazos(somarDias(AGORA, 1), b.deps), { vencidas: 1, aVencer: 0, comPlano: 0, avisosNovos: 0, email: false });
  assert.equal(b.emails.length, 1);
  assert.equal((await avisarPrazos(somarDias(AGORA, 7), b.deps)).avisosNovos, 1);
  assert.equal(b.emails.length, 2);
});

test("a loja que vence ganha um aviso novo na hora, mesmo já avisada em toda semana de antes", async () => {
  const b = bancada([loja(1, 60)]);
  for (let dia = 0; dia < 30; dia += 1) assert.equal((await avisarPrazos(somarDias(AGORA, dia), b.deps)).aVencer, 1);
  assert.equal(b.sino.size, 5);
  assert.deepEqual(await avisarPrazos(somarDias(AGORA, 30), b.deps), { vencidas: 1, aVencer: 0, comPlano: 0, avisosNovos: 1, email: true });
});

test("duas lojas no mesmo instante são dois avisos, e a reativada que encerra de novo ganha outro", async () => {
  const b = bancada([loja(1, 95), loja(2, 95)]);
  assert.equal((await avisarPrazos(AGORA, b.deps)).avisosNovos, 2);
  const deNovo = { ...b.deps, lojas: async () => [loja(1, 94)] };
  assert.equal((await avisarPrazos(AGORA, deNovo)).avisosNovos, 1);
});

test("o dia do prazo é o de Brasília", async () => {
  const b = bancada([{ ...loja(1, 95), encerradaEm: new Date("2026-09-26T01:30:00.000Z") }]);
  await avisarPrazos(AGORA, b.deps);
  assert.match([...b.sino.values()][0].message, /até 24\/12\/2026\./);
});

test("a encerrada que voltou a assinar pede para reativar, e não entra na conta do que é para apagar", async () => {
  const b = bancada([loja(1, 95, true)], { comPlano: [loja(1, 95).id] });
  assert.deepEqual(await avisarPrazos(AGORA, b.deps), { vencidas: 0, aVencer: 0, comPlano: 1, avisosNovos: 1, email: false });
  const [aviso] = [...b.sino.values()];
  assert.deepEqual([aviso.severity, aviso.title], ["warning", "Loja suspensa está com um plano valendo"]);
  assert.equal(aviso.message, "Se ela voltou, reative a loja. Se é para apagar os dados, revogue o plano na página dela, ou cancele a assinatura no Stripe.");
  assert.equal(b.emails.length, 0);

  // Perdeu o plano de novo: volta ao aviso do prazo no mesmo dia.
  const semPlano = { ...b.deps, temPlano: async () => false };
  assert.deepEqual(await avisarPrazos(AGORA, semPlano), { vencidas: 1, aVencer: 0, comPlano: 0, avisosNovos: 1, email: true });
});

test("o e-mail que falha não derruba o aviso", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const b = bancada([loja(1, 91)], {
    email: async () => {
      throw new Error("RESEND_API_KEY não configurada.");
    },
  });
  assert.deepEqual(await avisarPrazos(AGORA, b.deps), { vencidas: 1, aVencer: 0, comPlano: 0, avisosNovos: 1, email: false });
  assert.equal(erros.mock.callCount(), 1);
});

test("sem loja na janela, não sai e-mail", async () => {
  const b = bancada([loja(1, 10)]);
  assert.deepEqual(await avisarPrazos(AGORA, b.deps), { vencidas: 0, aVencer: 0, comPlano: 0, avisosNovos: 0, email: false });
  assert.equal(b.emails.length, 0);
});

test("o e-mail diz só a quantidade e leva à tela", () => {
  const { subject, html } = encerramentosEmail(1, 2, "https://app.girumo.test");
  assert.equal(subject, "Dados de loja encerrada passaram do prazo");
  assert.match(html, /1 loja encerrada já passou do prazo de 90 dias e 2 lojas encerradas chegam ao prazo nos próximos 30 dias\./);
  assert.match(html, /href="https:\/\/app\.girumo\.test\/admin\/encerramentos"/);
  assert.match(encerramentosEmail(0, 1, "").html, /\s1 loja encerrada chega ao prazo nos próximos 30 dias\./);
});
