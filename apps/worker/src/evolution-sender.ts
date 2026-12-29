/**
 * Cliente HTTP mínimo da Evolution API v2.3.7 para ENVIO de texto (F4).
 *
 * É o transporte que substitui o `sock.sendMessage` do Baileys no cutover. O
 * ritmo anti-ban NÃO mora aqui — ele é aplicado no claim (claim_send_commands) e
 * no record_send. Aqui é só "manda esse texto por esta instância".
 *
 * `fetchImpl` é injetável para teste (sem rede). A apikey é credencial de
 * administração da stack; nunca é logada (ver log.ts / README.evolution.md).
 */

import { log } from "./log.js";

export class EvolutionSendError extends Error {
  /** 0 = sem resposta da Evolution; senão o HTTP status. */
  readonly status: number;
  /**
   * true = a mensagem PODE ter saído: a Evolution segue com o envio depois que a gente para de
   * esperar. Só tenta de novo quem sabe que não saiu (false), senão o grupo recebe o post repetido.
   */
  readonly unconfirmed: boolean;
  /**
   * true = o número travou, o worker religou, e mesmo assim o envio não voltou: ele ficou esperando na
   * conexão morta. Quase certo que não saiu, mas quem diz é o registro da Evolution (`lastFromUs`).
   */
  readonly stuck: boolean;

  constructor(status: number, detail?: string, unconfirmed = false, stuck = false) {
    super(`Envio pela Evolution falhou (${status})${detail ? `: ${detail}` : ""}`);
    this.name = "EvolutionSendError";
    this.status = status;
    this.unconfirmed = unconfirmed;
    this.stuck = stuck;
  }
}

export type SendTextOptions = { mentionAll?: boolean };

export type SendMediaInput = {
  /** URL alcançável pela Evolution (link assinado, reaproveitado entre grupos) ou base64. */
  media: string;
  mediatype: "image" | "video" | "document";
  caption?: string;
  mentionAll?: boolean;
  /** Só documento: nome que aparece no grupo e mimetype — sem eles a Evolution adivinha pela URL. */
  fileName?: string;
  mimetype?: string;
};

/**
 * Áudio que chega no grupo como nota de voz gravada na hora (PTT: microfone e
 * forma de onda), não como arquivo anexado. Nota de voz não tem legenda.
 */
export type SendAudioInput = {
  /** URL alcançável pela Evolution (link assinado, reaproveitado entre grupos) ou base64. */
  audio: string;
};

export type SendPollInput = {
  question: string;
  options: string[];
};

export interface EvolutionSender {
  sendText(instanceName: string, number: string, text: string, opts?: SendTextOptions): Promise<void>;
  sendMedia(instanceName: string, number: string, input: SendMediaInput): Promise<void>;
  sendAudio(instanceName: string, number: string, input: SendAudioInput): Promise<void>;
  sendPoll(instanceName: string, number: string, input: SendPollInput): Promise<void>;
  /**
   * Hora (ms) da última mensagem nossa que a Evolution registrou neste grupo, mandada por aqui ou pelo
   * celular da loja; null = nenhuma. Ela só registra o que o WhatsApp aceitou. Lança se não responder.
   */
  lastFromUs(instanceName: string, groupJid: string): Promise<number | null>;
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type EvolutionSenderConfig = {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  stuckAfterMs?: number;
  /** Injetável para teste; default é o fetch global. */
  fetchImpl?: FetchLike;
};

/**
 * Envio calado por este tempo = conexão do número travada: a Evolution segue dizendo `open`, mas não
 * manda nem recebe nada até o WhatsApp derrubá-la, uns 50 min depois. O normal é 6 s, e passar de 15 s é raro.
 */
export const STUCK_AFTER_MS = 45_000;

/**
 * Depois de religar, o envio preso leva até 60 s para voltar como erro da Evolution, que dá para tentar
 * de novo: é o prazo em que o Baileys desiste de uma consulta ao WhatsApp. Abaixo dos 2 min do lease
 * (claim_send_commands), com folga para gravar o desfecho.
 *
 * ponytail: enquanto um número trava, o loop de envio espera por ele e os outros esperam junto.
 * Com muitas lojas postando ao mesmo tempo, dar um loop por número.
 */
export const SEND_TIMEOUT_MS = 110_000;

/** Se religar não resolveu, insistir só faz o número cair e voltar à toa. */
export const RESTART_COOLDOWN_MS = 10 * 60_000;

/** Perguntar e religar não pode comer o prazo do envio que está esperando. */
const INSTANCE_CALL_TIMEOUT_MS = 5_000;

/** O registro de mensagens não tem índice por grupo: a Evolution lê todas as do número (0,6 s em um milhão). */
const RECORD_CALL_TIMEOUT_MS = 30_000;

type InstanceReply = {
  error?: boolean;
  instance?: { state?: string };
  messages?: { records?: { messageTimestamp?: number }[] };
};

/** A conexão nem abriu: a Evolution não recebeu o pedido. */
const NEVER_REACHED = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/** 502/504 do gateway na hora = Evolution fora do ar (reiniciando). Depois disto, ela caiu com o pedido na mão. */
const GATEWAY_REFUSAL_MS = 5_000;

/**
 * A Evolution manda e só depois grava no banco dela. Se gravar falha, ela responde 400 com o nome do erro
 * do Prisma, e o post já está no grupo. Banco fora ANTES de mandar volta 500, sem esse nome.
 */
const SENT_BUT_NOT_SAVED = /"PrismaClient\w+Error/;

/**
 * Extrai uma mensagem curta do corpo de erro sem despejar o corpo inteiro
 * (a resposta da Evolution pode conter dados da instância).
 */
function safeDetail(body: string): string {
  return body.slice(0, 200);
}

export function createEvolutionSender(config: EvolutionSenderConfig): EvolutionSender {
  const baseUrl = config.baseUrl.replace(/\/+$/, "");
  const doFetch: FetchLike = config.fetchImpl ?? ((input, init) => fetch(input, init));
  const timeoutMs = config.timeoutMs ?? SEND_TIMEOUT_MS;
  const restartedAt = new Map<string, number>();

  /** Pergunta ou ordem sobre o número. A Evolution recusa com 200: `error: true` no restart, `null` nos ajustes. */
  async function instanceCall(
    method: "GET" | "POST",
    path: string,
    instanceName: string,
    body?: unknown,
    callTimeoutMs = INSTANCE_CALL_TIMEOUT_MS,
  ): Promise<InstanceReply> {
    const response = await doFetch(`${baseUrl}${path}/${encodeURIComponent(instanceName)}`, {
      method,
      headers: { apikey: config.apiKey, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(callTimeoutMs),
    });
    const reply = response.ok ? ((await response.json()) as InstanceReply | null) : null;
    if (!reply || reply.error) throw new Error(`${path} recusado (${response.status})`);
    return reply;
  }

  /**
   * Religa só a conexão deste número (a sessão continua, não pede QR Code) COM o envio ainda esperando:
   * o que estava preso volta como erro ("Connection Closed") e a fila manda de novo, uma vez só.
   * Religar e desistir do envio não serve: ele ainda pode sair pela conexão nova. Devolve se religou.
   */
  async function restartIfStuck(instanceName: string): Promise<boolean> {
    if (Date.now() - (restartedAt.get(instanceName) ?? -Infinity) < RESTART_COOLDOWN_MS) return false;
    const { instance } = await instanceCall("GET", "/instance/connectionState", instanceName);
    if (instance?.state !== "open") return false; // já está religando, ou esperando o QR Code
    // A Evolution lê os ajustes no banco dela antes de reconectar. Com esse banco fora, o envio também fica
    // calado, e religar mataria o número: ele perde a reconexão e segue `open` até reiniciarem a Evolution.
    await instanceCall("GET", "/settings/find", instanceName);
    restartedAt.set(instanceName, Date.now());
    await instanceCall("POST", "/instance/restart", instanceName);
    log.warn("número travado na Evolution: conexão religada", { instance_name: instanceName });
    return true;
  }

  /** POST comum a todos os envios: sem resposta vira status 0; !ok vira o status HTTP. */
  async function post(action: string, instanceName: string, body: unknown): Promise<void> {
    const startedAt = Date.now();
    let restarted = false;
    const stuck = setTimeout(() => {
      restartIfStuck(instanceName).then(
        (done) => {
          restarted = done;
        },
        (error: unknown) =>
          log.warn("não deu para religar o número", { instance_name: instanceName, error: String(error) }),
      );
    }, config.stuckAfterMs ?? STUCK_AFTER_MS);
    let response: Response;
    try {
      response = await doFetch(`${baseUrl}/message/${action}/${encodeURIComponent(instanceName)}`, {
        method: "POST",
        headers: {
          apikey: config.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const { name, cause } = error as { name?: string; cause?: { code?: string } };
      const code = cause?.code ?? "";
      // Conexão cortada no meio não conta como presa: a Evolution pode ter caído logo depois de mandar.
      throw new EvolutionSendError(0, code || name, !NEVER_REACHED.has(code), restarted && name === "TimeoutError");
    } finally {
      clearTimeout(stuck);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      const droppedMidway = [502, 504].includes(response.status) && Date.now() - startedAt > GATEWAY_REFUSAL_MS;
      throw new EvolutionSendError(
        response.status,
        safeDetail(detail),
        droppedMidway || SENT_BUT_NOT_SAVED.test(detail),
      );
    }
  }

  return {
    async sendText(instanceName, number, text, opts) {
      // Contrato v2.3.7 VERIFICADO no smoke da F1: { number, text } no topo.
      // `number` = número (dígitos) para pessoa, ou o jid inteiro (…@g.us) para
      // grupo — ver send-command.ts.
      await post("sendText", instanceName, {
        number,
        text,
        ...(opts?.mentionAll ? { mentionsEveryOne: true } : {}),
      });
    },

    async sendMedia(instanceName, number, input) {
      // ⚠️ NÃO verificado contra a instância real ainda (o smoke da F1 só exercitou
      // sendText). Os nomes de campo seguem a API v2 documentada. Se o smoke e2e
      // acusar 400, o ajuste é AQUI — nada fora deste módulo depende do shape.
      await post("sendMedia", instanceName, {
        number,
        mediatype: input.mediatype,
        media: input.media,
        ...(input.caption ? { caption: input.caption } : {}),
        ...(input.fileName ? { fileName: input.fileName } : {}),
        ...(input.mimetype ? { mimetype: input.mimetype } : {}),
        ...(input.mentionAll ? { mentionsEveryOne: true } : {}),
      });
    },

    async sendAudio(instanceName, number, input) {
      // sendWhatsAppAudio (não sendMedia/audio): é o endpoint que manda como PTT.
      // `encoding: true` faz a Evolution converter pra ogg/opus — sem isso um mp3
      // vira arquivo de música em vez de nota de voz.
      // ⚠️ Mesmo aviso do sendMedia — shape a confirmar no smoke e2e.
      await post("sendWhatsAppAudio", instanceName, {
        number,
        audio: input.audio,
        encoding: true,
      });
    },

    async sendPoll(instanceName, number, input) {
      // ⚠️ Mesmo aviso do sendMedia — shape a confirmar no smoke e2e.
      await post("sendPoll", instanceName, {
        number,
        name: input.question,
        selectableCount: 1,
        values: input.options,
      });
    },

    async lastFromUs(instanceName, groupJid) {
      // Contrato conferido na v2.3.7: `offset` é o tamanho da página, e a mais nova vem primeiro.
      const reply = await instanceCall(
        "POST",
        "/chat/findMessages",
        instanceName,
        { where: { key: { remoteJid: groupJid, fromMe: true } }, offset: 1 },
        RECORD_CALL_TIMEOUT_MS,
      );
      if (!reply.messages) throw new Error("/chat/findMessages sem registro");
      const seconds = reply.messages.records?.[0]?.messageTimestamp;
      return typeof seconds === "number" ? seconds * 1_000 : null;
    },
  };
}
