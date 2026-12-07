import type { ChaveDoModelo } from "@/lib/chat/modelos";
import type { Ajustes, Aparencia, ChatFlow, Pendencia } from "@/lib/chat/tipos";
import { conferidoHa, numero } from "@/lib/painel/grupos";

/**
 * O painel do Chat do site (PR 7): tipos das respostas das rotas `/api/chat-do-site`, as constantes e os
 * textos da lista. Puro e sem zod: a tela importa daqui. A store e as rotas também.
 */

export const MAX_CHATS_POR_LOJA = 20;
/** O mesmo teto do CHECK `chat_flows_dominios_limite`. */
export const MAX_DOMINIOS = 10;
/** O CHECK de `chat_flows.name`. */
export const NOME_MAX = 80;

export const ABAS_DO_CHAT = ["roteiro", "aparencia", "instalar", "conversas"] as const;
export type AbaDoChat = (typeof ABAS_DO_CHAT)[number];

/** `?aba=` da rota do editor; qualquer outra coisa cai no roteiro. */
export function abaDoChat(valor: string | null | undefined): AbaDoChat {
  return (ABAS_DO_CHAT as readonly string[]).includes(valor ?? "") ? (valor as AbaDoChat) : "roteiro";
}

/** `chat_flows.status`. */
export type SituacaoDoChat = "draft" | "published" | "paused";

export const ROTULO_DA_SITUACAO: Record<SituacaoDoChat, string> = {
  draft: "Rascunho",
  published: "No ar",
  paused: "Pausado",
};

/** Números dos últimos 7 dias de um chat. `null` até o PR 10 (a lista mostra "—"). */
export type NumerosDoChat = { conversas: number; qualificados: number; ultimaConversa: string | null };

/** Uma linha de "Seus chats" (`GET /api/chat-do-site`). */
export type ResumoDoChat = {
  id: string;
  publicId: string;
  nome: string;
  situacao: SituacaoDoChat;
  /** `null` = nunca publicado. */
  versaoPublicada: number | null;
  dominios: string[];
  /** Blocos `pergunta` do rascunho. */
  perguntas: number;
  /** Finais `desqualificado` do rascunho. */
  finaisDesqualificados: number;
  criadoEm: string;
  atualizadoEm: string;
  numeros: NumerosDoChat | null;
};

/** O chat inteiro, para o editor (`GET /api/chat-do-site/[id]`). */
export type ChatDoPainel = {
  id: string;
  publicId: string;
  nome: string;
  situacao: SituacaoDoChat;
  versaoPublicada: number | null;
  /** Trava otimista: todo `PATCH` manda o `rev` que leu. */
  rev: number;
  rascunho: ChatFlow;
  aparencia: Aparencia;
  ajustes: Ajustes;
  dominios: string[];
  campaignId: string | null;
  criadoEm: string;
  atualizadoEm: string;
};

export type RespostaDaListaDeChats = { chats: ResumoDoChat[] };
export type RespostaDoChat = { chat: ChatDoPainel; pendencias: Pendencia[] };
export type CorpoDoNovoChat = { modelo: ChaveDoModelo; nome?: string };
export type RespostaDoNovoChat = { id: string };

/** Corpo do `PATCH`: `rev` e pelo menos um pedaço. `pausado` só alterna `published` ↔ `paused`. */
export type CorpoDoPatchDoChat = {
  rev: number;
  nome?: string;
  rascunho?: ChatFlow;
  aparencia?: Aparencia;
  ajustes?: Ajustes;
  dominios?: string[];
  campaignId?: string | null;
  pausado?: boolean;
};
export type RespostaDoPatchDoChat = { rev: number };

export type CodigoDoErroDoChat = "chat_disabled" | "rev" | "nunca_publicado" | "publicado" | "limite";
/** Erro das rotas do painel. Os 401/403 de sessão e da vendedora saem em texto, como no resto do painel. */
export type ErroDoChat = { error: string; code?: CodigoDoErroDoChat; campo?: string };

export const TEXTO_DO_ERRO_DO_CHAT = {
  naoEncontrado: "Chat não encontrado.",
  rev: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.",
  nuncaPublicado: "Publique o chat antes de pausar.",
  publicado: "Chat que já foi publicado não pode ser apagado. Pause o chat.",
  limite: `Você chegou ao limite de ${MAX_CHATS_POR_LOJA} chats. Apague um rascunho para criar outro.`,
} as const;

/** Nome que o chat ganha quando o `POST` vem sem `nome`. */
export const NOME_PADRAO: Record<ChaveDoModelo, string> = {
  "pre-atendimento-atacado": "Pré-atendimento atacado",
  simples: "Chat simples",
  "em-branco": "Chat novo",
};

/** Perguntas e finais que param. Tolera rascunho fora do formato: a lista nunca cai por causa de um chat. */
export function contagemDoRoteiro(bruto: unknown): { perguntas: number; finaisDesqualificados: number } {
  const nos = (bruto as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(nos)) return { perguntas: 0, finaisDesqualificados: 0 };
  let perguntas = 0;
  let finaisDesqualificados = 0;
  for (const no of nos as { type?: unknown; result?: unknown }[]) {
    if (no?.type === "pergunta") perguntas++;
    if (no?.type === "fim" && no.result === "desqualificado") finaisDesqualificados++;
  }
  return { perguntas, finaisDesqualificados };
}

function textoDasPerguntas(n: number): string {
  if (n === 0) return "Sem perguntas";
  return n === 1 ? "1 pergunta" : `${n} perguntas`;
}

/** Linha de baixo do nome na lista: "5 perguntas · 3 finais desqualificados"; rascunho: "Rascunho · 7 perguntas". */
export function linhaDoChat(r: Pick<ResumoDoChat, "situacao" | "perguntas" | "finaisDesqualificados">): string {
  const perguntas = textoDasPerguntas(r.perguntas);
  if (r.situacao === "draft") return `Rascunho · ${perguntas.charAt(0).toLowerCase()}${perguntas.slice(1)}`;
  if (r.finaisDesqualificados === 0) return perguntas;
  const finais = r.finaisDesqualificados === 1 ? "1 final desqualificado" : `${r.finaisDesqualificados} finais desqualificados`;
  return `${perguntas} · ${finais}`;
}

/** Coluna "Instalado em": o primeiro site autorizado. */
export function instaladoEm(dominios: string[]): string {
  if (dominios.length === 0) return "ainda não instalado";
  return dominios.length === 1 ? dominios[0] : `${dominios[0]} e mais ${dominios.length - 1}`;
}

/** As quatro colunas de número. Sem números (até o PR 10), "—" em todas. */
export function numerosDaLinha(
  n: NumerosDoChat | null,
  agora: Date,
): { conversas: string; qualificados: string; passam: string; ultimaConversa: string } {
  if (!n) return { conversas: "—", qualificados: "—", passam: "—", ultimaConversa: "—" };
  return {
    conversas: numero(n.conversas),
    qualificados: numero(n.qualificados),
    passam: n.conversas > 0 ? `${Math.round((n.qualificados / n.conversas) * 100)}%` : "—",
    ultimaConversa: conferidoHa(n.ultimaConversa, agora) || "—",
  };
}

/** Linha de baixo do título no editor. */
export function situacaoNoCabecalho(c: Pick<ChatDoPainel, "situacao" | "dominios">): string {
  if (c.situacao === "draft") return "Rascunho · ainda não publicado";
  if (c.situacao === "paused") return "Pausado · o chat não abre nos sites";
  return c.dominios.length > 0 ? `No ar em ${instaladoEm(c.dominios)}` : "No ar · ainda não instalado";
}
