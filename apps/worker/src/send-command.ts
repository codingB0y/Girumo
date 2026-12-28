/**
 * Decisão de envio a partir de um comando `engine_commands` (type: send_message).
 *
 * Igual ao lead-capture: toda a regra fica aqui com o acesso a banco/HTTP
 * injetado (`SendDeps`), então é testável sem Postgres e sem Evolution. O
 * send-loop fornece as deps reais e trata claim/loop.
 *
 * CONTRATO INVIOLÁVEL (cutover): o payload de send_message é o mesmo que o
 * engine legado consumia — `{ jid, text }` (+ compat `phone` / `message` / `body`,
 * ver hubflow-engine/queues/supabase-command-worker.js). O executor de automações
 * (PR #30) grava esses comandos hoje; mudar o shape quebraria o disparo.
 *
 * O ritmo anti-ban (caps por número, espaçamento, warmup, breaker) é aplicado no
 * banco: claim_send_commands só devolve comando de número PRONTO, e este módulo
 * chama record_send/record_send_failure para atualizar esse estado. Aqui não há
 * contador em memória — é isso que torna N réplicas seguras.
 */

import { resolveMediaPath } from "./media-id.js";
import {
  EvolutionSendError,
  type SendAudioInput,
  type SendMediaInput,
  type SendPollInput,
  type SendTextOptions,
} from "./evolution-sender.js";

export type EngineCommandRow = {
  command_id: string;
  tenant_id: string;
  instance_id: string | null;
  type: string;
  payload: unknown;
};

/** Alvo já traduzido para o contrato da Evolution (`number`) + texto. */
export type SendTarget = { number: string; text: string };

export interface SendDeps {
  /** provider_instance_id (instanceName na Evolution) do número, ou null se não provisionado. */
  instanceName(instanceId: string): Promise<string | null>;
  sendText(instanceName: string, number: string, text: string, opts?: SendTextOptions): Promise<void>;
  sendMedia(instanceName: string, number: string, input: SendMediaInput): Promise<void>;
  sendAudio(instanceName: string, number: string, input: SendAudioInput): Promise<void>;
  sendPoll(instanceName: string, number: string, input: SendPollInput): Promise<void>;
  /**
   * URL assinada da mídia, pedida NA HORA DO ENVIO.
   *
   * Deliberadamente não é assinada no enfileiramento: a fila anti-ban pode segurar
   * uma mensagem por horas (cap 8/min + warmup), e uma URL assinada no enqueue
   * expiraria antes de sair. A implementação reaproveita o mesmo link entre os
   * grupos enquanto faltam 10+ min para ele vencer (signed-url-cache.ts).
   * Devolve null se não conseguiu assinar.
   */
  signedMediaUrl(storagePath: string): Promise<string | null>;
  /** Pós-envio OK: conta a janela + estica o gate de espaçamento + warmup. */
  recordSend(instanceId: string, tenantId: string): Promise<void>;
  /** Pós-envio FALHA: alimenta o circuit breaker por número. `rateLimited` vira pausa longa. */
  recordSendFailure(instanceId: string, tenantId: string, rateLimited: boolean): Promise<void>;
  /** Fecha o comando: sucesso → done; falha → retry/backoff até max_attempts. */
  completeCommand(commandId: string, success: boolean, errorMessage?: string): Promise<void>;
}

export type SendOutcome = {
  status: "sent" | "failed";
  /** Motivo sem PII, para log. Ausente quando enviou. */
  reason?: string;
};

const SEND_TYPE = "send_message";
const MEDIA_TYPE = "send_media";
const POLL_TYPE = "send_poll";

/** Mesmas extensões de áudio que o app grava (`AUDIO_EXT` em apps/web/src/lib/media-mime.ts). */
const AUDIO_EXT = new Set(["mp3", "ogg", "opus", "wav", "aac", "m4a", "weba"]);

/** Documentos que o app grava (`DOC_EXT` em apps/web/src/lib/media-mime.ts), com o mimetype. */
const DOC_MIME: Record<string, string> = {
  pdf: "application/pdf",
  zip: "application/zip",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/**
 * Áudio e documento são decididos pela extensão do arquivo, não pelo `mediaType`
 * do payload: o fan-out em SQL (`app.enqueue_broadcast`) reduz tudo que não é
 * vídeo/documento a "image". A extensão é escolhida pelo servidor a partir do
 * mime do upload.
 */
function extOf(storagePath: string): string {
  return storagePath.split(".").pop()?.toLowerCase() ?? "";
}

/** Tipos que passam pelo gate anti-ban (espelha o filtro de claim_send_commands). */
export const SEND_TYPES = [SEND_TYPE, MEDIA_TYPE, POLL_TYPE] as const;

function firstString(...values: unknown[]): string | null {
  for (const v of values) {
    if (typeof v === "string" && v.length > 0) return v;
  }
  return null;
}

/**
 * jid → campo `number` da Evolution.
 *   - grupo (`…@g.us`): o jid inteiro (a Evolution endereça grupo pelo jid);
 *   - pessoa (`…@s.whatsapp.net` / `…@lid`): só a parte antes do `@`.
 */
function jidToNumber(jid: unknown): string | null {
  if (typeof jid !== "string" || jid.length === 0) return null;
  if (jid.endsWith("@g.us")) return jid;
  const at = jid.indexOf("@");
  const user = at === -1 ? jid : jid.slice(0, at);
  return user.length > 0 ? user : null;
}

function phoneToNumber(phone: unknown): string | null {
  if (typeof phone !== "string") return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length > 0 ? digits : null;
}

function asRecord(payload: unknown): Record<string, unknown> {
  return payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
}

/** Alvo (`number` da Evolution) a partir de `jid` ou `phone`. Comum aos 3 tipos. */
function resolveNumber(p: Record<string, unknown>): string {
  const number = jidToNumber(p.jid) ?? phoneToNumber(p.phone);
  if (!number) throw new Error("comando de envio exige payload.jid ou payload.phone");
  return number;
}

/**
 * Traduz o payload de send_message para { number, text }. Lança se faltar alvo
 * ou texto — falha determinística (payload ruim), não sinal de saúde do número.
 */
export function resolveSendTarget(payload: unknown): SendTarget {
  const p = asRecord(payload);
  const number = resolveNumber(p);
  const text = firstString(p.text, p.message, p.body);
  if (!text) throw new Error("send_message exige payload.text");
  return { number, text };
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** 429 ou "rate-overlimit" no detalhe: o WhatsApp está freando ESTE número. */
export function isRateLimited(error: unknown): boolean {
  if (!(error instanceof EvolutionSendError)) return false;
  return error.status === 429 || /rate-overlimit/i.test(error.message);
}

/**
 * Processa UM comando de envio. Nunca lança por erro de negócio: cada caminho
 * fecha o comando (completeCommand) e devolve o resultado, menos dois, em que não
 * se sabe se a mensagem saiu: a Evolution não respondeu (`unconfirmed`), e banco
 * fora na hora de gravar o desfecho, que propaga. Neles o comando fica sem desfecho,
 * o lease vence e requeue_expired_commands o fecha com aviso, sem mandar de novo:
 * post faltando dá para postar outra vez, post repetido no grupo não dá para tirar.
 *
 * Quando se sabe, o desfecho é gravado mesmo que a contagem (recordSend,
 * recordSendFailure) falhe; o erro dela propaga depois, para o log.
 *
 * Ordem no caminho feliz: sendText → recordSend (conta/estica o gate) →
 * completeCommand(true). record_send antes do complete garante que a janela já contou.
 */
export async function sendFromCommand(row: EngineCommandRow, deps: SendDeps): Promise<SendOutcome> {
  // claim_send_commands já filtra type e prontidão; estas checagens são defensivas.
  if (!(SEND_TYPES as readonly string[]).includes(row.type)) {
    await deps.completeCommand(row.command_id, false, `tipo inesperado: ${row.type}`);
    return { status: "failed", reason: "unexpected-type" };
  }
  if (!row.instance_id) {
    await deps.completeCommand(row.command_id, false, "comando sem instance_id");
    return { status: "failed", reason: "no-instance" };
  }

  // Monta o envio conforme o tipo. Tudo que for payload inválido falha ANTES de
  // tocar a rede e NÃO conta como falha do número (não é sinal de soft-ban).
  let send: (instanceName: string) => Promise<void>;
  try {
    const p = asRecord(row.payload);
    const number = resolveNumber(p);
    const mentionAll = p.mentionAll === true;

    if (row.type === POLL_TYPE) {
      const question = firstString(p.question, p.name);
      const options = Array.isArray(p.options)
        ? p.options.filter((o): o is string => typeof o === "string" && o.length > 0)
        : [];
      if (!question) throw new Error("send_poll exige payload.question");
      // O WhatsApp exige no mínimo 2 alternativas — falhar aqui evita um 400 da Evolution.
      if (options.length < 2) throw new Error("send_poll exige ao menos 2 opções");
      send = (name) => deps.sendPoll(name, number, { question, options });
    } else if (row.type === MEDIA_TYPE) {
      const mediaId = firstString(p.mediaId, p.media_id);
      if (!mediaId) throw new Error("send_media exige payload.mediaId");
      const caption = firstString(p.caption, p.text, p.message) ?? undefined;
      // Checagem de tenant obrigatória: o mediaId é o storage path codificado,
      // não um segredo — sem isto um comando forjado leria mídia de outro tenant.
      const storagePath = resolveMediaPath(mediaId, row.tenant_id);
      if (!storagePath) throw new Error("mediaId inválido ou de outro tenant");
      const ext = extOf(storagePath);
      const audio = AUDIO_EXT.has(ext);
      const docMime = DOC_MIME[ext];
      const rawType = firstString(p.mediaType, p.media_type) ?? "image";
      const mediatype: SendMediaInput["mediatype"] = docMime ? "document" : rawType === "video" ? "video" : "image";
      // Nome que o lojista subiu (o fan-out manda `fileName` desde 20261015120000);
      // sem ele o grupo veria o UUID do storage.
      const doc = docMime
        ? { fileName: firstString(p.fileName, p.mediaName) ?? `arquivo.${ext}`, mimetype: docMime }
        : {};
      send = async (name) => {
        // Assinada agora, não no enqueue: a fila pode ter segurado isto por horas.
        const url = await deps.signedMediaUrl(storagePath);
        if (!url) throw new Error("mídia não encontrada no storage");
        if (audio) await deps.sendAudio(name, number, { audio: url });
        else await deps.sendMedia(name, number, { media: url, mediatype, caption, mentionAll, ...doc });
      };
    } else {
      const text = firstString(p.text, p.message, p.body);
      if (!text) throw new Error("send_message exige payload.text");
      send = (name) => deps.sendText(name, number, text, { mentionAll });
    }
  } catch (err) {
    await deps.completeCommand(row.command_id, false, errMessage(err));
    return { status: "failed", reason: "bad-payload" };
  }

  let instanceName: string | null;
  try {
    instanceName = await deps.instanceName(row.instance_id);
  } catch (err) {
    // Banco fora antes do envio: nada saiu, então volta para a fila.
    await deps.completeCommand(row.command_id, false, errMessage(err));
    return { status: "failed", reason: "instance-lookup" };
  }
  if (!instanceName) {
    await deps.completeCommand(row.command_id, false, "instância sem provider_instance_id");
    return { status: "failed", reason: "no-provider-name" };
  }

  try {
    await send(instanceName);
  } catch (err) {
    // O retry/backoff é só de quem não saiu. A falha de envio alimenta o breaker do número nos dois casos.
    const unconfirmed = err instanceof EvolutionSendError && err.unconfirmed;
    if (!unconfirmed) await deps.completeCommand(row.command_id, false, errMessage(err));
    await deps.recordSendFailure(row.instance_id, row.tenant_id, isRateLimited(err));
    return { status: "failed", reason: unconfirmed ? "unconfirmed" : "send-error" };
  }

  try {
    await deps.recordSend(row.instance_id, row.tenant_id);
  } finally {
    await deps.completeCommand(row.command_id, true);
  }
  return { status: "sent" };
}
