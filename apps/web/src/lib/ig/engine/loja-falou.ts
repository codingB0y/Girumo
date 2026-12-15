import type { InboxMessage } from "@/lib/ig/zernio-inbox";
import type { FluxoNoAr } from "./select-flow";

/** O que a conferência usa de cada mensagem da Zernio. */
export type MensagemDaConversa = Pick<InboxMessage, "direction" | "createdAt" | "message"> & { attachments: ReadonlyArray<{ type: string }> };

const UM_DIA_MS = 24 * 60 * 60_000;
/** Resposta que sai tão perto de uma mensagem dela é automática (do Instagram ou de outra ferramenta): ninguém digita tão rápido. */
const AUTOMATICA_MS = 10_000;

/** Os textos dos blocos no ar: mensagem igual a um deles é do robô (a resposta privada ao comentário não entra no índice). */
export function textosDosFluxos(fluxos: readonly FluxoNoAr[]): Set<string> {
  const textos = fluxos.flatMap((f) => f.published?.nodes ?? []).flatMap((n) => ["text" in n && n.text ? n.text.trim() : "", (n.type === "message" && n.reminder?.text.trim()) || ""]);
  return new Set(textos.filter(Boolean));
}

/** O convite sem botão leva o link numa linha depois do texto. */
const doRobo = (mensagem: string, textos: ReadonlySet<string>) => textos.has(mensagem.trim()) || textos.has(mensagem.replace(/\s*https?:\/\/\S+\s*$/, "").trim());

/**
 * Nas 24 h antes desta mensagem ela só mandou coisa sem texto (foto, vídeo, post, marcação) e o robô não falou? O direct
 * sem texto não abre fluxo, então ela ainda não foi atendida: a foto mandada antes do "oi" não é conversa em andamento.
 */
export function soMandouMidia(mensagens: readonly MensagemDaConversa[], i: { escreveuMs: number; textosDoRobo: ReadonlySet<string> }): boolean {
  return !mensagens.some((m) => {
    const em = Date.parse(m.createdAt);
    if (!(em < i.escreveuMs && em >= i.escreveuMs - UM_DIA_MS) || !m.message?.trim()) return false;
    return m.direction === "incoming" || doRobo(m.message, i.textosDoRobo);
  });
}

/**
 * Alguém da loja escreveu para ela de 24 h antes desta mensagem até agora? O que sai pelo app do Instagram não chega por
 * webhook, então o índice não sabe. Só conta gente: cartão com botões, texto de bloco e resposta automática ficam de fora.
 */
export function lojaFalou(mensagens: readonly MensagemDaConversa[], i: { escreveuMs: number; textosDoRobo: ReadonlySet<string> }): boolean {
  const recebidas = [i.escreveuMs, ...mensagens.filter((m) => m.direction === "incoming").map((m) => Date.parse(m.createdAt))];
  return mensagens.some((m) => {
    if (m.direction !== "outgoing") return false;
    const em = Date.parse(m.createdAt);
    if (!(em >= i.escreveuMs - UM_DIA_MS)) return false;
    if (m.attachments.some((a) => a.type === "template")) return false;
    if (m.message && doRobo(m.message, i.textosDoRobo)) return false;
    return !recebidas.some((r) => em >= r && em - r <= AUTOMATICA_MS);
  });
}
