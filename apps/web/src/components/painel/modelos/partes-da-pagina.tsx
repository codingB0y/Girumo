import React from "react";

import { resumoDaParte } from "@/lib/modelos/editor";
import type { Parte } from "@/lib/modelos/tipos";
import { cn } from "@/lib/utils";

export function PartesDaPagina({
  partes, escondidas, comErro, escolhida, aoEscolher,
}: {
  partes: readonly Parte[];
  escondidas: readonly string[];
  /** Parte → quantos campos dela precisam de correção. */
  comErro: ReadonlyMap<string, number>;
  escolhida: string;
  aoEscolher: (parte: string) => void;
}) {
  return (
    <nav aria-labelledby="modelo-partes" className="pn-card rounded-xl p-3 xl:max-h-[calc(100dvh-168px)] xl:overflow-y-auto">
      <h2 id="modelo-partes" className="font-brand text-15 font-bold text-volt-950">Partes da página</h2>
      <p className="text-13 text-slate-600">A ordem e o desenho são do modelo.</p>
      <ul className="mt-2 grid gap-1">
        {partes.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              aria-pressed={p.id === escolhida}
              onClick={() => aoEscolher(p.id)}
              className={cn(
                "grid min-h-11 w-full rounded-lg px-3 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cobalt-500",
                p.id === escolhida ? "bg-canvas-100" : "hover:bg-canvas-100",
              )}
            >
              <span className="text-15 font-semibold text-volt-950">{p.nome}</span>
              <span className="text-13 text-slate-600">{resumoDaParte(p, escondidas)}</span>
              {comErro.has(p.id) && (
                <span className="text-13 font-semibold text-danger-700">
                  {`corrigir ${comErro.get(p.id)} ${comErro.get(p.id) === 1 ? "campo" : "campos"}`}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
