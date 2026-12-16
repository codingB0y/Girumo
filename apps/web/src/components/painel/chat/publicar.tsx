// apps/web/src/components/painel/chat/publicar.tsx
"use client";

import React, { useState } from "react";

import { useToast } from "@/components/toast";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import {
  pendenciasParaPublicar,
  revDepoisDeSalvar,
  TEXTO_DO_PUBLICAR,
  type ErroDoPublicar,
  type RespostaDoPublicar,
  type RespostaDoTeste,
} from "@/lib/chat/publicar";
import { podePublicar } from "@/lib/chat/validar";
import { authenticatedFetch } from "@/lib/supabase/client";

import { ESTILO } from "./roteiro-blocos";
import type { EditorDoChat } from "./use-editor-do-chat";

const PRIMARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${ESTILO.foco}`;

const FALHA_AO_PUBLICAR = "Não deu pra publicar. Tente de novo.";
const FALHA_AO_TESTAR = "Não deu pra abrir a conversa de teste. Tente de novo.";

function ehRespostaDoPublicar(v: unknown): v is RespostaDoPublicar {
  const c = v as Partial<RespostaDoPublicar> | null;
  return Number.isInteger(c?.versao) && Number.isInteger(c?.rev) && typeof c?.nova === "boolean";
}

/** "Testar conversa" e "Publicar alterações", na barra de ações da casca (`AcoesDoChat`). */
export function BotoesDePublicar({ editor }: { editor: EditorDoChat }) {
  const toast = useToast();
  const [ocupado, setOcupado] = useState<"testar" | "publicar" | null>(null);
  const { salvo, edicao } = editor;
  if (!salvo || !edicao) return null;
  const chat = salvo;
  const pendencias = pendenciasParaPublicar(edicao);
  const bloqueado = !podePublicar(pendencias);
  const erros = pendencias.filter((p) => p.nivel === "erro").length;
  const url = (acao: "publicar" | "teste") => `/api/chat-do-site/${encodeURIComponent(chat.id)}/${acao}`;

  async function testar() {
    // Abre no clique: depois de um `await` o navegador trataria a aba nova como pop-up.
    const aba = window.open("about:blank", "_blank");
    if (!aba) {
      toast("O navegador bloqueou a aba nova. Libere pop-ups para o painel e tente de novo.", "error");
      return;
    }
    setOcupado("testar");
    try {
      if (!(await editor.salvar())) {
        aba.close();
        return;
      }
      // Um link novo a cada clique; o endereço é exatamente o que a rota devolve.
      const r = await authenticatedFetch(url("teste"), { method: "POST" });
      const corpo = (await r.json().catch(() => null)) as Partial<RespostaDoTeste> | null;
      if (!r.ok || typeof corpo?.url !== "string") {
        aba.close();
        toast(FALHA_AO_TESTAR, "error");
        return;
      }
      aba.opener = null;
      aba.location.href = corpo.url;
    } catch {
      aba.close();
      toast(FALHA_AO_TESTAR, "error");
    } finally {
      setOcupado(null);
    }
  }

  async function publicar() {
    setOcupado("publicar");
    try {
      const rev = revDepoisDeSalvar(chat.rev, editor.sujo);
      if (!(await editor.salvar())) return;
      const r = await authenticatedFetch(url("publicar"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rev }),
      });
      const corpo: unknown = await r.json().catch(() => null);
      if (r.ok && ehRespostaDoPublicar(corpo)) {
        if (corpo.nova) {
          editor.atualizarSalvo((c) => ({ ...c, rev: corpo.rev, versaoPublicada: corpo.versao, situacao: "published" }));
          toast(`Publicado. A versão ${corpo.versao} vale para quem abrir o chat a partir de agora.`);
        } else if (chat.situacao === "paused") {
          // Sem mudança não despausa: não dizer que está no ar.
          toast(`Nada mudou desde a versão ${corpo.versao}. O chat continua pausado: use Retomar para colocá-lo no ar.`);
        } else {
          toast(`Nada mudou desde a versão ${corpo.versao}, que já está no ar.`);
        }
        return;
      }
      if (r.status === 409) {
        toast(TEXTO_DO_ERRO_DO_CHAT.rev, "error");
        editor.recarregar();
        return;
      }
      if (r.status === 422) {
        const primeira = (corpo as Partial<ErroDoPublicar> | null)?.pendencias?.[0]?.texto;
        toast(primeira ? `${TEXTO_DO_PUBLICAR.pendencias} ${primeira}` : TEXTO_DO_PUBLICAR.pendencias, "error");
        return;
      }
      const erro = (corpo as { error?: unknown } | null)?.error;
      toast(typeof erro === "string" && erro ? erro : FALHA_AO_PUBLICAR, "error");
    } catch {
      toast(FALHA_AO_PUBLICAR, "error");
    } finally {
      setOcupado(null);
    }
  }

  const parado = ocupado !== null || editor.salvando;
  return (
    <>
      <button type="button" onClick={() => void testar()} disabled={parado} className={ESTILO.secundario}>
        {ocupado === "testar" ? "Abrindo…" : "Testar conversa"}
      </button>
      {bloqueado && (
        <span className="text-13 font-medium text-danger-700">{erros === 1 ? "Falta resolver 1 pendência" : `Falta resolver ${erros} pendências`}</span>
      )}
      <button type="button" onClick={() => void publicar()} disabled={parado || bloqueado} className={PRIMARIO}>
        {ocupado === "publicar" ? "Publicando…" : "Publicar alterações"}
      </button>
    </>
  );
}
