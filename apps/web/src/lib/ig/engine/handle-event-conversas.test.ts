import assert from "node:assert/strict";
import { test } from "node:test";
import { RECIPES } from "@/lib/ig/flow/recipes";
import { ZernioError } from "@/lib/ig/transport/types";
import type { EventoZernio } from "@/lib/ig/webhook/events";
import type { RunRow } from "@/lib/stores/ig-runs";
import { ambiente, comentario, direct, T0 } from "./ambiente-falso";
import { tratarEvento } from "./handle-event";

// O índice das Conversas (spec §7.3/§7.4) e a pausa do robô (§6).

const semFluxo: EventoZernio = { ...direct, id: "e9", message: { ...direct.message, platformMessageId: "m-9", text: "bom dia" } };
const enviada: EventoZernio = { id: "e5", event: "message.sent", message: { platformMessageId: "m-out-1", platform: "instagram", text: "Oi, pode falar", sentAt: "2026-10-06T12:00:05Z" }, conversation: { id: "conv-1", participantId: "u1", participantUsername: "igortoled0" }, account: { accountId: "z1" }, timestamp: "2026-10-06T12:00:06Z" };
const pausada = { ig_user_id: "u1", bot_paused_until: "2026-10-06T18:00:00Z", status: "open" as const };

test("direct que casa fluxo: conversa Aberta, não lida +1 e um evento bot_message por envio, com o id da mensagem e sem texto", async () => {
  const a = ambiente();
  const d = await tratarEvento(direct, a.amb);
  assert.equal(d.kind, "handled");
  assert.equal(a.indice.toques.length, 1);
  assert.deepEqual(
    [a.indice.toques[0].status, a.indice.toques[0].direction, a.indice.toques[0].zernioConversationId, a.indice.toques[0].preview],
    ["open", "in", "conv-1", "quero"],
  );
  assert.equal(a.indice.linhas.get("u1")?.unread_count, 1);
  assert.equal(a.indice.eventos.length, 1);
  assert.deepEqual([a.indice.eventos[0].kind, a.indice.eventos[0].zernioMessageId, a.indice.eventos[0].runId, a.indice.eventos[0].detail], ["bot_message", "msg-falsa-1", "run-1", "invite"]);
  assert.equal(JSON.stringify(a.indice.eventos).includes("Oi"), false, "o evento não leva texto de mensagem");
});

test("direct sem fluxo: Aguardando você, não lida +1, nenhum evento do robô", async () => {
  const a = ambiente();
  assert.deepEqual(await tratarEvento(semFluxo, a.amb), { kind: "ignored", reason: "sem fluxo" });
  assert.equal(a.indice.toques[0].status, "waiting");
  assert.equal(a.indice.linhas.get("u1")?.unread_count, 1);
  assert.deepEqual(a.indice.eventos, []);
  assert.deepEqual(a.chamadas, []);
});

test("direct sem texto (só mídia) também entra no índice, com prévia vazia", async () => {
  const a = ambiente();
  const midia: EventoZernio = { ...semFluxo, message: { ...semFluxo.message, text: null } };
  assert.deepEqual(await tratarEvento(midia, a.amb), { kind: "ignored", reason: "evento sem gatilho" });
  assert.deepEqual([a.indice.toques[0].status, a.indice.toques[0].preview], ["waiting", null]);
});

test("message.sent atualiza prévia e direção sem somar não lida nem pausar o robô", async () => {
  const a = ambiente({ conversas: { inicial: { ig_user_id: "u1", unread_count: 2, last_direction: "in", last_preview: "oi", last_message_at: "2026-10-06T11:59:58Z", status: "waiting" } } });
  assert.deepEqual(await tratarEvento(enviada, a.amb), { kind: "ignored", reason: "enviada" });
  const c = a.indice.linhas.get("u1");
  assert.deepEqual([c?.last_direction, c?.last_preview, c?.unread_count, c?.status, c?.bot_paused_until], ["out", "Oi, pode falar", 2, "waiting", null]);
  assert.equal(a.indice.toques[0].status, null);
  assert.deepEqual(a.indice.eventos, []);
  assert.deepEqual(a.chamadas, []);
});

test("message.sent atrasado não desfaz a lista, e de conversa desconhecida não cria linha", async () => {
  const atrasado = ambiente({ conversas: { inicial: { ig_user_id: "u1", last_direction: "in", last_preview: "mais nova", last_message_at: "2026-10-06T12:30:00Z" } } });
  await tratarEvento(enviada, atrasado.amb);
  assert.deepEqual([atrasado.indice.linhas.get("u1")?.last_direction, atrasado.indice.linhas.get("u1")?.last_preview], ["in", "mais nova"]);
  const desconhecida = ambiente();
  await tratarEvento(enviada, desconhecida.amb);
  assert.deepEqual([desconhecida.indice.toques, desconhecida.indice.linhas.size], [[], 0]);
});

test("message.sent de conta inativa ou loja sem liberação não toca o índice", async () => {
  const a = ambiente({ conta: { status: "expired" }, conversas: { inicial: { ig_user_id: "u1" } } });
  await tratarEvento(enviada, a.amb);
  assert.deepEqual(a.indice.toques, []);
});

test("robô pausado: o direct não abre run, vai para o índice como Aguardando você e a ficha segue gravada", async () => {
  const a = ambiente({ conversas: { inicial: pausada } });
  assert.deepEqual(await tratarEvento(direct, a.amb), { kind: "ignored", reason: "robô pausado" });
  assert.deepEqual([a.criados.length, a.chamadas.length], [0, 0]);
  assert.deepEqual([a.indice.toques[0].status, a.indice.linhas.get("u1")?.unread_count], ["waiting", 1]);
  assert.equal(a.fichas.aplicacoes.length, 1);
  assert.equal(a.fichas.aplicacoes[0].dm, true);
});

test("robô pausado: a resposta de quem tem run esperando não retoma o run", async () => {
  const esperando = { id: "run-w", tenant_id: "loja-a", ig_account_id: "a1", flow_id: "f-d", flow_version: 1, source_kind: "comment", source_id: "c-0", ig_user_id: "u1", username: null, matched_keyword: "quero", ref: "r", status: "active", node_id: "x", waiting: "reply", wake_at: "2026-10-06T13:00:00Z", window_expires_at: "2026-10-13T11:59:58.000Z", clicked_at: null, error_code: null, error_message: null, started_at: "2026-10-06T11:00:00Z", updated_at: "2026-10-06T11:00:00Z", finished_at: null } as RunRow;
  const a = ambiente({ esperando, conversas: { inicial: pausada } });
  assert.deepEqual(await tratarEvento(direct, a.amb), { kind: "ignored", reason: "robô pausado" });
  assert.deepEqual([a.buscas.length, a.reivindicacoes.length, a.chamadas.length], [0, 0, 0]);
});

test("robô pausado: comentário que casaria um fluxo também não abre run, e não toca o índice", async () => {
  const a = ambiente({ conversas: { inicial: pausada } });
  assert.deepEqual(await tratarEvento(comentario, a.amb), { kind: "ignored", reason: "robô pausado" });
  assert.deepEqual([a.criados.length, a.chamadas.length, a.indice.toques.length], [0, 0, 0]);
});

test("pausa vencida não segura o robô", async () => {
  const a = ambiente({ conversas: { inicial: { ...pausada, bot_paused_until: "2026-10-06T11:00:00Z" } } });
  assert.equal((await tratarEvento(direct, a.amb)).kind, "handled");
  assert.equal(a.indice.toques[0].status, "open");
});

test("comentário com conversa já conhecida: evento bot_message da resposta privada, sem tocar o índice; sem conversa conhecida não grava", async () => {
  const a = ambiente({ conversas: { inicial: { ig_user_id: "u1" } } });
  assert.equal((await tratarEvento(comentario, a.amb)).kind, "handled");
  assert.equal(a.indice.toques.length, 0);
  assert.deepEqual(a.indice.eventos.map((e) => [e.conversationId, e.zernioMessageId, e.runId]), [["conv-u1", "msg-falsa-1", "run-1"]]);
  const sem = ambiente();
  assert.equal((await tratarEvento(comentario, sem.amb)).kind, "handled");
  assert.deepEqual([sem.indice.toques, sem.indice.eventos], [[], []]);
});

test("falha ao gravar o índice não derruba a resposta do robô nem pede reenvio", async () => {
  const a = ambiente({ conversas: { falharTocar: true } });
  const erro = console.error;
  console.error = () => {};
  try {
    assert.equal((await tratarEvento(direct, a.amb)).kind, "handled");
  } finally {
    console.error = erro;
  }
  assert.deepEqual(a.chamadas.map((c) => c.metodo), ["sendMessage"]);
});

test("falha ao gravar o evento do robô também só é registrada", async () => {
  const a = ambiente({ conversas: { falharEvento: true } });
  const erro = console.error;
  console.error = () => {};
  try {
    assert.equal((await tratarEvento(direct, a.amb)).kind, "handled");
  } finally {
    console.error = erro;
  }
  assert.equal(a.indice.toques.length, 1);
});

test("erro passageiro antes do desfecho pede reenvio e o direct já entra no índice como Aguardando você", async () => {
  const fora = new ZernioError(503, "api_error", "temporarily_unavailable", null, "x");
  const a = ambiente({ falhar: { sendMessage: fora } });
  assert.equal((await tratarEvento(direct, a.amb)).kind, "retry");
  assert.deepEqual([a.indice.toques.length, a.indice.toques[0].status, a.indice.linhas.get("u1")?.unread_count], [1, "waiting", 1]);
});

test("exceção do motor: o direct entra no índice como Aguardando você e o erro sobe para o 500", async () => {
  const a = ambiente();
  a.amb.fluxosNoAr = async () => { throw new Error("banco fora"); };
  await assert.rejects(() => tratarEvento(direct, a.amb), /banco fora/);
  assert.deepEqual([a.indice.toques[0].status, a.indice.linhas.get("u1")?.unread_count], ["waiting", 1]);
});

test("reentrega do mesmo direct: não soma não lida de novo e não rebaixa uma Aberta", async () => {
  const a = ambiente();
  await tratarEvento(direct, a.amb);
  const feito = a.patches.length;
  assert.equal(feito, 1);
  // Entrega repetida (o sem-fluxo, o 24h e o pausado também voltam a passar por aqui): mesmo id, nada muda.
  await tratarEvento(direct, a.amb);
  await tratarEvento(semFluxo, ambiente({ conversas: { inicial: { ig_user_id: "u1" } } }).amb);
  assert.deepEqual([a.indice.linhas.get("u1")?.unread_count, a.indice.linhas.get("u1")?.status], [1, "open"]);
  assert.equal(a.indice.toques.every((t) => t.messageId === "m-1"), true);
});

test("1ª entrega em retry fica Aguardando você; a reentrega em que o robô responde vira Aberta, sem somar não lida", async () => {
  const fora = new ZernioError(503, "api_error", "temporarily_unavailable", null, "x");
  const a = ambiente({ falhar: { sendMessage: fora } });
  assert.equal((await tratarEvento(direct, a.amb)).kind, "retry");
  assert.deepEqual([a.indice.linhas.get("u1")?.status, a.indice.linhas.get("u1")?.unread_count], ["waiting", 1]);
  a.amb.transport = ambiente().amb.transport;
  assert.equal((await tratarEvento(direct, a.amb)).kind, "handled");
  assert.deepEqual([a.indice.linhas.get("u1")?.status, a.indice.linhas.get("u1")?.unread_count], ["open", 1]);
});

test("run já terminado (duplicado): toca o índice sem mudar a situação, sem mandar de novo", async () => {
  const feito = { id: "run-velho", tenant_id: "loja-a", ig_account_id: "a1", flow_id: "f-d", flow_version: 1, source_kind: "dm", source_id: "m-1", ig_user_id: "u1", username: null, matched_keyword: "quero", ref: "r", status: "done", node_id: "convite", waiting: null, wake_at: null, window_expires_at: "2026-10-07T11:59:58.000Z", clicked_at: null, error_code: null, error_message: null, started_at: T0.toISOString(), updated_at: T0.toISOString(), finished_at: T0.toISOString() } as RunRow;
  const a = ambiente({ existente: feito, conversas: { inicial: { ig_user_id: "u1", status: "open" } } });
  assert.deepEqual(await tratarEvento(direct, a.amb), { kind: "ignored", reason: "duplicado" });
  assert.deepEqual([a.chamadas.length, a.indice.toques.length, a.indice.toques[0].status, a.indice.linhas.get("u1")?.status], [0, 1, null, "open"]);
});

test("ler a conversa lançando no direct pede reenvio sem responder; no comentário o robô segue", async () => {
  const a = ambiente();
  a.amb.conversas = { ...a.amb.conversas, ler: async () => { throw new Error("rede"); } };
  const erro = console.error;
  const logs: unknown[][] = [];
  console.error = (...x: unknown[]) => { logs.push(x); };
  try {
    assert.deepEqual(await tratarEvento(direct, a.amb), { kind: "retry", reason: "conversa" });
    assert.equal(a.chamadas.length, 0);
    assert.equal((await tratarEvento(comentario, a.amb)).kind, "handled");
  } finally {
    console.error = erro;
  }
  assert.equal(logs.some((l) => String(l[0]).includes("ler falhou")), true, "o log diz a operação");
  assert.equal(JSON.stringify(logs).includes("rede"), false, "e não a mensagem do erro");
});

test("erro que não passa sozinho ao ler a conversa (tabela ausente) não emudece o robô: segue como não pausado", async () => {
  const a = ambiente();
  a.amb.conversas = { ...a.amb.conversas, ler: async () => { throw Object.assign(new Error("relation does not exist"), { code: "42P01" }); } };
  const erro = console.error;
  console.error = () => {};
  try {
    assert.equal((await tratarEvento(direct, a.amb)).kind, "handled");
    assert.equal(a.chamadas.length > 0, true, "o robô respondeu");
  } finally {
    console.error = erro;
  }
});

// "Qualquer mensagem" (gatilho de direct sem palavra): só abre com a conversa parada há 24 h.
const deQualquer = async () => {
  const dm = RECIPES.dm_invite.build();
  return [{ id: "f-any", version: 1, published: { ...dm, nodes: dm.nodes.map((n) => (n.type === "trigger" ? { ...n, keywords: [], anyMessage: true } : n.type === "invite" ? { ...n, campaignSlug: "vip" } : n)) } }];
};

test("qualquer mensagem: conversa nova ou parada há 24 h abre o fluxo com a palavra 'qualquer mensagem'", async () => {
  for (const conversas of [undefined, { inicial: { ig_user_id: "u1", last_message_at: "2026-10-05T11:00:00Z" } }]) {
    const a = ambiente({ fluxos: deQualquer, conversas });
    const d = await tratarEvento(semFluxo, a.amb);
    assert.equal(d.kind, "handled", JSON.stringify(conversas));
    assert.equal((a.criados[0] as { matchedKeyword: string }).matchedKeyword, "qualquer mensagem");
  }
});

test("qualquer mensagem não atropela conversa em andamento nem abre quando a leitura falha", async () => {
  const andamento = ambiente({ fluxos: deQualquer, conversas: { inicial: { ig_user_id: "u1", last_message_at: "2026-10-06T10:00:00Z" } } });
  assert.deepEqual(await tratarEvento(semFluxo, andamento.amb), { kind: "ignored", reason: "conversa em andamento" });
  assert.equal(andamento.chamadas.length, 0);
  const quebrada = ambiente({ fluxos: deQualquer });
  quebrada.amb.conversas.ler = async () => { throw Object.assign(new Error("permissão"), { code: "42501" }); };
  assert.deepEqual(await tratarEvento(semFluxo, quebrada.amb), { kind: "ignored", reason: "conversa em andamento" });
});

// O que a loja manda pelo app do Instagram não chega por webhook: antes de abrir, o robô confere na Zernio.
const daLoja = { direction: "outgoing" as const, createdAt: "2026-10-06T09:00:00Z", message: "Oi, chegou kit novo", attachments: [] };

test("qualquer mensagem fica quieta quando a loja escreveu pelo app nas últimas 24 h, e a conversa vai para Aguardando você", async () => {
  const a = ambiente({ fluxos: deQualquer, mensagens: async () => [daLoja] });
  assert.deepEqual(await tratarEvento(semFluxo, a.amb), { kind: "ignored", reason: "loja na conversa" });
  assert.deepEqual([a.criados.length, a.chamadas.length], [0, 0]);
  assert.equal(a.indice.linhas.get("u1")?.status, "waiting");
});

test("fluxo com palavra não confere na Zernio: ela pediu pelo nome", async () => {
  let leituras = 0;
  const a = ambiente({ mensagens: async () => { leituras++; return [daLoja]; } });
  assert.equal((await tratarEvento(direct, a.amb)).kind, "handled");
  assert.equal(leituras, 0);
});

test("conferência que falha uma vez tenta de novo; falhando duas, o robô fica quieto e não registra a mensagem do erro", async () => {
  let n = 0;
  const volta = ambiente({ fluxos: deQualquer, mensagens: async () => { if (n++ === 0) throw new Error("rede"); return []; } });
  assert.equal((await tratarEvento(semFluxo, volta.amb)).kind, "handled");
  const erro = console.error;
  const linhas: unknown[][] = [];
  console.error = (...l: unknown[]) => { linhas.push(l); };
  try {
    const cai = ambiente({ fluxos: deQualquer, mensagens: async () => { throw new Error("segredo"); } });
    assert.deepEqual(await tratarEvento(semFluxo, cai.amb), { kind: "ignored", reason: "loja na conversa" });
    assert.equal(cai.chamadas.length, 0);
  } finally {
    console.error = erro;
  }
  assert.equal(linhas.length, 1);
  assert.equal(JSON.stringify(linhas).includes("segredo"), false);
});

test("o ack sai antes da conferência, e depois dele o envio que falha insiste (a Zernio não reenvia mais)", async () => {
  const ordem: string[] = [];
  let falhas = 2;
  const a = ambiente({ fluxos: deQualquer, mensagens: async () => { ordem.push("leitura"); return []; } });
  const { sendMessage } = a.amb.transport;
  const transport = { ...a.amb.transport, sendMessage: async (i: Parameters<typeof sendMessage>[0]) => { if (falhas-- > 0) throw new ZernioError(0, "network_error", "network_error", null, "rede"); return sendMessage(i); } };
  const esperar = globalThis.setTimeout;
  globalThis.setTimeout = ((fn: () => void, ms?: number) => esperar(fn, ms && ms >= 2_000 ? 0 : ms)) as typeof setTimeout;
  try {
    const d = await tratarEvento(semFluxo, { ...a.amb, transport, soltarAck: () => { ordem.push("ack"); } });
    assert.equal(d.kind, "handled");
  } finally {
    globalThis.setTimeout = esperar;
  }
  assert.deepEqual(ordem.slice(0, 2), ["ack", "leitura"]);
  assert.deepEqual([falhas, a.chamadas.length], [-1, 1], "duas falhas e a terceira saiu");
});

test("reenvio do direct que abriu o run não vale como resposta da primeira pergunta", async () => {
  const aberto = { id: "run-1", tenant_id: "loja-a", flow_id: "f-d", source_id: direct.message.platformMessageId, status: "active", waiting: "reply", node_id: "pergunta", started_at: T0.toISOString(), updated_at: T0.toISOString() } as unknown as RunRow;
  const a = ambiente({ esperando: aberto, existente: aberto });
  assert.deepEqual(await tratarEvento(direct, a.amb), { kind: "ignored", reason: "duplicado" });
  assert.deepEqual([a.reivindicacoes.length, a.chamadas.length, a.patches.length], [0, 0, 0]);
});

test("a trava de 24 h é lida depois da conferência (a segunda mensagem dela enxerga o run da primeira)", async () => {
  const ordem: string[] = [];
  const a = ambiente({ fluxos: deQualquer, mensagens: async () => { ordem.push("zernio"); return []; } });
  a.amb.runs = { ...a.amb.runs, entradaRecente: async () => { ordem.push("24h"); return true; } };
  assert.deepEqual(await tratarEvento(semFluxo, a.amb), { kind: "ignored", reason: "24h" });
  assert.deepEqual(ordem, ["zernio", "24h"]);
});

test("direct de quem veio pelo Atualizar usa a conversa que já existe, mesmo com outro id no aviso", async () => {
  const a = ambiente({ conversas: { inicial: { ig_user_id: "u1", zernio_conversation_id: "u1" } } });
  await tratarEvento(direct, a.amb);
  assert.equal(a.indice.toques[0].zernioConversationId, "u1");
  const doAviso = ambiente({ conversas: { inicial: { ig_user_id: "u1", zernio_conversation_id: "conv-velha" } } });
  await tratarEvento(direct, doAviso.amb);
  assert.equal(doAviso.indice.toques[0].zernioConversationId, "conv-1", "conta reconectada: o id novo do aviso vale");
});

test("foto e, logo depois, texto: a foto não trava o fluxo de qualquer mensagem", async () => {
  const inicial = { ig_user_id: "u1", last_message_at: "2026-10-06T11:59:57Z", last_direction: "in" as const, last_preview: null };
  const foto = { direction: "incoming" as const, createdAt: "2026-10-06T11:59:57Z", message: null, attachments: [{ type: "image" }] };
  const a = ambiente({ fluxos: deQualquer, conversas: { inicial }, mensagens: async () => [foto] });
  assert.equal((await tratarEvento(semFluxo, a.amb)).kind, "handled");
  const jaEscreveu = ambiente({ fluxos: deQualquer, conversas: { inicial }, mensagens: async () => [foto, { ...foto, createdAt: "2026-10-06T11:00:00Z", message: "oi", attachments: [] }] });
  assert.deepEqual(await tratarEvento(semFluxo, jaEscreveu.amb), { kind: "ignored", reason: "conversa em andamento" });
  assert.equal(jaEscreveu.chamadas.length, 0);
  let leituras = 0;
  const comTexto = ambiente({ fluxos: deQualquer, conversas: { inicial: { ...inicial, last_preview: "oi" } }, mensagens: async () => { leituras++; return []; } });
  assert.deepEqual(await tratarEvento(semFluxo, comTexto.amb), { kind: "ignored", reason: "conversa em andamento" });
  assert.equal(leituras, 0, "com texto, nem lê na Zernio");
});

test("pergunta com lembrete: o run guarda a hora dele; sem lembrete, a hora velha é apagada", async () => {
  const build = (reminder?: { minutes: number; text: string }) => async () => {
    const d = RECIPES.dm_any.build();
    return [{ id: "f-any", version: 1, published: { ...d, nodes: d.nodes.map((n) => (n.type === "message" && reminder ? { ...n, reminder } : n)) } }];
  };
  const com = ambiente({ fluxos: build({ minutes: 120, text: "Ainda quer?" }) });
  await tratarEvento(semFluxo, com.amb);
  assert.equal((com.patches.at(-1)?.[1] as { remind_at?: string }).remind_at, new Date(T0.getTime() + 120 * 60_000).toISOString());
  const sem = ambiente({ fluxos: build() });
  await tratarEvento(semFluxo, sem.amb);
  assert.equal((sem.patches.at(-1)?.[1] as { remind_at?: string | null }).remind_at, null, "a hora de uma pergunta já respondida não vale para o bloco final");
});
