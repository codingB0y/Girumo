// apps/web/src/lib/chat/publicar.ts
import type { Ajustes, ChatFlow, Pendencia } from "@/lib/chat/tipos";
import { pendenciasDoRoteiro } from "@/lib/chat/validar";
import { whatsappSendLinks } from "@/lib/links/deep-link";

/**
 * Publicar e testar (PR 8): o que barra a publicação além do roteiro, e as respostas das duas rotas.
 * Puro: a rota, a store e a tela importam daqui. Importa `validar.ts` (zod): não entra no pacote do navegador.
 */

/** `POST /api/chat-do-site/[id]/publicar` → 200. `nova: false` = o rascunho é igual à versão no ar, nada gravado. */
export type RespostaDoPublicar = { versao: number; rev: number; nova: boolean };
/** 422 do publicar. */
export type ErroDoPublicar = { error: string; code: "pendencias"; pendencias: Pendencia[] };
/** `POST /api/chat-do-site/[id]/teste` → 200. */
export type RespostaDoTeste = { url: string };

export const TEXTO_DO_PUBLICAR = {
  pendencias: "Ainda tem pendências no roteiro. Resolva antes de publicar.",
  semNumero: "Falta o número do WhatsApp da vendedora (aba Instalar).",
  semGrupo: "Falta escolher o link do grupo (aba Instalar).",
  semSite: "Nenhum site autorizado: o chat só abre pelo link direto e na conversa de teste.",
} as const;

/**
 * Pendências que vêm dos ajustes, não do roteiro: destino `whatsapp` sem número que dê link (o mesmo
 * `whatsappSendLinks` do `concluir`), destino `grupo` sem link e nenhum site autorizado (só aviso).
 */
export function pendenciasDaPublicacao(c: { ajustes: Ajustes; dominios: readonly string[] }): Pendencia[] {
  const p: Pendencia[] = [];
  const d = c.ajustes.destino;
  if (d.tipo === "whatsapp" && whatsappSendLinks(d.numero, "") === null) {
    p.push({ nivel: "erro", codigo: "destino-whatsapp", no: null, texto: TEXTO_DO_PUBLICAR.semNumero });
  }
  if (d.tipo === "grupo" && !d.trackedLinkId) {
    p.push({ nivel: "erro", codigo: "destino-grupo", no: null, texto: TEXTO_DO_PUBLICAR.semGrupo });
  }
  if (c.dominios.length === 0) p.push({ nivel: "aviso", codigo: "sem-site", no: null, texto: TEXTO_DO_PUBLICAR.semSite });
  return p;
}

/** Tudo o que o "Publicar" olha, erros antes dos avisos. A tela usa com a edição; a store, com o salvo. */
export function pendenciasParaPublicar(c: { rascunho: ChatFlow; ajustes: Ajustes; dominios: readonly string[] }): Pendencia[] {
  const todas = [...pendenciasDoRoteiro(c.rascunho), ...pendenciasDaPublicacao(c)];
  return [...todas.filter((p) => p.nivel === "erro"), ...todas.filter((p) => p.nivel === "aviso")];
}

/** JSON com as chaves em ordem: o `jsonb` do banco não guarda a ordem em que as chaves foram escritas. */
function canonico(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonico);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(o)
        .filter((k) => o[k] !== undefined)
        .sort()
        .map((k) => [k, canonico(o[k])]),
    );
  }
  return v;
}

/** O rascunho é igual à versão publicada? Igual → publicar não grava versão nova. */
export function mesmoRoteiro(a: ChatFlow, b: ChatFlow): boolean {
  return JSON.stringify(canonico(a)) === JSON.stringify(canonico(b));
}

/**
 * O `rev` que vale depois do `salvar()` do editor: o `PATCH` grava `rev + 1` (`salvarChat`), e nada a salvar
 * não muda o `rev`. A tela publica logo depois de salvar e o estado do React ainda não trocou. Se a conta
 * errar, o publicar responde 409 `rev` e nada é gravado.
 */
export function revDepoisDeSalvar(rev: number, sujo: boolean): number {
  return sujo ? rev + 1 : rev;
}
