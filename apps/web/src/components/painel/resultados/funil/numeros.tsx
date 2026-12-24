import React from "react";

import type { CartaoDeNumero } from "@/lib/jornada/tela-funil";
import { cn } from "@/lib/utils";

import { CARTAO } from "./alternar";

/** Os números da loja toda: não mudam com o funil escolhido. */
export function Numeros({ cartoes }: { cartoes: readonly CartaoDeNumero[] }) {
  return (
    <section
      aria-label="Resumo da loja toda"
      className={cn("grid grid-cols-2 gap-3", cartoes.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}
    >
      {cartoes.map((c) => (
        <div key={c.nome} className={cn(CARTAO, "flex min-w-0 flex-col gap-0.5 px-3 py-3.5 [overflow-wrap:anywhere] sm:px-4")}>
          <h2 className="text-13 text-slate-600">{c.nome}</h2>
          <p className="font-brand text-20 font-bold tabular-nums text-volt-950 sm:text-28">{c.valor}</p>
          <p
            className={cn(
              "text-13",
              c.tom === "alta" ? "text-success-700" : c.tom === "queda" ? "text-danger-700" : "text-slate-600",
            )}
          >
            {c.nota}
          </p>
        </div>
      ))}
    </section>
  );
}
