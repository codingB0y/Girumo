import assert from "node:assert/strict";
import { test } from "node:test";

import type { AvisoAoAdmin } from "@/lib/stores/encerramentos";

import type { Exclusao } from "./apagar-loja";
import { somarDias } from "./prazo";
import { apagarSemToque, type DEPS } from "./rotina";

const AGORA = new Date("2026-12-25T12:37:00.000Z");
const saiu = (faltaram: string[] = []): Exclusao => ({ ok: true, linhas: 1, arquivos: 0, logins: 0, faltaram });
const naoSaiu = (faltaram: string[] = [], mensagem = "Zernio fora."): Exclusao => ({ ok: false, motivo: "falhou", mensagem, faltaram });
const parada = { id: "r", automatica: false, comecou: AGORA, terminou: null, linhas: {}, arquivos: 0, bytes: 0, logins: 0, acessos: 0 };
const calar = (t: import("node:test").TestContext) => t.mock.method(console, "warn", () => {});
const encerrada = (id: string, dias: number, suspensa = false) => ({ id, nome: id, suspensa, encerradaEm: somarDias(AGORA, -dias) });

function bancada(trocas: Partial<typeof DEPS> = {}) {
  const apagadas: string[] = [];
  const sino: AvisoAoAdmin[] = [];
  /** As que já saíram do banco. */
  const fora = new Set<string>();
  const deps = {
    chaveLigada: async () => true,
    apagarAcessos: async () => 0,
    paradas: async () => [],
    encerradas: async (limite: Date) => [encerrada("suspensa", 200, true), encerrada("vencida", 95), encerrada("no-ponto", 87), encerrada("quase", 86)].filter((l) => l.encerradaEm <= limite),
    apagar: async (id: string): Promise<Exclusao> => {
      apagadas.push(id);
      return saiu();
    },
    gravar: async (avisos: AvisoAoAdmin[]) => {
      if (avisos.some((a) => a.tenant_id && fora.has(a.tenant_id))) throw new Error("admin_alerts: violates foreign key constraint");
      return sino.push(...avisos);
    },
    relogio: () => 0,
    ...trocas,
  } satisfies typeof DEPS;
  return { apagadas, sino, fora, rodar: (quando = AGORA) => apagarSemToque(quando, deps) };
}

test("chave desligada: nem olha o que há para apagar", async () => {
  const proibido = async () => assert.fail("não devia ter lido nem apagado");
  assert.equal(await bancada({ chaveLigada: async () => false, apagarAcessos: proibido, paradas: proibido, encerradas: proibido, apagar: proibido }).rodar(), null);
});

test("a chave não foi lida: o erro sobe, e nada sai", async () => {
  const b = bancada({ chaveLigada: async () => { throw new Error("store_deletion_settings: fora"); } });
  await assert.rejects(b.rodar(), /store_deletion_settings: fora/);
  assert.deepEqual([b.apagadas, b.sino], [[], []]);
});

test("chave desligada no meio da rodada: a próxima loja fica, e isso não é falha nem falta de tempo", async () => {
  let agora = 0;
  const b = bancada({ chaveLigada: async () => b.apagadas.length === 0, relogio: () => (agora += 100_000) });
  assert.deepEqual(await b.rodar(), { lojas: 1, ficaram: 0, acessos: 0 });
  assert.deepEqual([b.apagadas, b.sino], [["vencida"], []]);
});

test("chave ligada: sai a que o dono encerrou há 87 dias ou mais; a suspensa e a de 86 dias ficam", async () => {
  const b = bancada({ apagarAcessos: async () => 2 });
  assert.deepEqual(await b.rodar(), { lojas: 2, ficaram: 0, acessos: 2 });
  assert.deepEqual(b.apagadas, ["vencida", "no-ponto"]);
  assert.deepEqual(b.sino, []);
});

test("a que não saiu toca com o motivo e com a loja, uma vez por semana; outro motivo toca na hora", async (t) => {
  calar(t);
  let mensagem = "Esta loja ainda tem uma assinatura no Stripe.";
  const b = bancada({ apagar: async (id) => (id === "vencida" ? naoSaiu([], mensagem) : saiu()) });
  assert.deepEqual(await b.rodar(), { lojas: 1, ficaram: 1, acessos: 0 });
  assert.deepEqual(b.sino.map((a) => [a.tenant_id, a.title, a.message]), [["vencida", "A rotina não conseguiu apagar uma loja", "Loja vencida. Esta loja ainda tem uma assinatura no Stripe."]]);
  const codigos = () => new Set(b.sino.map((a) => a.id)).size;
  await b.rodar(somarDias(AGORA, 1));
  assert.equal(codigos(), 1);
  mensagem = "Esta loja foi reativada enquanto eu a desligava.";
  await b.rodar(somarDias(AGORA, 1));
  assert.equal(codigos(), 2);
  await b.rodar(somarDias(AGORA, 8));
  assert.equal(codigos(), 3);
});

test("um parceiro não respondeu, e ninguém está olhando a tela: o sino diz qual, tenha a loja saído ou não", async (t) => {
  calar(t);
  const deHoje: Record<string, Exclusao> = { vencida: saiu(["a Yampi", "o domínio na Vercel"]), "no-ponto": naoSaiu(["o Bling"]) };
  const b = bancada({ apagar: async (id) => deHoje[id] });
  assert.deepEqual(await b.rodar(), { lojas: 1, ficaram: 1, acessos: 0 });
  assert.deepEqual(b.sino.map((a) => [a.tenant_id, a.message]), [
    // A que saiu não existe mais no banco: o sino não pode apontar para ela.
    [null, "Loja vencida, já apagada. Não consegui desligar a Yampi nem o domínio na Vercel: confira por lá."],
    ["no-ponto", "Loja no-ponto. Zernio fora. Não consegui desligar o Bling: confira por lá."],
  ]);
  // Outro parceiro da mesma loja é outro aviso.
  deHoje["no-ponto"] = naoSaiu(["o Google Ads"]);
  await b.rodar();
  assert.equal(new Set(b.sino.map((a) => a.id)).size, 3);
});

test("outro toque a terminou enquanto a rotina chegava nela: não é falha, e só o parceiro que ficou vai para o sino", async () => {
  let faltaram: string[] = [];
  const b = bancada({ apagar: async () => ({ ok: false, motivo: "nao_existe", mensagem: "Loja não encontrada.", faltaram }) });
  assert.deepEqual([await b.rodar(), b.sino], [{ lojas: 0, ficaram: 0, acessos: 0 }, []]);
  faltaram = ["o Bling"];
  await b.rodar();
  assert.deepEqual([b.sino[0].tenant_id, b.sino[0].message], [null, "Loja vencida, já apagada. Não consegui desligar o Bling: confira por lá."]);
});

test("o sino não guardou o aviso: as outras lojas saem do mesmo jeito, o log diz qual parceiro, e o erro sobe no fim", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const b = bancada({ apagar: async (id) => (b.apagadas.push(id), saiu(id === "vencida" ? ["a Yampi"] : [])), gravar: async () => { throw new Error("admin_alerts: fora"); } });
  await assert.rejects(b.rodar(), /não guardou 1 aviso/);
  assert.deepEqual(b.apagadas, ["vencida", "no-ponto"]);
  assert.match(String(erros.mock.calls[0].arguments[0]), /Loja vencida, .*desligar a Yampi.*admin_alerts: fora/);
});

test("os registros de acesso vencidos não saíram: as lojas saem do mesmo jeito", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const b = bancada({ apagarAcessos: async () => { throw new Error("access_records: fora"); } });
  assert.deepEqual(await b.rodar(), { lojas: 2, ficaram: 0, acessos: 0 });
  assert.match(String(erros.mock.calls[0].arguments[0]), /access_records: fora/);
});

test("a exclusão que parou depois de a loja sair termina; a que ainda tem loja espera a vez dela", async (t) => {
  calar(t);
  const paradas = async () => [{ ...parada, loja: "ja-saiu-do-banco", nome: null }, { ...parada, loja: "ainda-esta", nome: "Loja Exemplo" }];
  const b = bancada({ encerradas: async () => [], paradas });
  assert.equal((await b.rodar())?.lojas, 1);
  assert.deepEqual(b.apagadas, ["ja-saiu-do-banco"]);

  // Não terminou de novo.
  const teimosa = bancada({ encerradas: async () => [], paradas, apagar: async () => naoSaiu() });
  teimosa.fora.add("ja-saiu-do-banco");
  await teimosa.rodar();
  assert.deepEqual(teimosa.sino.map((a) => [a.tenant_id, a.message]), [[null, "Loja ja-saiu-. Zernio fora."]]);
});

test("a loja saiu nesta rodada e a exclusão parou depois: o banco recusa o aviso que aponta para ela, e ele vai com o código", async (t) => {
  calar(t);
  const b = bancada({ apagar: async (id) => (b.fora.add(id), naoSaiu([], "store_deletions: fora.")) });
  assert.deepEqual(await b.rodar(), { lojas: 0, ficaram: 2, acessos: 0 });
  assert.deepEqual(b.sino.map((a) => [a.tenant_id, a.message]), [[null, "Loja vencida. store_deletions: fora."], [null, "Loja no-ponto. store_deletions: fora."]]);
});

test("a que falha não segura as outras", async (t) => {
  calar(t);
  const vistas: string[] = [];
  const apagar = async (id: string): Promise<Exclusao> => {
    vistas.push(id);
    return id === "vencida" ? naoSaiu() : saiu();
  };
  assert.deepEqual(await bancada({ apagar }).rodar(), { lojas: 1, ficaram: 1, acessos: 0 });
  assert.deepEqual(vistas, ["vencida", "no-ponto"]);
});

test("passado o tempo, as próximas ficam para a outra manhã, e o sino diz quantas uma vez por semana", async () => {
  let agora = 0;
  const lenta = (...dias: number[]) => bancada({ encerradas: async () => dias.map((d) => encerrada(`de-${d}-dias`, d)), relogio: () => (agora += 100_000) });
  const b = lenta(95, 94, 93);
  assert.deepEqual(await b.rodar(), { lojas: 1, ficaram: 2, acessos: 0 });
  assert.deepEqual(b.apagadas, ["de-95-dias"]);
  assert.deepEqual(b.sino.map((a) => [a.tenant_id, a.title, a.message]), [
    [null, "A rotina não teve tempo para todas as lojas", "2 lojas ficaram para a próxima manhã. Para não esperar, apague em Encerramentos, no menu."],
  ]);
  const codigos = () => new Set(b.sino.map((a) => a.id)).size;
  await b.rodar(somarDias(AGORA, 1));
  assert.equal(codigos(), 1);
  await b.rodar(somarDias(AGORA, 8));
  assert.equal(codigos(), 2);

  const duas = lenta(95, 94);
  await duas.rodar();
  assert.match(duas.sino[0].message, /^1 loja ficou para a próxima manhã\./);
});
