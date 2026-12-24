import assert from "node:assert/strict";
import { test } from "node:test";

import type { Conversoes } from "@/lib/jornada/conversoes/config";
import type { Resumo } from "@/lib/jornada/conversoes/enviar";

import { criarTarefaConversoes, type DepsDasConversoes } from "./conversoes";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = new Date("2026-12-24T12:00:00Z");
const LIGADA: Conversoes = { yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: null, google: { account_id: "1234567890", contato_bom: "11", venda: "22" } };

function mundo(o: { conversoes?: Conversoes | null; selos?: Record<"meta" | "google", string | null>; resumo?: Partial<Resumo>; daConta?: boolean; resta?: boolean; escolha?: { conversoes: unknown; em: string } | null } = {}) {
  const chamadas: [string, ...unknown[]][] = [];
  const deps: DepsDasConversoes = {
    conversoes: async () => (o.conversoes === undefined ? LIGADA : o.conversoes),
    semBling: async () => true,
    resta: async () => o.resta ?? false,
    escolha: async () => o.escolha ?? null,
    espelhar: async () => void chamadas.push(["espelhar"]),
    colher: async (_t, p) => { chamadas.push(["colher", p.plataformas.join(), p.desde.toISOString()]); return []; },
    selos: async () => o.selos ?? { meta: "m1", google: "g1" },
    esvaziar: async (_t, p) => { chamadas.push(["esvaziar", [...p.plataformas], ...(p.desligada ? [p.conversoes] : [])]); return { enviadas: 2, pulados: 0, falhas: 0, paradas: {}, usadas: new Set(), semDestino: false, ...o.resumo }; },
    conferir: async () => ({ recusadas: 0, daConta: o.daConta ?? false }),
    avisar: async (_t, p) => void chamadas.push(["avisar", p]),
    apagarAviso: async (_t, p) => void chamadas.push(["apagar", p]),
  };
  const rodar = async (estado: Record<string, unknown> = {}) => {
    let guardado = estado;
    const r = await criarTarefaConversoes(deps).rodar({
      tenantId: LOJA, agora: AGORA, cursor: null, estado, acabou: () => false, avancar: async (_c, novo) => { guardado = novo ?? guardado; },
    });
    return { r, estado: guardado };
  };
  return { chamadas, rodar };
}

test("loja sem conversions: nada é posto na fila, nada sai, nada é gravado", async () => {
  const m = mundo({ conversoes: null });
  assert.deepEqual(await m.rodar(), { r: { feitas: 0, aviso: null }, estado: {} });
  assert.deepEqual(m.chamadas, []);
});

const DESDE = { meta: "2026-12-23T00:00:00.000Z", google: "2026-12-23T00:00:00.000Z" };
const semColher = (c: [string, ...unknown[]][]) => c.filter((x) => x[0] !== "colher" && x[0] !== "espelhar");

test("cada plataforma começa quando a loja a liga, e olha até 7 dias atrás", async () => {
  const m = mundo();
  assert.deepEqual((await m.rodar()).estado, { desde: { meta: AGORA.toISOString(), google: AGORA.toISOString() }, ultima: LIGADA });
  m.chamadas.length = 0;
  await m.rodar({ desde: { meta: "2026-11-01T00:00:00.000Z" } });
  assert.deepEqual(m.chamadas.filter((c) => c[0] === "colher"), [["colher", "meta", "2026-12-17T12:00:00.000Z"], ["colher", "google", AGORA.toISOString()]]);
});

test("desligou: o aviso sai do sino e o começo é esquecido", async () => {
  const m = mundo({ conversoes: null });
  assert.deepEqual((await m.rodar({ desde: DESDE, paradas: { meta: { selo: "m1", ate: "2026-12-24T18:00:00.000Z" } } })).estado, {});
  assert.deepEqual(m.chamadas, [["apagar", "meta"]]);
});

test("desligou com algo na fila: ela termina com a última escolha da loja, sem pôr nada novo, e só depois esquece", async () => {
  const m = mundo({ conversoes: null, resta: true });
  const { r, estado } = await m.rodar({ desde: DESDE, ultima: LIGADA });
  assert.deepEqual([r, estado], [{ feitas: 2, aviso: null }, { ultima: LIGADA, desligou: AGORA.toISOString() }]);
  assert.deepEqual(m.chamadas, [["colher", "", AGORA.toISOString()], ["esvaziar", ["meta", "google"], LIGADA], ["espelhar"]]);
  // Fila vazia: acompanha por 7 dias, e só o que é da fila; depois esquece.
  assert.deepEqual((await mundo({ conversoes: null }).rodar(estado)).estado, estado);
  assert.deepEqual((await mundo({ conversoes: null }).rodar({ ...estado, desligou: "2026-12-17T11:00:00.000Z" })).estado, {});
  // Sem escolha guardada em lugar nenhum: na dúvida, a Yampi já avisou.
  const n = mundo({ conversoes: null, resta: true });
  assert.deepEqual((await n.rodar()).estado, {});
  assert.deepEqual(n.chamadas[1], ["esvaziar", ["meta", "google"], { yampi_ja_avisa: { meta: true, google: true }, meta_campaign_id: null, google: null }]);
});

test("sem conta do Google escolhida, a conversão do chat no Google ainda sai", async () => {
  const m = mundo({ conversoes: { ...LIGADA, google: null } });
  await m.rodar({ desde: DESDE });
  assert.deepEqual(m.chamadas.filter((c) => c[0] === "colher").map((c) => c[1]), ["meta"]);
  assert.deepEqual(semColher(m.chamadas), [["esvaziar", ["meta", "google"]]]);
});

test("recusado o código do pixel do chat, e não o da loja: o aviso não pisca no sino a cada rodada", async () => {
  const caiu = mundo({ resumo: { paradas: { meta: { tipo: "credencial", selo: "do-chat" } }, usadas: new Set(["meta"]) } });
  const { estado } = await caiu.rodar({ desde: DESDE });
  assert.deepEqual(estado.paradas, { meta: { selo: "do-chat", ate: "2026-12-24T18:00:00.000Z", outro: true } });
  const seguinte = mundo({ resumo: { usadas: new Set(["meta"]) } });
  assert.deepEqual((await seguinte.rodar(estado)).estado.paradas, estado.paradas);
  assert.deepEqual(semColher(seguinte.chamadas), [["esvaziar", ["meta", "google"]]]);
  const passou = { ...estado, paradas: { meta: { selo: "do-chat", ate: "2026-12-24T17:45:00.000Z", outro: true } } };
  assert.equal((await mundo({ resumo: { usadas: new Set(["meta"]) } }).rodar(passou)).estado.paradas, undefined);
});

test("a conta escolhida não serve: a loja lê o aviso", async () => {
  assert.match((await mundo({ daConta: true }).rodar()).r.aviso ?? "", /confira a conta/);
  assert.match((await mundo({ resumo: { semDestino: true } }).rodar()).r.aviso ?? "", /confira a conta/);
});

test("código recusado: avisa uma vez, para só aquela plataforma, e volta sozinha quando a loja troca o código", async () => {
  const caiu = mundo({ resumo: { paradas: { meta: { tipo: "credencial", selo: "m1" } } } });
  const { r, estado } = await caiu.rodar({ desde: DESDE });
  assert.match(r.aviso ?? "", /Meta/);
  assert.deepEqual(estado.paradas, { meta: { selo: "m1", ate: "2026-12-24T18:00:00.000Z" } });
  assert.deepEqual(caiu.chamadas.filter((c) => c[0] === "avisar"), [["avisar", "meta"]]);

  const parada = mundo();
  assert.match((await parada.rodar(estado)).r.aviso ?? "", /Meta/);
  assert.deepEqual(semColher(parada.chamadas), [["esvaziar", ["google"]]]);

  const outroRuim = mundo({ selos: { meta: "m2", google: "g1" }, resumo: { paradas: { meta: { tipo: "credencial", selo: "m2" } } } });
  await outroRuim.rodar(estado);
  assert.deepEqual(semColher(outroRuim.chamadas), [["esvaziar", ["meta", "google"]]]);

  const trocou = mundo({ selos: { meta: "m2", google: "g1" }, resumo: { usadas: new Set(["meta"]) } });
  const depois = await trocou.rodar(estado);
  assert.deepEqual(semColher(trocou.chamadas), [["esvaziar", ["meta", "google"]], ["apagar", "meta"]]);
  assert.deepEqual([depois.r.aviso, depois.estado.paradas], [null, undefined]);
});

test("ligada e desligada antes da primeira rodada: vale a escolha guardada ao ligar, por 7 dias", async () => {
  const m = mundo({ conversoes: null, resta: true, escolha: { conversoes: LIGADA, em: "2026-12-24T11:58:00.000Z" } });
  const { estado } = await m.rodar();
  assert.deepEqual(m.chamadas[1], ["esvaziar", ["meta", "google"], LIGADA]);
  assert.deepEqual(estado, { ultima: LIGADA, desligou: AGORA.toISOString() });
  // Trocou de ideia e desligou antes da rodada seguinte: a mais nova.
  const outra = { ...LIGADA, yampi_ja_avisa: { meta: true, google: false } };
  const n = mundo({ conversoes: null, resta: true, escolha: { conversoes: outra, em: "2026-12-24T11:58:00.000Z" } });
  await n.rodar({ desde: DESDE, ultima: LIGADA });
  assert.deepEqual(n.chamadas[1], ["esvaziar", ["meta", "google"], outra]);
  // Velha, com a loja já esquecida: não a acorda.
  const velha = mundo({ conversoes: null, escolha: { conversoes: LIGADA, em: "2026-12-16T12:00:00.000Z" } });
  assert.deepEqual((await velha.rodar()).estado, {});
  assert.deepEqual(velha.chamadas, []);
});
