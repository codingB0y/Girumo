import React from "react";

import Link from "next/link";

import { HREF_INTEGRACAO_DO_SITE } from "@/lib/resultados/anuncios-tela";
import { cn } from "@/lib/utils";

import { BOTAO, CARTAO } from "./alternar";

/** A loja nunca mandou visita: sem funil para desenhar, só o caminho para instalar. */
export function SemVisita() {
  return (
    <section className={cn(CARTAO, "space-y-3 p-6")}>
      <h2 className="font-brand text-20 font-bold text-volt-950">A etiqueta ainda não mandou visita</h2>
      <p className="text-15 text-slate-600">
        Instale a etiqueta no site da loja. O funil começa a contar a partir da primeira visita.
      </p>
      <Link href={HREF_INTEGRACAO_DO_SITE} className={BOTAO}>
        Instalar a etiqueta
      </Link>
    </section>
  );
}

export function SemVendaNoPeriodo() {
  return (
    <p role="status" className="pn-aviso rounded-[var(--radius-control)] px-4 py-3">
      Nenhuma venda paga neste período. As visitas continuam contadas no funil.
    </p>
  );
}

export function Esqueleto() {
  return (
    <div role="status" aria-label="Carregando o funil" className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="pn-skeleton h-24 rounded-xl" />
        ))}
      </div>
      <div className="pn-skeleton h-96 rounded-xl" />
    </div>
  );
}
