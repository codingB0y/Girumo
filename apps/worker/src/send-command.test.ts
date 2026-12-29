import assert from "node:assert/strict";
import test from "node:test";

import { EvolutionSendError } from "./evolution-sender.js";
import {
  isRateLimited,
  resolveSendTarget,
  sendFromCommand,
  type EngineCommandRow,
  type SendDeps,
} from "./send-command.js";

// UUIDs válidos (versão 4 + variante) — `resolveMediaPath` valida o formato do
// tenant antes de aceitar o mediaId, então um UUID "1111..." seria rejeitado.
const TENANT = "11111111-1111-4111-8111-111111111111";
const INSTANCE = "22222222-2222-4222-8222-222222222222";

const MEDIA_PATH = `${TENANT}/media/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`;
const MEDIA_ID = Buffer.from(MEDIA_PATH, "utf8").toString("base64url");
/** mediaId de OUTRO tenant — deve ser rejeitado antes de qualquer envio. */
const FOREIGN_MEDIA_ID = Buffer.from(
  "99999999-9999-4999-8999-999999999999/media/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg",
  "utf8",
).toString("base64url");

type Call = { m: string; args: unknown[] };

/**
 * Deps fake que registram chamadas. `sendText` pode ser forçado a falhar para
 * exercitar o caminho de erro (breaker + retry).
 */
function fakeDeps(
  overrides: {
    instanceName?: string | null;
    sendThrows?: Error;
    signedUrl?: string | null;
    /** Banco falhando só na contagem (record_send / record_send_failure). */
    recordThrows?: Error;
    /** O número já postou depois do post preso? */
    postedSince?: boolean;
    /** Última mensagem nossa registrada no grupo (ms), ou o erro de quem não respondeu. */
    lastFromUs?: number | null | Error;
  } = {},
) {
  const calls: Call[] = [];
  const deps: SendDeps = {
    async instanceName(instanceId) {
      calls.push({ m: "instanceName", args: [instanceId] });
      return overrides.instanceName === undefined ? "gr_" + INSTANCE : overrides.instanceName;
    },
    async sendText(instanceName, number, text, opts) {
      calls.push({ m: "sendText", args: [instanceName, number, text, opts] });
      if (overrides.sendThrows) throw overrides.sendThrows;
    },
    async sendMedia(instanceName, number, input) {
      calls.push({ m: "sendMedia", args: [instanceName, number, input] });
      if (overrides.sendThrows) throw overrides.sendThrows;
    },
    async sendAudio(instanceName, number, input) {
      calls.push({ m: "sendAudio", args: [instanceName, number, input] });
      if (overrides.sendThrows) throw overrides.sendThrows;
    },
    async sendPoll(instanceName, number, input) {
      calls.push({ m: "sendPoll", args: [instanceName, number, input] });
      if (overrides.sendThrows) throw overrides.sendThrows;
    },
    async signedMediaUrl(storagePath) {
      calls.push({ m: "signedMediaUrl", args: [storagePath] });
      return overrides.signedUrl === undefined ? "https://signed.example/x.jpg" : overrides.signedUrl;
    },
    async recordSend(instanceId, tenantId) {
      calls.push({ m: "recordSend", args: [instanceId, tenantId] });
      if (overrides.recordThrows) throw overrides.recordThrows;
    },
    async recordSendFailure(instanceId, tenantId, rateLimited) {
      calls.push({ m: "recordSendFailure", args: [instanceId, tenantId, rateLimited] });
      if (overrides.recordThrows) throw overrides.recordThrows;
    },
    async completeCommand(commandId, success, errorMessage) {
      calls.push({ m: "completeCommand", args: [commandId, success, errorMessage] });
    },
    async requeueStuck(row, stuckAt) {
      calls.push({ m: "requeueStuck", args: [row, stuckAt] });
    },
    async postedSince(row, since) {
      calls.push({ m: "postedSince", args: [row, since] });
      return overrides.postedSince ?? true;
    },
    async lastFromUs(instanceName, groupJid) {
      calls.push({ m: "lastFromUs", args: [instanceName, groupJid] });
      if (overrides.lastFromUs instanceof Error) throw overrides.lastFromUs;
      return overrides.lastFromUs ?? null;
    },
  };
  return { deps, calls, names: () => calls.map((c) => c.m) };
}

function cmd(payload: unknown, over: Partial<EngineCommandRow> = {}): EngineCommandRow {
  return {
    command_id: "cmd-1",
    tenant_id: TENANT,
    instance_id: INSTANCE,
    type: "send_message",
    payload,
    attempts: 0,
    ...over,
  };
}

// --- resolveSendTarget (mapeamento do contrato {jid,text}) ---

test("resolveSendTarget: jid pessoa vira só o número", () => {
  const t = resolveSendTarget({ jid: "5511999990002@s.whatsapp.net", text: "oi" });
  assert.equal(t.number, "5511999990002");
  assert.equal(t.text, "oi");
});

test("resolveSendTarget: jid de grupo mantém o jid inteiro", () => {
  const t = resolveSendTarget({ jid: "12036120363099999999999@g.us", text: "promo" });
  assert.equal(t.number, "12036120363099999999999@g.us");
});

test("resolveSendTarget: jid @lid usa a parte antes do @", () => {
  const t = resolveSendTarget({ jid: "20100000000000009@lid", text: "oi" });
  assert.equal(t.number, "20100000000000009");
});

test("resolveSendTarget: fallback para phone e message (compat legado)", () => {
  const t = resolveSendTarget({ phone: "+55 (11) 99999-0002", message: "olá" });
  assert.equal(t.number, "5511999990002");
  assert.equal(t.text, "olá");
});

test("resolveSendTarget: sem alvo lança", () => {
  assert.throws(() => resolveSendTarget({ text: "oi" }), /jid ou payload\.phone/);
});

test("resolveSendTarget: sem texto lança", () => {
  assert.throws(() => resolveSendTarget({ jid: "5511999990002@s.whatsapp.net" }), /payload\.text/);
});

// --- sendFromCommand (decisão por comando) ---

test("envio OK: sendText → recordSend → completeCommand(true)", async () => {
  const f = fakeDeps();
  const out = await sendFromCommand(cmd({ jid: "5511999990002@s.whatsapp.net", text: "oi" }), f.deps);
  assert.equal(out.status, "sent");
  assert.deepEqual(f.names(), ["instanceName", "sendText", "recordSend", "completeCommand"]);
  const send = f.calls.find((c) => c.m === "sendText")!;
  assert.deepEqual(send.args.slice(0, 3), ["gr_" + INSTANCE, "5511999990002", "oi"]);
  const complete = f.calls.find((c) => c.m === "completeCommand")!;
  assert.equal(complete.args[1], true);
});

test("falha de envio: completeCommand(false) + recordSendFailure (breaker), sem recordSend", async () => {
  const f = fakeDeps({ sendThrows: new Error("Evolution sendText falhou (500)") });
  const out = await sendFromCommand(cmd({ jid: "5511999990002@s.whatsapp.net", text: "oi" }), f.deps);
  assert.equal(out.status, "failed");
  assert.equal(out.reason, "send-error");
  assert.deepEqual(f.names(), ["instanceName", "sendText", "completeCommand", "recordSendFailure"]);
  assert.equal(f.calls.find((c) => c.m === "completeCommand")!.args[1], false);
  assert.equal(f.calls.some((c) => c.m === "recordSend"), false);
});

test("429 da Evolution registra falha com rateLimited=true", async () => {
  const f = fakeDeps({ sendThrows: new EvolutionSendError(429, "rate-overlimit") });
  const out = await sendFromCommand(cmd({ jid: "5511999990002@s.whatsapp.net", text: "oi" }), f.deps);
  assert.equal(out.status, "failed");
  assert.deepEqual(f.calls.find((c) => c.m === "recordSendFailure")!.args, [INSTANCE, TENANT, true]);
});

test("falha comum registra rateLimited=false", async () => {
  const f = fakeDeps({ sendThrows: new EvolutionSendError(500, "boom") });
  const out = await sendFromCommand(cmd({ jid: "5511999990002@s.whatsapp.net", text: "oi" }), f.deps);
  assert.equal(out.status, "failed");
  assert.deepEqual(f.calls.find((c) => c.m === "recordSendFailure")!.args, [INSTANCE, TENANT, false]);
});

test("sem confirmação: alimenta o breaker e não fecha o comando — fechar com falha mandaria o post de novo", async () => {
  const f = fakeDeps({ sendThrows: new EvolutionSendError(0, "TimeoutError", true) });
  const out = await sendFromCommand(cmd({ jid: "12036@g.us", text: "oferta" }), f.deps);
  assert.deepEqual(out, { status: "failed", reason: "unconfirmed" });
  assert.deepEqual(f.names(), ["instanceName", "sendText", "recordSendFailure"]);
});

// --- post preso porque o número travou: confere no registro da Evolution e manda de novo ---

const STUCK = new EvolutionSendError(0, "TimeoutError", true, true);

test("post preso: volta para a fila com a hora do envio, sem fechar o comando, e alimenta o breaker", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T13:16:41.200Z") });
  const f = fakeDeps({ sendThrows: STUCK });
  const row = cmd({ jid: "12036@g.us", text: "oferta" });
  const out = await sendFromCommand(row, f.deps);
  assert.deepEqual(out, { status: "failed", reason: "stuck" });
  assert.deepEqual(f.names(), ["instanceName", "sendText", "requeueStuck", "recordSendFailure"]);
  assert.deepEqual(f.calls.find((c) => c.m === "requeueStuck")!.args, [row, new Date("2026-12-29T13:16:41.200Z")]);
});

test("post preso que não é de grupo fica na dúvida: o registro não acha conversa por número com certeza", async () => {
  const f = fakeDeps({ sendThrows: STUCK });
  const out = await sendFromCommand(cmd({ jid: "5511999990002@s.whatsapp.net", text: "oi" }), f.deps);
  assert.deepEqual(out, { status: "failed", reason: "unconfirmed" });
  assert.deepEqual(f.names(), ["instanceName", "sendText", "recordSendFailure"]);
});

const PRESO_EM = Date.parse("2026-12-29T13:16:41.200Z");
const presa = () => cmd({ jid: "12036@g.us", text: "oferta", presoEm: new Date(PRESO_EM).toISOString() }, { attempts: 1 });

test("o número já postou depois, e a última mensagem nossa no grupo é de antes do post preso: manda de novo", async () => {
  const f = fakeDeps({ lastFromUs: PRESO_EM - 20 * 3_600_000 });
  assert.deepEqual(await sendFromCommand(presa(), f.deps), { status: "sent" });
  assert.deepEqual(f.names(), ["instanceName", "postedSince", "lastFromUs", "sendText", "recordSend", "completeCommand"]);
  assert.deepEqual(f.calls.find((c) => c.m === "postedSince")!.args, [presa(), new Date(PRESO_EM)]);
  assert.deepEqual(f.calls.find((c) => c.m === "lastFromUs")!.args, ["gr_" + INSTANCE, "12036@g.us"]);
});

// Laboratório de 29/12/2026: com o Redis da Evolution parado, o post preso esperava lá dentro e saiu quando ele
// voltou. Sem esta trava, a nova tentativa saiu junto, e o grupo recebeu duas cópias.
test("o número não postou mais nada depois do post preso: ele ainda pode estar esperando, não manda de novo", async () => {
  const f = fakeDeps({ postedSince: false, lastFromUs: PRESO_EM - 20 * 3_600_000 });
  assert.deepEqual(await sendFromCommand(presa(), f.deps), { status: "failed", reason: "unconfirmed" });
  assert.deepEqual(f.names(), ["instanceName", "postedSince"]);
});

for (const [caso, lastFromUs] of [
  ["há mensagem nossa mais nova que o post preso (ele mesmo, ou a loja postou à mão)", PRESO_EM + 90_000],
  // A Evolution corta os milissegundos: o post de 41,2 s fica registrado como 41 s.
  ["o registro tem o segundo exato do post preso, sem os milissegundos", Math.floor(PRESO_EM / 1_000) * 1_000],
  ["o relógio da Evolution está meio minuto atrás", PRESO_EM - 30_000],
  ["o grupo não tem registro nenhum nosso", null],
  ["a Evolution não respondeu", new Error("TimeoutError")],
] as const) {
  test(`não manda de novo, nem fecha o comando: ${caso}`, async () => {
    const f = fakeDeps({ lastFromUs });
    assert.deepEqual(await sendFromCommand(presa(), f.deps), { status: "failed", reason: "unconfirmed" });
    assert.deepEqual(f.names(), ["instanceName", "postedSince", "lastFromUs"]);
  });
}

test("hora do post preso ilegível: não prova nada, não manda de novo", async () => {
  const f = fakeDeps({ lastFromUs: 0 });
  const out = await sendFromCommand(cmd({ jid: "12036@g.us", text: "oferta", presoEm: "ontem" }), f.deps);
  assert.deepEqual(out, { status: "failed", reason: "unconfirmed" });
  assert.equal(f.names().includes("sendText"), false);
});

test("preso pela segunda vez: não entra em volta, fica na dúvida", async () => {
  const f = fakeDeps({ lastFromUs: 0, sendThrows: STUCK });
  assert.deepEqual(await sendFromCommand(presa(), f.deps), { status: "failed", reason: "unconfirmed" });
  assert.deepEqual(f.names(), ["instanceName", "postedSince", "lastFromUs", "sendText", "recordSendFailure"]);
});

// Sem desfecho gravado, o banco fecha o post como "sem confirmação". O que já se sabe tem que ficar gravado
// mesmo quando a contagem (janela do anti-ban, breaker) falha.
for (const [caso, sendThrows, desfecho] of [
  ["não saiu", new EvolutionSendError(500, "boom"), false],
  ["saiu", undefined, true],
] as const) {
  test(`banco falha só na contagem: fica gravado que ${caso}, uma vez`, async () => {
    const f = fakeDeps({ sendThrows, recordThrows: new Error("record_send: fetch failed") });
    await assert.rejects(sendFromCommand(cmd({ jid: "12036@g.us", text: "oferta" }), f.deps), /record_send/);
    const desfechos = f.calls.filter((c) => c.m === "completeCommand").map((c) => c.args[1]);
    assert.deepEqual(desfechos, [desfecho]);
  });
}

test("banco fora ANTES do envio: nada saiu, então volta para a fila", async () => {
  const f = fakeDeps();
  f.deps.instanceName = async () => {
    throw new Error("instanceName: fetch failed");
  };
  const out = await sendFromCommand(cmd({ jid: "12036@g.us", text: "oferta" }), f.deps);
  assert.deepEqual(out, { status: "failed", reason: "instance-lookup" });
  assert.deepEqual(f.calls, [{ m: "completeCommand", args: ["cmd-1", false, "instanceName: fetch failed"] }]);
});

test("isRateLimited: só EvolutionSendError com 429 ou detalhe rate-overlimit", () => {
  assert.equal(isRateLimited(new EvolutionSendError(429, "x")), true);
  assert.equal(isRateLimited(new EvolutionSendError(500, "rate-overlimit")), true);
  assert.equal(isRateLimited(new EvolutionSendError(500, "boom")), false);
  assert.equal(isRateLimited(new Error("qualquer coisa")), false);
});

test("payload ruim: completeCommand(false) sem tocar no número (nem sendText nem breaker)", async () => {
  const f = fakeDeps();
  const out = await sendFromCommand(cmd({ jid: "5511999990002@s.whatsapp.net" }), f.deps);
  assert.equal(out.status, "failed");
  assert.equal(out.reason, "bad-payload");
  assert.equal(f.calls.some((c) => c.m === "sendText"), false);
  assert.equal(f.calls.some((c) => c.m === "recordSendFailure"), false);
  assert.equal(f.calls.find((c) => c.m === "completeCommand")!.args[1], false);
});

test("instância sem provider_instance_id: falha sem enviar", async () => {
  const f = fakeDeps({ instanceName: null });
  const out = await sendFromCommand(cmd({ jid: "5511999990002@s.whatsapp.net", text: "oi" }), f.deps);
  assert.equal(out.status, "failed");
  assert.equal(out.reason, "no-provider-name");
  assert.equal(f.calls.some((c) => c.m === "sendText"), false);
});

test("comando sem instance_id: falha determinística", async () => {
  const f = fakeDeps();
  const out = await sendFromCommand(cmd({ jid: "x@s.whatsapp.net", text: "oi" }, { instance_id: null }), f.deps);
  assert.equal(out.status, "failed");
  assert.equal(out.reason, "no-instance");
  assert.equal(f.calls.some((c) => c.m === "instanceName"), false);
});

test("tipo inesperado (defensivo): falha sem enviar", async () => {
  const f = fakeDeps();
  const out = await sendFromCommand(cmd({ jid: "x@s.whatsapp.net", text: "oi" }, { type: "refresh_status" }), f.deps);
  assert.equal(out.status, "failed");
  assert.equal(out.reason, "unexpected-type");
  assert.equal(f.calls.some((c) => c.m === "sendText"), false);
});

test("mentionAll é repassado ao sendText", async () => {
  const f = fakeDeps();
  await sendFromCommand(cmd({ jid: "12036@g.us", text: "oferta", mentionAll: true }), f.deps);
  const send = f.calls.find((c) => c.m === "sendText")!;
  assert.deepEqual(send.args[3], { mentionAll: true });
});

// --- send_media ---

test("send_media: assina a URL NA HORA e envia com caption + mediatype", async () => {
  const f = fakeDeps();
  const out = await sendFromCommand(
    cmd({ jid: "12036@g.us", mediaId: MEDIA_ID, mediaType: "image", caption: "promo" }, { type: "send_media" }),
    f.deps,
  );
  assert.equal(out.status, "sent");
  // A assinatura acontece depois de resolver a instância, no momento do envio.
  assert.deepEqual(f.names(), ["instanceName", "signedMediaUrl", "sendMedia", "recordSend", "completeCommand"]);
  assert.deepEqual(f.calls.find((c) => c.m === "signedMediaUrl")!.args, [MEDIA_PATH]);
  const send = f.calls.find((c) => c.m === "sendMedia")!;
  assert.equal(send.args[1], "12036@g.us");
  assert.deepEqual(send.args[2], {
    media: "https://signed.example/x.jpg",
    mediatype: "image",
    caption: "promo",
    mentionAll: false,
  });
});

test("send_media: mediaId de OUTRO tenant é rejeitado antes de assinar ou enviar", async () => {
  const f = fakeDeps();
  const out = await sendFromCommand(
    cmd({ jid: "12036@g.us", mediaId: FOREIGN_MEDIA_ID }, { type: "send_media" }),
    f.deps,
  );
  assert.equal(out.status, "failed");
  assert.equal(out.reason, "bad-payload");
  assert.equal(f.calls.some((c) => c.m === "signedMediaUrl"), false);
  assert.equal(f.calls.some((c) => c.m === "sendMedia"), false);
});

test("send_media: mídia sumida do storage falha sem marcar o número", async () => {
  const f = fakeDeps({ signedUrl: null });
  const out = await sendFromCommand(
    cmd({ jid: "12036@g.us", mediaId: MEDIA_ID }, { type: "send_media" }),
    f.deps,
  );
  assert.equal(out.status, "failed");
  assert.equal(f.calls.some((c) => c.m === "sendMedia"), false);
});

test("send_media: mediaType inválido cai para image", async () => {
  const f = fakeDeps();
  await sendFromCommand(
    cmd({ jid: "12036@g.us", mediaId: MEDIA_ID, mediaType: "sticker" }, { type: "send_media" }),
    f.deps,
  );
  const send = f.calls.find((c) => c.m === "sendMedia")!;
  assert.equal((send.args[2] as { mediatype: string }).mediatype, "image");
});

test("send_media: arquivo de áudio sai como nota de voz, mesmo com mediaType image do fan-out", async () => {
  // O SQL do fan-out grava "image" para tudo que não é vídeo/documento; a
  // extensão do arquivo é o que diz que é áudio.
  const audioPath = `${TENANT}/media/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.mp3`;
  const f = fakeDeps();
  const out = await sendFromCommand(
    cmd(
      { jid: "12036@g.us", mediaId: Buffer.from(audioPath, "utf8").toString("base64url"), mediaType: "image" },
      { type: "send_media" },
    ),
    f.deps,
  );
  assert.equal(out.status, "sent");
  assert.deepEqual(f.names(), ["instanceName", "signedMediaUrl", "sendAudio", "recordSend", "completeCommand"]);
  const send = f.calls.find((c) => c.m === "sendAudio")!;
  assert.deepEqual(send.args, ["gr_" + INSTANCE, "12036@g.us", { audio: "https://signed.example/x.jpg" }]);
});

test("send_media: PDF sai como documento com o nome que o lojista subiu e o mimetype", async () => {
  const pdfPath = `${TENANT}/media/cccccccc-cccc-4ccc-8ccc-cccccccccccc.pdf`;
  const f = fakeDeps();
  const out = await sendFromCommand(
    cmd(
      {
        jid: "12036@g.us",
        mediaId: Buffer.from(pdfPath, "utf8").toString("base64url"),
        mediaType: "document",
        caption: "Catálogo novo",
        fileName: "Catalogo Verao.pdf",
      },
      { type: "send_media" },
    ),
    f.deps,
  );
  assert.equal(out.status, "sent");
  const send = f.calls.find((c) => c.m === "sendMedia")!;
  assert.deepEqual(send.args[2], {
    media: "https://signed.example/x.jpg",
    mediatype: "document",
    caption: "Catálogo novo",
    mentionAll: false,
    fileName: "Catalogo Verao.pdf",
    mimetype: "application/pdf",
  });
});

test("send_media: documento é decidido pela extensão — sem nome no payload vira arquivo.<ext>", async () => {
  // Comando enfileirado antes de 20261015120000 não tem fileName, e o fan-out
  // grava "image" para media_type que não é vídeo/documento.
  const xlsxPath = `${TENANT}/media/dddddddd-dddd-4ddd-8ddd-dddddddddddd.xlsx`;
  const f = fakeDeps();
  await sendFromCommand(
    cmd(
      { jid: "12036@g.us", mediaId: Buffer.from(xlsxPath, "utf8").toString("base64url"), mediaType: "image" },
      { type: "send_media" },
    ),
    f.deps,
  );
  const input = f.calls.find((c) => c.m === "sendMedia")!.args[2] as Record<string, unknown>;
  assert.equal(input.mediatype, "document");
  assert.equal(input.fileName, "arquivo.xlsx");
  assert.equal(input.mimetype, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
});

test("send_media: foto não ganha fileName nem mimetype", async () => {
  const f = fakeDeps();
  await sendFromCommand(
    cmd({ jid: "12036@g.us", mediaId: MEDIA_ID, mediaType: "image", fileName: "foto.jpg" }, { type: "send_media" }),
    f.deps,
  );
  const input = f.calls.find((c) => c.m === "sendMedia")!.args[2] as Record<string, unknown>;
  assert.equal(input.mediatype, "image");
  assert.equal("fileName" in input, false);
  assert.equal("mimetype" in input, false);
});

// --- send_poll ---

test("send_poll: envia pergunta + opções", async () => {
  const f = fakeDeps();
  const out = await sendFromCommand(
    cmd({ jid: "12036@g.us", question: "Qual cor?", options: ["Azul", "Verde"] }, { type: "send_poll" }),
    f.deps,
  );
  assert.equal(out.status, "sent");
  const send = f.calls.find((c) => c.m === "sendPoll")!;
  assert.deepEqual(send.args[2], { question: "Qual cor?", options: ["Azul", "Verde"] });
});

test("send_poll: menos de 2 opções falha antes da rede (WhatsApp exige 2+)", async () => {
  const f = fakeDeps();
  const out = await sendFromCommand(
    cmd({ jid: "12036@g.us", question: "Só uma?", options: ["Azul"] }, { type: "send_poll" }),
    f.deps,
  );
  assert.equal(out.status, "failed");
  assert.equal(out.reason, "bad-payload");
  assert.equal(f.calls.some((c) => c.m === "sendPoll"), false);
});
