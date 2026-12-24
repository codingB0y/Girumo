// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de aba-plano.tsx).
import React from "react";

import Link from "next/link";

import { cn } from "@/lib/utils";

export type SecaoDoResultados = "visao-geral" | "funil" | "clientes" | "anuncios" | "palavras" | "publicos" | "rastreamento";

type Secao = { chave: SecaoDoResultados; rotulo: string; href: string };

const ANUNCIOS: Secao = { chave: "anuncios", rotulo: "Anúncios", href: "/painel/resultados/anuncios" };

const SECOES: readonly Secao[] = [{ chave: "visao-geral", rotulo: "Visão geral", href: "/painel/resultados" }, ANUNCIOS];

/** Loja com a Jornada ligada. Aba nova (Clientes no T3, Rastreamento no T4) entra aqui, só com a tela pronta. */
const SECOES_DA_JORNADA: readonly Secao[] = [
  { chave: "funil", rotulo: "Funil", href: "/painel/resultados" },
  { chave: "clientes", rotulo: "Clientes", href: "/painel/resultados/clientes" },
  ANUNCIOS,
  { chave: "palavras", rotulo: "Palavras", href: "/painel/resultados/palavras" },
  { chave: "publicos", rotulo: "Públicos", href: "/painel/resultados/publicos" },
  { chave: "rastreamento", rotulo: "Rastreamento", href: "/painel/resultados/rastreamento" },
];

/**
 * As seções do Resultados (spec 2026-10-10-funil-anuncios §4). Links, não abas:
 * cada seção tem URL própria, que dá para mandar e para voltar no navegador.
 */
export function SecoesDoResultados({ atual, jornada = false }: { atual: SecaoDoResultados; jornada?: boolean }) {
  return (
    <nav aria-label="Seções do Resultados" className={jornada ? "flex flex-wrap gap-x-1" : "flex gap-1"}>
      {(jornada ? SECOES_DA_JORNADA : SECOES).map((s) => (
        <Link
          key={s.chave}
          href={s.href}
          aria-current={s.chave === atual ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 items-center px-3.5 text-15 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cobalt-500",
            s.chave === atual
              ? "font-semibold text-volt-950 shadow-[inset_0_-2px_0_var(--color-cobalt-500)]"
              : "font-medium text-slate-600 hover:text-volt-950",
          )}
        >
          {s.rotulo}
        </Link>
      ))}
    </nav>
  );
}
