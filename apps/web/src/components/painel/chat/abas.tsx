// apps/web/src/components/painel/chat/abas.tsx
"use client";

import React from "react";
import { ABAS_DO_CHAT, type AbaDoChat } from "@/lib/chat/painel";
import { cn } from "@/lib/utils";

import type { EditorDoChat } from "./use-editor-do-chat";

/** O que toda aba recebe. Os PRs 8, 9 e 10 trocam o arquivo da aba e mantêm esta forma. */
export type PropsDaAba = { editor: EditorDoChat };

export const ROTULO_DA_ABA: Record<AbaDoChat, string> = {
  roteiro: "Roteiro",
  aparencia: "Aparência",
  instalar: "Instalar",
  conversas: "Conversas",
};

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

/** Abas por `?aba=` (a rota troca a busca; a barra só avisa). A aba "Resultados" do mockup é da fase 3. */
export function BarraDeAbas({ ativa, aoEscolher }: { ativa: AbaDoChat; aoEscolher: (aba: AbaDoChat) => void }) {
  return (
    <div role="tablist" aria-label="Partes do chat" className="mt-5 flex gap-1 overflow-x-auto border-b border-line-200">
      {ABAS_DO_CHAT.map((aba) => (
        <button
          key={aba}
          type="button"
          role="tab"
          id={`aba-${aba}`}
          aria-selected={aba === ativa}
          aria-controls="painel-da-aba"
          tabIndex={aba === ativa ? 0 : -1}
          onClick={() => aoEscolher(aba)}
          className={cn(
            "-mb-px min-h-11 whitespace-nowrap border-b-2 px-3 text-15 font-semibold transition-colors",
            aba === ativa ? "border-cobalt-500 text-volt-950" : "border-transparent text-slate-600 hover:text-volt-950",
            FOCO,
          )}
        >
          {ROTULO_DA_ABA[aba]}
        </button>
      ))}
    </div>
  );
}

/** Aba que ainda não tem conteúdo neste PR. */
export function AbaEmBreve({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <section className="pn-card mt-4 rounded-xl p-6">
      <h2 className="font-brand text-20 font-bold text-volt-950">{titulo}</h2>
      <p className="mt-2 max-w-[60ch] text-15 text-slate-600">{texto}</p>
    </section>
  );
}
