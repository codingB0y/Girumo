import { alternativesOf, choiceFromPayload, matchChoice } from "@/lib/ig/flow/choices";
import { botaoDoLembrete, buttonOut, choiceOut, gotoButtons, MAX_BUTTONS, type FlowDef, type FlowOut, type MessageNode } from "@/lib/ig/flow/types";
import { matchKeyword, normalizeForMatch } from "@/lib/ig/match-keyword";
import type { MensagemRecebida } from "@/lib/ig/webhook/events";
import { payloadDoBotao, payloadDoLembrete, type Retomada } from "./advance";

const MAX_VALOR = 200;
/** Formato do payload das nossas respostas rápidas: `<run>:<bloco>:<i>`. */
const RESPOSTA_RAPIDA = /^[^:]+:[^:]+:\d+$/;
/** Formato do payload dos botões de ir: `<run>:<bloco>:b<i>`. */
const TOQUE_DE_BOTAO = /^[^:]+:[^:]+:b\d$/;
/** Formato do payload do botão próprio do lembrete: `<run>:<bloco>:lembrete`. */
const TOQUE_DE_LEMBRETE = /^[^:]+:[^:]+:lembrete$/;

/** O botão que o toque escolheu; `null` se o payload é de outro run ou bloco. */
function botaoDoPayload(payload: string, runId: string, nodeId: string): number | null {
  const prefixo = `${runId}:${nodeId}:b`;
  if (!payload.startsWith(prefixo)) return null;
  const resto = payload.slice(prefixo.length);
  return /^\d$/.test(resto) && Number(resto) < MAX_BUTTONS ? Number(resto) : null;
}

/**
 * Ela tocou no botão próprio do lembrete, ou digitou o rótulo dele? Digitado, a resposta à pergunta vale mais: não pode
 * casar com nenhuma opção dela, e onde qualquer texto é resposta só o rótulo inteiro conta.
 */
function aceitouOLembrete(no: MessageNode, runId: string, payload: string | undefined, texto: string): boolean {
  const rotulo = botaoDoLembrete(no);
  if (!rotulo?.trim()) return false;
  if (payload) return payload === payloadDoLembrete(runId, no.id);
  const escolhas = [...gotoButtons(no).map((i) => no.buttons?.[i]?.label ?? ""), ...(no.choices ?? [])].flatMap(alternativesOf);
  const respostas = [...escolhas, ...(no.wait?.keywords ?? [])].filter((r) => r.trim());
  if (matchKeyword(texto, [...respostas, no.button ?? ""].filter(Boolean)) !== null) return false;
  return respostas.length > 0 ? matchKeyword(texto, [rotulo]) !== null : normalizeForMatch(texto) === normalizeForMatch(rotulo);
}

/**
 * Qual saída a resposta da pessoa toma no bloco que esperava (spec §4.1), ou `null` = não libera
 * o bloco (o run segue esperando e o direct cai no caminho normal).
 */
export function decidirRetomada(def: FlowDef, no: MessageNode, runId: string, ev: MensagemRecebida): Retomada | null {
  const texto = (ev.message.text ?? "").trim();
  const choices = no.choices ?? [];
  const guardar = (valor: string) => (no.saveTo && valor ? { campo: no.saveTo, valor } : undefined);

  const payload = ev.metadata?.postbackPayload;
  // O valor não vai para a ficha: quem aceita o lembrete não respondeu à pergunta.
  if (aceitouOLembrete(no, runId, payload, texto)) return { nodeId: no.id, out: "reminder" };
  // Lembrete de outro bloco, ou que perdeu o botão: não é resposta a esta pergunta.
  if (payload && TOQUE_DE_LEMBRETE.test(payload)) return null;

  const idas = gotoButtons(no);
  if (idas.length > 0) {
    const doToque = payload ? botaoDoPayload(payload, runId, no.id) : null;
    // Toque num botão de outro run ou bloco: não é resposta a esta mensagem.
    if (payload && (doToque === null || !idas.includes(doToque)) && (RESPOSTA_RAPIDA.test(payload) || TOQUE_DE_BOTAO.test(payload))) return null;
    // Digitou o rótulo em vez de tocar: vale como o toque.
    const digitado = matchChoice(texto, idas.map((i) => no.buttons?.[i]?.label ?? ""));
    const i = doToque !== null && idas.includes(doToque) ? doToque : digitado !== null ? idas[digitado] : null;
    if (i !== null) return { nodeId: no.id, out: buttonOut(i), guardar: guardar(no.buttons?.[i]?.label ?? "") };
    if (!def.edges.some((e) => e.from === no.id && e.out === "other")) return null;
    return { nodeId: no.id, out: "other", guardar: guardar(texto.slice(0, MAX_VALOR)) };
  }

  if (choices.length > 0) {
    const doToque = payload ? choiceFromPayload(payload, runId, no.id) : null;
    // Toque numa resposta rápida de outro run ou bloco (chip velho): não é resposta a esta pergunta.
    if (payload && doToque === null && RESPOSTA_RAPIDA.test(payload)) return null;
    const i = doToque ?? matchChoice(texto, choices);
    if (i !== null) return { nodeId: no.id, out: choiceOut(i), guardar: guardar(choices[i]) };
    // `other` sem ligação: o robô continua esperando uma resposta que case.
    if (!def.edges.some((e) => e.from === no.id && e.out === "other")) return null;
    return { nodeId: no.id, out: "other", guardar: guardar(texto.slice(0, MAX_VALOR)) };
  }

  if (!libera(no, runId, ev)) return null;
  return { nodeId: no.id, out: "replied", guardar: guardar(texto.slice(0, MAX_VALOR)) };
}

/** Sem escolhas: toque no botão do bloco, ou uma das palavras (sem palavras = qualquer resposta). */
function libera(no: MessageNode, runId: string, ev: MensagemRecebida): boolean {
  if (ev.metadata?.postbackPayload === payloadDoBotao(runId, no.id)) return true;
  const palavras = (no.wait?.keywords ?? []).filter((k) => k.trim());
  return palavras.length === 0 || matchKeyword(ev.message.text ?? "", palavras) !== null;
}

export type DiagnosticoDaRetomada = {
  node: string;
  saida: FlowOut | null;
  tamanho: number;
  /** Caracteres invisíveis (controle, formatação, espaço especial) em U+XXXX: mostra o que o texto tinha sem guardar o texto. */
  invisiveis: string[];
  toque: "nenhum" | "deste_bloco" | "de_outro" | "desconhecido";
  opcoes: number;
  /** Escolhas (ou botões de ir) que casaram sozinhas com o texto; mais de uma = ambíguo, vira `other`. */
  casaram: number[];
};

const INVISIVEL = /[\p{Cc}\p{Cf}\p{Zs}]/u;

/** O que decidiu a resposta da pessoa, para o log, sem o texto dela (o bug do "Sim" de 18/11 não reproduziu). */
export function diagnosticoDaRetomada(no: MessageNode, runId: string, ev: MensagemRecebida, saida: FlowOut | null): DiagnosticoDaRetomada {
  const texto = (ev.message.text ?? "").trim();
  const payload = ev.metadata?.postbackPayload;
  const idas = gotoButtons(no);
  const opcoes = idas.length ? idas.map((i) => ({ i, rotulo: no.buttons?.[i]?.label ?? "" })) : (no.choices ?? []).map((rotulo, i) => ({ i, rotulo }));
  const invisiveis = [...new Set([...texto].filter((c) => c !== " " && INVISIVEL.test(c)))];
  return {
    node: no.id,
    saida,
    tamanho: [...texto].length,
    invisiveis: invisiveis.map((c) => `U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`),
    toque: !payload ? "nenhum" : payload.startsWith(`${runId}:${no.id}:`) ? "deste_bloco" : [RESPOSTA_RAPIDA, TOQUE_DE_BOTAO, TOQUE_DE_LEMBRETE].some((r) => r.test(payload)) ? "de_outro" : "desconhecido",
    opcoes: opcoes.length,
    casaram: opcoes.filter((o) => matchChoice(texto, [o.rotulo]) !== null).map((o) => o.i),
  };
}

/** Saída de reserva quando o run já foi reivindicado e a regra não decide mais (fluxo republicado no meio). */
export const saidaDeReserva = (no: MessageNode): FlowOut => (no.choices?.length || gotoButtons(no).length ? "other" : "replied");
