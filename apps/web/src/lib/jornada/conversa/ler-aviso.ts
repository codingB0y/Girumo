import { codigosNoTexto } from "../codigo";
import type { AvisoDeConversa } from "./tipos";

/**
 * O aviso da Zernio, do corpo solto ao que a Jornada usa. PURO, e o único lugar que toca no texto da mensagem: ele entra
 * em `codigosNoTexto` e não sai daqui. Nada aqui lança nem escreve no log: um erro com um pedaço do corpo seria a cópia
 * que não pode existir.
 */

type Solto = Record<string, unknown>;
const objeto = (v: unknown): Solto => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Solto) : {});
const id = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max && /^[\w.:=@+-]+$/.test(v) ? v : null);

function data(v: unknown): Date | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type Envelope = {
  tipo: "mensagem" | "caiu" | "voltou";
  /** O id da conta na Zernio: é por ele que se acha a loja. */
  conta: string;
  em: Date | null;
};

/**
 * De quem é o aviso, sem olhar a mensagem. `null` = não é do WhatsApp ou não interessa. `account.disconnected` de propósito
 * (`intentional`) é a própria Girumo desligando, ou alguém no painel da Zernio: quem trata é a conferência do cron.
 */
export function lerEnvelope(corpo: unknown): Envelope | null {
  const c = objeto(corpo);
  if (c.test === true) return null;
  const conta = objeto(c.account);
  const contaId = id(conta.accountId, 64) ?? id(conta.id, 64);
  if (!contaId) return null;
  if (c.event === "message.received" || c.event === "message.sent") {
    return objeto(c.message).platform === "whatsapp" ? { tipo: "mensagem", conta: contaId, em: null } : null;
  }
  if (conta.platform !== "whatsapp") return null;
  if (c.event === "account.connected") return { tipo: "voltou", conta: contaId, em: data(c.timestamp) };
  if (c.event === "account.disconnected" && conta.disconnectionType === "unintentional") return { tipo: "caiu", conta: contaId, em: data(c.timestamp) };
  return null;
}

/** Grupo, lista, status e canal. A Meta diz que grupo não chega pela API: isto é a rede embaixo. */
const NAO_E_PESSOA = /@(g\.us|broadcast|newsletter)$|^status@|^\d{8,}-\d{8,}$|^120363\d{8,}$/;

function telefone(...candidatos: unknown[]): string | null {
  for (const v of candidatos) {
    const m = typeof v === "string" ? /^\+?(\d{10,15})$/.exec(v.trim()) : null;
    if (m) return `+${m[1]}`;
  }
  return null;
}

function anuncio(metadata: unknown): AvisoDeConversa["anuncio"] {
  const m = objeto(metadata);
  const r = objeto(m.referral);
  const adId = (r.source_type === "ad" ? id(r.source_id, 64) : null) ?? id(objeto(m.ad).adId, 64);
  const clique = id(r.ctwa_clid, 500);
  return adId || clique ? { adId, clique } : null;
}

/** O fim é onde o código é escrito. O WhatsApp aceita 65 mil letras; ler tudo não acha mais nada. */
const LETRAS_LIDAS = 4096;

/**
 * `null`: grupo, status, lista, amostra de teste, outra plataforma ou aviso torto. Foto e áudio sem texto **não** são
 * `null`: contam como mensagem, sem código (áudio é boa parte de um atendimento, e sem ele o tempo de resposta sairia errado).
 */
export function lerAviso(corpo: unknown, tenantId: string): AvisoDeConversa | null {
  const c = objeto(corpo);
  const m = objeto(c.message);
  const direcao = c.event === "message.received" ? "chegou" : c.event === "message.sent" ? "saiu" : null;
  if (!direcao || c.test === true || m.platform !== "whatsapp") return null;
  const conversa = objeto(c.conversation);
  const contato = id(conversa.id, 100) ?? id(m.conversationId, 100);
  const em = data(m.sentAt);
  if (!contato || !em) return null;
  // Na saída, `sender` é a própria loja: a outra ponta é a conversa.
  const remetente = direcao === "chegou" ? objeto(m.sender) : {};
  const pontas = [conversa.participantId, conversa.platformConversationId, remetente.id];
  if (pontas.some((p) => typeof p === "string" && NAO_E_PESSOA.test(p))) return null;
  return {
    tenantId,
    direcao,
    contato,
    telefone: telefone(remetente.phoneNumber, remetente.id, conversa.participantId),
    em,
    // O código que a cliente manda. Na resposta da loja ele é citação.
    codigos: direcao === "chegou" && typeof m.text === "string" ? codigosNoTexto(m.text.slice(-LETRAS_LIDAS)) : [],
    anuncio: direcao === "chegou" ? anuncio(c.metadata) : null,
  };
}
