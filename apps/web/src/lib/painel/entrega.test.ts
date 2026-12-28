import assert from "node:assert/strict";
import { test } from "node:test";

import type { DispatchView } from "@/lib/campaigns/dispatch-view";
import type { ItemDoDia } from "./campanha-visao";
import type { EntregaBruta } from "@/lib/stores/broadcast-deliveries";
import {
  aindaSaindo,
  entregaDoComando,
  estadoDaEntrega,
  itemAoVivo,
  postDaTabela,
  resumoDaEntrega,
  saiuSemTodos,
  type EntregaNoGrupo,
  type ResumoDaEntrega,
} from "./entrega";

// qua 23/09/2026 14:10 em Brasília (UTC-3).
const agora = new Date("2026-09-23T17:10:00Z");
const br = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`).toISOString();

test("o status do comando vira o estado que a tela mostra; desconhecido fica de fora", () => {
  assert.equal(estadoDaEntrega("done"), "entregue");
  assert.equal(estadoDaEntrega("processing"), "postando");
  assert.equal(estadoDaEntrega("queued"), "na_fila");
  assert.equal(estadoDaEntrega("failed"), "falhou");
  assert.equal(estadoDaEntrega("canceled"), "cancelado");
  assert.equal(estadoDaEntrega("algo-novo"), null);
});

test("o resumo conta cada estado e diz se ainda tem grupo esperando", () => {
  const g = (estado: EntregaNoGrupo["estado"], i: number): EntregaNoGrupo => ({ grupo: `${i}@g.us`, estado, quando: null });
  const grupos = [
    ...Array.from({ length: 27 }, (_, i) => g("entregue", i)),
    g("postando", 27),
    ...Array.from({ length: 12 }, (_, i) => g("na_fila", 28 + i)),
    g("falhou", 40),
  ];
  const resumo = resumoDaEntrega(grupos);
  assert.deepEqual(resumo, { entregues: 27, postando: 1, naFila: 12, falharam: 1, semConfirmacao: 0, cancelados: 0, foraDoTeto: 0, total: 41 });
  assert.equal(aindaSaindo(resumo), true);
  assert.equal(aindaSaindo(resumoDaEntrega([g("entregue", 1), g("falhou", 2), g("cancelado", 3)])), false);
});

test("a marca de fora do teto só vale para comando cancelado", () => {
  assert.equal(estadoDaEntrega("canceled", { foraDoTeto: true }), "fora_do_teto");
  assert.equal(estadoDaEntrega("canceled", { foraDoTeto: false }), "cancelado");
  assert.equal(estadoDaEntrega("done", { foraDoTeto: true }), "entregue");
});

test("o resumo conta os de fora do teto à parte dos cancelados", () => {
  const g = (estado: EntregaNoGrupo["estado"], i: number): EntregaNoGrupo => ({ grupo: `${i}@g.us`, estado, quando: null });
  const resumo = resumoDaEntrega([g("entregue", 0), g("fora_do_teto", 1), g("fora_do_teto", 2), g("cancelado", 3)]);
  assert.deepEqual(resumo, { entregues: 1, postando: 0, naFila: 0, falharam: 0, semConfirmacao: 0, cancelados: 1, foraDoTeto: 2, total: 4 });
  assert.equal(aindaSaindo(resumo), false);
});

test("a marca de sem confirmação só vale para comando que falhou, e conta à parte", () => {
  assert.equal(estadoDaEntrega("failed", { semConfirmacao: true }), "sem_confirmacao");
  // O envio pode confirmar depois de o lease vencer: o comando vira `done` com a marca, e chegou.
  assert.equal(estadoDaEntrega("done", { semConfirmacao: true }), "entregue");
  assert.equal(entregaDoComando(comando({ sem: "true", status: "failed" }))?.estado, "sem_confirmacao");
  assert.equal(entregaDoComando(comando({ sem: null, status: "failed" }))?.estado, "falhou");

  const g = (estado: EntregaNoGrupo["estado"], i: number): EntregaNoGrupo => ({ grupo: `${i}@g.us`, estado, quando: null });
  const resumo = resumoDaEntrega([g("entregue", 0), g("sem_confirmacao", 1), g("falhou", 2)]);
  assert.deepEqual(resumo, { entregues: 1, postando: 0, naFila: 0, falharam: 1, semConfirmacao: 1, cancelados: 0, foraDoTeto: 0, total: 3 });
  assert.equal(aindaSaindo(resumo), false);
});

const comando = (extra: Partial<EntregaBruta>): EntregaBruta => ({
  jid: "g1@g.us",
  fora: null,
  sem: null,
  todos: null,
  status: "done",
  completed_at: "2026-11-11T17:08:30Z",
  failed_at: null,
  ...extra,
});

test("o comando vira a linha da tabela; status desconhecido ou sem grupo fica de fora", () => {
  assert.deepEqual(entregaDoComando(comando({})), { grupo: "g1@g.us", estado: "entregue", quando: "2026-11-11T17:08:30Z" });
  assert.deepEqual(entregaDoComando(comando({ status: "failed", completed_at: null, failed_at: "2026-11-11T17:09:00Z" })), {
    grupo: "g1@g.us",
    estado: "falhou",
    quando: "2026-11-11T17:09:00Z",
  });
  assert.equal(entregaDoComando(comando({ fora: "true", status: "canceled", completed_at: null }))?.estado, "fora_do_teto");
  assert.equal(entregaDoComando(comando({ status: "algo-novo" })), null);
  assert.equal(entregaDoComando(comando({ jid: null })), null);
});

test("o comando de que o anti-ban tirou o @todos chega marcado; o post avisa se algum grupo tem a marca", () => {
  const cortado = entregaDoComando(comando({ todos: "true" }));
  assert.equal(cortado?.semTodos, true);
  // Mutante: ler qualquer valor como corte marcaria post que saiu com @todos.
  assert.equal("semTodos" in (entregaDoComando(comando({ todos: null })) ?? {}), false);
  assert.equal("semTodos" in (entregaDoComando(comando({ todos: "false" })) ?? {}), false);

  const g = (semTodos: boolean, i: number): EntregaNoGrupo => ({ grupo: `${i}@g.us`, estado: "entregue", quando: null, ...(semTodos ? { semTodos: true } : {}) });
  // A marca só entra no claim: grupo ainda na fila não a tem, e um cortado já basta.
  assert.equal(saiuSemTodos([g(true, 0), { grupo: "1@g.us", estado: "na_fila", quando: null }]), true);
  assert.equal(saiuSemTodos([g(false, 0), g(false, 1)]), false);
  assert.equal(saiuSemTodos([]), false);
});

function post(extra: Partial<DispatchView>): DispatchView {
  return {
    id: "p",
    campaignId: "c",
    campaignSlug: "vip",
    type: "text",
    body: "Post",
    groupIds: [],
    mentionAll: false,
    recurrence: "none",
    status: "sent",
    sent: 0,
    total: 0,
    createdAt: br("2026-09-23", "06:00"),
    ...extra,
  };
}

test("a tabela acompanha o post que está saindo; sem isso, o último que saiu hoje", () => {
  const novidades = post({ id: "novidades", status: "sent", dispatchedAt: br("2026-09-23", "06:30") });
  const almoco = post({ id: "almoco", status: "failed", dispatchedAt: br("2026-09-23", "12:00") });
  const ontem = post({ id: "ontem", status: "sent", dispatchedAt: br("2026-09-22", "18:00") });
  const saindo = post({ id: "reposicao", status: "running", runningSince: br("2026-09-23", "14:08") });
  const agendado = post({ id: "amanha", status: "scheduled", scheduledAt: br("2026-09-24", "06:30") });

  assert.equal(postDaTabela([novidades, saindo, almoco, ontem], agora)?.id, "reposicao");
  assert.equal(postDaTabela([novidades, almoco, ontem, agendado], agora)?.id, "almoco");
  assert.equal(postDaTabela([ontem, agendado], agora), null, "post de ontem e agendado não viram coluna");
});

const naFila: ItemDoDia = { id: "p", hora: "14:08", estado: "na_fila", texto: "Reposição", enviados: 0, total: 40, repete: "none" };
const resumo = (r: Partial<ResumoDaEntrega>): ResumoDaEntrega => {
  const base = { entregues: 0, postando: 0, naFila: 0, falharam: 0, semConfirmacao: 0, cancelados: 0, foraDoTeto: 0, ...r };
  return { ...base, total: base.entregues + base.postando + base.naFila + base.falharam + base.semConfirmacao + base.cancelados + base.foraDoTeto };
};

test("o post em curso passa a 'postando' assim que um grupo recebe, e conta ao vivo", () => {
  // A página abriu com o post ainda na fila; a entrega de agora já tem 27 entregues.
  assert.deepEqual(itemAoVivo(naFila, resumo({ entregues: 27, postando: 1, naFila: 12 })), {
    ...naFila,
    estado: "postando",
    enviados: 27,
    total: 40,
    restantes: 13,
  });
  assert.equal(itemAoVivo(naFila, resumo({ naFila: 40 })).estado, "na_fila", "ninguém recebeu ainda: continua na fila");
  assert.equal(itemAoVivo(naFila, resumo({ postando: 1, naFila: 39 })).estado, "postando", "o 1º grupo recebendo já é postando");
});

test("terminado, o post vira 'postado' ou 'falhou'; cancelado antes de sair fica como estava", () => {
  assert.equal(itemAoVivo(naFila, resumo({ entregues: 38, falharam: 2 })).estado, "postado");
  assert.equal(itemAoVivo(naFila, resumo({ falharam: 40 })).estado, "falhou");
  // Nenhum entregue e algum sem confirmação: pode ter chegado, então não é "falhou" (a regra do banco).
  assert.equal(itemAoVivo(naFila, resumo({ semConfirmacao: 40 })).estado, "sem_confirmacao");
  assert.equal(itemAoVivo(naFila, resumo({ falharam: 39, semConfirmacao: 1 })).estado, "sem_confirmacao");
  assert.equal(itemAoVivo(naFila, resumo({ entregues: 1, semConfirmacao: 39 })).estado, "postado");
  // Mutante: tratar a rodada cancelada como falha mostraria "Falhou · 0 de 40".
  assert.deepEqual(itemAoVivo(naFila, resumo({ cancelados: 40 })), naFila);
  assert.deepEqual(itemAoVivo(naFila, resumo({})), naFila, "sem comando nenhum, nada a sobrescrever");
});
