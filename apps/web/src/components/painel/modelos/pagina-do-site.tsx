import React from "react";
import Link from "next/link";

import type { PaginaDaLista } from "@/lib/modelos/painel-api";
import { cn } from "@/lib/utils";

const SITUACOES: Record<PaginaDaLista["situacao"], { texto: string; chip: string }> = {
  rascunho: { texto: "Rascunho", chip: "pn-chip--line" },
  no_ar: { texto: "No ar", chip: "pn-chip--acid" },
  pausada: { texto: "Pausada", chip: "pn-chip--line" },
};

/** Uma página pronta na lista "Suas páginas": a etiqueta leva ao editor. */
export function PaginaDoSite({ pagina, modelo }: { pagina: PaginaDaLista; modelo: string }) {
  const situacao = SITUACOES[pagina.situacao];
  return (
    <article className="pn-etiqueta-preco relative">
      <Link
        href={`/painel/pages/site/${pagina.id}`}
        aria-label={`Abrir ${pagina.nome}`}
        className="absolute inset-0 rounded-[var(--radius-control)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500"
      />
      <span className={cn("pn-chip absolute right-4 top-4", situacao.chip)}>{situacao.texto}</span>
      <h3 className="pn-etiqueta-preco__nome break-words pr-[104px]">{pagina.nome}</h3>
      <p className="mt-1 text-13 text-slate-600">Modelo {modelo}</p>
      <p className="mt-1.5 break-all font-data text-13 text-cobalt-500">{pagina.caminho}</p>
      {pagina.foraDoGoogle && <span className="pn-chip pn-chip--line mt-2">Fora do Google</span>}
    </article>
  );
}
