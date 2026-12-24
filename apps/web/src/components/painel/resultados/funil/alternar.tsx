import React from "react";

import { cn } from "@/lib/utils";

export const CARTAO = "rounded-xl border border-line-200 bg-paper-0";
export const BOTAO =
  "inline-flex min-h-11 items-center rounded-lg border border-line-200 bg-paper-0 px-3.5 text-15 font-semibold text-volt-950 transition-colors hover:bg-canvas-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

/** Grupo de botões em que um fica marcado: período, crédito e "ver por". */
export function Alternar<T extends string>({
  rotulo,
  opcoes,
  atual,
  aoEscolher,
}: {
  rotulo: string;
  opcoes: readonly (readonly [T, string])[];
  atual: T;
  aoEscolher: (valor: T) => void;
}) {
  return (
    <div role="group" aria-label={rotulo} className="flex flex-wrap rounded-lg bg-porta-ativa p-0.5">
      {opcoes.map(([valor, nome]) => (
        <button
          key={valor}
          type="button"
          aria-pressed={atual === valor}
          onClick={() => aoEscolher(valor)}
          className={cn(
            "min-h-11 rounded-md px-3 text-13 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-cobalt-500 sm:min-h-9",
            atual === valor ? "bg-paper-0 text-volt-950 shadow-card" : "text-slate-600 hover:text-volt-950",
          )}
        >
          {nome}
        </button>
      ))}
    </div>
  );
}
