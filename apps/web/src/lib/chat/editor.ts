// apps/web/src/lib/chat/editor.ts
import type { ChatDoPainel, CorpoDoPatchDoChat, ErroDoChat } from "@/lib/chat/painel";

/**
 * Regras puras do editor do chat (PR 7; os PRs 8, 9 e 10 usam). O editor guarda a última versão salva
 * (`ChatDoPainel`, com `rev`) e a edição local (`EdicaoDoChat`); salvar manda só os pedaços que mudaram.
 */

/** O que as abas editam. `situacao` não: pausar e publicar são ações, não edição. */
export type EdicaoDoChat = Pick<ChatDoPainel, "nome" | "rascunho" | "aparencia" | "ajustes" | "dominios" | "campaignId">;
export type PedacoDoChat = keyof EdicaoDoChat;

const PEDACOS: PedacoDoChat[] = ["nome", "rascunho", "aparencia", "ajustes", "dominios", "campaignId"];

function copia<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Edição nova a partir do salvo: cópia funda, mexer nela não mexe no salvo. */
export function edicaoDe(c: ChatDoPainel): EdicaoDoChat {
  return copia({
    nome: c.nome,
    rascunho: c.rascunho,
    aparencia: c.aparencia,
    ajustes: c.ajustes,
    dominios: c.dominios,
    campaignId: c.campaignId,
  });
}

/** Os pedaços que mudaram, no formato do corpo do `PATCH` (sem `rev`). Vazio = nada a salvar. */
export function mudancaDe(salvo: ChatDoPainel, e: EdicaoDoChat): Omit<CorpoDoPatchDoChat, "rev"> {
  const m: Record<string, unknown> = {};
  for (const p of PEDACOS) {
    if (JSON.stringify(salvo[p]) !== JSON.stringify(e[p])) m[p] = e[p];
  }
  return m as Omit<CorpoDoPatchDoChat, "rev">;
}

export function estaSujo(salvo: ChatDoPainel, e: EdicaoDoChat): boolean {
  return Object.keys(mudancaDe(salvo, e)).length > 0;
}

/** O salvo depois de um `PATCH` que deu certo: a edição mandada vira a versão salva, com o `rev` novo. */
export function aplicarSalvo(salvo: ChatDoPainel, enviado: Omit<CorpoDoPatchDoChat, "rev">, rev: number, agora: string): ChatDoPainel {
  const novo: ChatDoPainel = { ...salvo, ...copia(enviado), rev, atualizadoEm: agora };
  delete (novo as Partial<CorpoDoPatchDoChat>).pausado;
  if (enviado.pausado !== undefined) novo.situacao = enviado.pausado ? "paused" : "published";
  return novo;
}

export type ResultadoDoSalvar =
  | { tipo: "ok"; rev: number }
  | { tipo: "rev"; mensagem: string }
  | { tipo: "campo"; campo: string; mensagem: string }
  | { tipo: "erro"; mensagem: string };

export const FALHA_AO_SALVAR = "Não deu pra salvar. Tente de novo.";

/** A resposta do `PATCH` em algo que a tela sabe mostrar. 409 `rev` pede Recarregar; 400 com `campo` vai para a aba dona. */
export function resultadoDoSalvar(status: number, corpo: unknown): ResultadoDoSalvar {
  const c = (typeof corpo === "object" && corpo !== null ? corpo : {}) as Partial<ErroDoChat> & { rev?: unknown };
  if (status === 200 && Number.isInteger(c.rev)) return { tipo: "ok", rev: c.rev as number };
  const mensagem = typeof c.error === "string" && c.error ? c.error : FALHA_AO_SALVAR;
  if (status === 409 && c.code === "rev") return { tipo: "rev", mensagem };
  if (status === 400 && typeof c.campo === "string" && c.campo) return { tipo: "campo", campo: c.campo, mensagem };
  return { tipo: "erro", mensagem };
}

/** A aba que mostra o campo do erro: "rascunho.nodes.2" → roteiro; "dominios.0" e "campaignId" → instalar. */
export function abaDoCampo(campo: string): "roteiro" | "aparencia" | "instalar" | null {
  const raiz = campo.split(".", 1)[0];
  if (raiz === "rascunho" || raiz === "nome") return "roteiro";
  if (raiz === "aparencia") return "aparencia";
  if (raiz === "ajustes" || raiz === "dominios" || raiz === "campaignId") return "instalar";
  return null;
}
