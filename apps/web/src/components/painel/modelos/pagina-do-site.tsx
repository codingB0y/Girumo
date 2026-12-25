import React, { useId } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";

import type { ModeloDaGaleria, PaginaDaLista } from "@/lib/modelos/painel-api";
import { cn } from "@/lib/utils";

import { organizarPaginas, resumoDosArtigos } from "./prontas";

const SITUACOES: Record<PaginaDaLista["situacao"], { texto: string; chip: string }> = {
  rascunho: { texto: "Rascunho", chip: "pn-chip--line" },
  no_ar: { texto: "No ar", chip: "pn-chip--acid" },
  pausada: { texto: "Pausada", chip: "pn-chip--line" },
};

/** Uma linha da lista "Suas páginas": a linha inteira leva ao editor. */
export function PaginaDoSite({ pagina, modelo }: { pagina: PaginaDaLista; modelo: string }) {
  const situacao = SITUACOES[pagina.situacao];
  const id = useId();
  return (
    <Link
      href={`/painel/pages/site/${pagina.id}`}
      aria-label={`Abrir ${pagina.nome}`}
      aria-describedby={`${id}-onde ${id}-estado`}
      className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-canvas-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cobalt-500"
    >
      <div className="min-w-0 flex-1">
        <h3 className="text-15 font-semibold text-volt-950 [overflow-wrap:anywhere]">{pagina.nome}</h3>
        <p id={`${id}-onde`} className="text-13 text-slate-600 [overflow-wrap:anywhere]">{`${modelo} · ${pagina.caminho}`}</p>
      </div>
      <div id={`${id}-estado`} className="flex shrink-0 flex-col items-end gap-1">
        <span className={cn("pn-chip", situacao.chip)}>{situacao.texto}</span>
        {pagina.foraDoGoogle && <span className="pn-chip pn-chip--line">Fora do Google</span>}
      </div>
    </Link>
  );
}

function Linhas({ paginas, modelos, className }: { paginas: readonly PaginaDaLista[]; modelos: readonly ModeloDaGaleria[]; className?: string }) {
  return (
    <ul className={cn("divide-y divide-line-200", className)}>
      {paginas.map((p) => (
        <li key={p.id}>
          <PaginaDoSite pagina={p} modelo={modelos.find((m) => m.id === p.modelo)?.nome ?? p.modelo} />
        </li>
      ))}
    </ul>
  );
}

const CARTAO = "pn-card overflow-hidden rounded-[var(--radius-control)]";
/** Com mais artigos que isto, o grupo começa fechado. */
const ARTIGOS_ABERTOS = 3;

/** As páginas prontas da loja: um cartão com as páginas e, à parte, os artigos do blog. */
export function ListaDoSite({ paginas: lidas, modelos }: { paginas: readonly PaginaDaLista[]; modelos: readonly ModeloDaGaleria[] }) {
  const { paginas, artigos } = organizarPaginas(lidas);
  return (
    <>
      {paginas.length > 0 && <Linhas paginas={paginas} modelos={modelos} className={CARTAO} />}
      {artigos.length > 0 && (
        <details open={artigos.length <= ARTIGOS_ABERTOS} className={cn(CARTAO, "group")}>
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cobalt-500 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1">
              <span className="block text-15 font-semibold text-volt-950">Artigos do blog</span>
              <span className="block text-13 text-slate-600">{resumoDosArtigos(artigos)}</span>
            </span>
            <ChevronDown className="h-5 w-5 shrink-0 text-slate-600 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <Linhas paginas={artigos} modelos={modelos} className="border-t border-line-200" />
        </details>
      )}
    </>
  );
}
