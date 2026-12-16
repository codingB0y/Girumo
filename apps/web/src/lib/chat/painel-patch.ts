import { z } from "zod";

import { normalizarDominio } from "@/lib/chat/dominios";
import { MAX_DOMINIOS, NOME_MAX, type CorpoDoPatchDoChat } from "@/lib/chat/painel";
import { ajustesSchema, aparenciaSchema, roteiroSchema } from "@/lib/chat/schema";
import type { Ajustes, Aparencia, ChatFlow } from "@/lib/chat/tipos";

/** Teto do corpo do `PATCH`, lido como texto antes do parse. O roteiro sozinho vai até 128 KB na forma. */
export const CORPO_MAX = 256 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Envelope: cada pedaço é validado à parte, para o `campo` sair com o caminho dele ("rascunho.nodes.2.text"). */
const envelope = z.strictObject({
  // `chat_flows.rev` é integer e a store grava `rev + 1`.
  rev: z.number().int().positive().max(2147483646),
  nome: z.string().optional(),
  rascunho: z.unknown().optional(),
  aparencia: z.unknown().optional(),
  ajustes: z.unknown().optional(),
  dominios: z.array(z.string().max(300)).max(50).optional(),
  campaignId: z.string().nullable().optional(),
  pausado: z.boolean().optional(),
});

export const TEXTO_DO_PATCH = {
  corpo: "Pedido inválido.",
  vazio: "Nada para salvar.",
  nome: `O nome vai de 1 a ${NOME_MAX} caracteres.`,
  dominio: "Endereço de site inválido. Use só o domínio, como loja-exemplo.com.br.",
  dominios: `No máximo ${MAX_DOMINIOS} sites.`,
  campanha: "Campanha não encontrada.",
  link: "Link de campanha não encontrado.",
} as const;

export type LeituraDoPatch =
  | { ok: true; patch: CorpoDoPatchDoChat }
  | { ok: false; error: string; campo: string };

function caminho(raiz: string, e: z.ZodError): string {
  const resto = e.issues[0]?.path.map(String).join(".");
  return resto ? `${raiz}.${resto}` : raiz;
}

function recusa(error: string, campo: string): LeituraDoPatch {
  return { ok: false, error, campo };
}

/**
 * O corpo do `PATCH /api/chat-do-site/[id]`, validado pedaço a pedaço com os schemas do PR 2. O rascunho
 * passa se a FORMA passa, mesmo com pendência (quem barra pendência é o publicar, PR 8). Sites:
 * `normalizarDominio` em cada um, sem repetição, no máximo 10; um inválido recusa o pedido inteiro.
 * O que depende do banco (campanha e link do destino da loja) fica para a rota.
 */
export function lerPatchDoChat(bruto: unknown): LeituraDoPatch {
  const env = envelope.safeParse(bruto);
  if (!env.success) return recusa(TEXTO_DO_PATCH.corpo, env.error.issues[0]?.path.map(String).join(".") || "corpo");
  const e = env.data;
  const patch: CorpoDoPatchDoChat = { rev: e.rev };

  if (e.nome !== undefined) {
    const nome = e.nome.trim();
    if (nome.length < 1 || nome.length > NOME_MAX) return recusa(TEXTO_DO_PATCH.nome, "nome");
    patch.nome = nome;
  }
  if (e.rascunho !== undefined) {
    const r = roteiroSchema.safeParse(e.rascunho);
    if (!r.success) return recusa(r.error.issues[0]?.message ?? TEXTO_DO_PATCH.corpo, caminho("rascunho", r.error));
    patch.rascunho = r.data as ChatFlow;
  }
  if (e.aparencia !== undefined) {
    const a = aparenciaSchema.safeParse(e.aparencia);
    if (!a.success) return recusa(a.error.issues[0]?.message ?? TEXTO_DO_PATCH.corpo, caminho("aparencia", a.error));
    patch.aparencia = a.data as Aparencia;
  }
  if (e.ajustes !== undefined) {
    const a = ajustesSchema.safeParse(e.ajustes);
    if (!a.success) {
      const campo = caminho("ajustes", a.error);
      // O `ajustesSchema` do PR 2 já exige uuid no link preenchido; a mensagem sai a do painel.
      if (campo === "ajustes.destino.trackedLinkId") return recusa(TEXTO_DO_PATCH.link, campo);
      return recusa(a.error.issues[0]?.message ?? TEXTO_DO_PATCH.corpo, campo);
    }
    const ajustes = a.data as Ajustes;
    // Vazio é "ainda não escolheu" (o rascunho aceita); preenchido tem de ser uuid antes de ir ao banco.
    if (ajustes.destino.tipo === "grupo" && ajustes.destino.trackedLinkId !== "" && !UUID.test(ajustes.destino.trackedLinkId)) {
      return recusa(TEXTO_DO_PATCH.link, "ajustes.destino.trackedLinkId");
    }
    patch.ajustes = ajustes;
  }
  if (e.dominios !== undefined) {
    const dominios: string[] = [];
    for (const [i, bruto] of e.dominios.entries()) {
      const host = normalizarDominio(bruto);
      if (!host) return recusa(TEXTO_DO_PATCH.dominio, `dominios.${i}`);
      if (!dominios.includes(host)) dominios.push(host);
    }
    if (dominios.length > MAX_DOMINIOS) return recusa(TEXTO_DO_PATCH.dominios, "dominios");
    patch.dominios = dominios;
  }
  if (e.campaignId !== undefined) {
    if (e.campaignId !== null && !UUID.test(e.campaignId)) return recusa(TEXTO_DO_PATCH.campanha, "campaignId");
    patch.campaignId = e.campaignId;
  }
  if (e.pausado !== undefined) patch.pausado = e.pausado;

  if (Object.keys(patch).length === 1) return recusa(TEXTO_DO_PATCH.vazio, "corpo");
  return { ok: true, patch };
}

/** Link do destino `grupo` que a rota precisa conferir no banco; `null` quando não há o que conferir. */
export function linkDoDestino(patch: CorpoDoPatchDoChat): string | null {
  const d = patch.ajustes?.destino;
  return d?.tipo === "grupo" && d.trackedLinkId !== "" ? d.trackedLinkId : null;
}
