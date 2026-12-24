import React, { useRef, useState, type KeyboardEvent } from "react";

import { COR_DO_TIPO, NOME_DO_TIPO, resumoDoDia, TIPOS_NA_TELA, type DiaDeVenda } from "@/lib/jornada/tela-funil";
import { tetoDoEixo } from "@/lib/painel/atividade";
import { dinheiro } from "@/lib/resultados/anuncios-tela";
import { cn } from "@/lib/utils";

import { BOTAO, CARTAO } from "./alternar";

const ALTURA = 190;

const noEixo = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR")} mil` : v.toLocaleString("pt-BR"));

/** Barras empilhadas por tipo de entrada. Um só ponto de tabulação; as setas andam pelos dias. */
export function VendasPorDia({ dias }: { dias: readonly DiaDeVenda[] }) {
  // Começa no último dia que vendeu.
  const [sel, setSel] = useState(() => {
    const ultimo = dias.map((d) => d.total > 0).lastIndexOf(true);
    return ultimo === -1 ? dias.length - 1 : ultimo;
  });
  // Só os botões de anterior/seguinte avisam: a barra focada já diz o próprio nome.
  const [aviso, setAviso] = useState("");
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const atual = Math.min(sel, dias.length - 1);
  const dia = dias[atual];
  const teto = tetoDoEixo(Math.max(0, ...dias.map((d) => d.total)));
  const marcas = [...new Set([0, Math.floor((dias.length - 1) / 2), dias.length - 1])].filter((n) => n >= 0);

  const passar = (n: number) => {
    setSel(n);
    setAviso(resumoDoDia(dias[n]));
  };

  const andar = (e: KeyboardEvent) => {
    const para: Record<string, number> = {
      ArrowLeft: atual - 1, ArrowRight: atual + 1, Home: 0, End: dias.length - 1,
    };
    if (!(e.key in para)) return;
    e.preventDefault();
    const n = Math.max(0, Math.min(dias.length - 1, para[e.key]));
    setSel(n);
    botoes.current[n]?.focus();
  };

  return (
    <section aria-label="Vendas pagas por dia" className={cn(CARTAO, "p-4 sm:p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <h2 className="font-brand text-15 font-bold text-volt-950">Vendas pagas por dia</h2>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-13 text-slate-600">
          {TIPOS_NA_TELA.filter((t) => dias.some((d) => d.partes.some((p) => p.tipo === t))).map((t) => (
            <li key={t} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px]" style={{ background: COR_DO_TIPO[t] }} />
              {NOME_DO_TIPO[t]}
            </li>
          ))}
        </ul>
      </div>
      {dia && (
        <p className="mt-2 flex min-h-11 flex-wrap items-baseline gap-x-4 gap-y-1 text-13 text-slate-600">
          <strong className="text-volt-950">{dia.nome}</strong>
          <span className="font-data tabular-nums text-volt-950">{dinheiro(dia.total)}</span>
          {dia.partes.map((p) => (
            <span key={p.tipo}>
              {NOME_DO_TIPO[p.tipo]} <span className="font-data tabular-nums">{dinheiro(p.valor)}</span>
            </span>
          ))}
        </p>
      )}
      {/* No celular as barras de 90 dias são finas demais para o dedo. */}
      <div className="mt-1 flex gap-2 sm:hidden">
        <button type="button" aria-label="Dia anterior" disabled={atual <= 0} onClick={() => passar(atual - 1)} className={cn(BOTAO, "min-w-11 justify-center disabled:opacity-40")}>
          ‹
        </button>
        <button type="button" aria-label="Dia seguinte" disabled={atual >= dias.length - 1} onClick={() => passar(atual + 1)} className={cn(BOTAO, "min-w-11 justify-center disabled:opacity-40")}>
          ›
        </button>
      </div>
      <p role="status" className="sr-only">{aviso}</p>
      <div className="mt-2 grid grid-cols-[44px_minmax(0,1fr)] gap-x-2">
        <div aria-hidden="true" className="relative font-data text-12 text-slate-600" style={{ height: ALTURA }}>
          <span className="absolute -top-2 right-0">{noEixo(teto)}</span>
          <span className="absolute right-0 top-1/2 -translate-y-1/2">{noEixo(teto / 2)}</span>
          <span className="absolute -bottom-2 right-0">0</span>
        </div>
        <div className="relative" style={{ height: ALTURA }}>
          <div aria-hidden="true" className="absolute inset-x-0 top-0 border-t border-line-200" />
          <div aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-line-200" />
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 border-t border-line-200" />
          <div
            className="absolute inset-0 grid"
            style={{ gridTemplateColumns: `repeat(${dias.length}, minmax(0, 1fr))` }}
            onKeyDown={andar}
          >
            {dias.map((d, n) => (
              <button
                key={d.dia}
                ref={(el) => {
                  botoes.current[n] = el;
                }}
                type="button"
                tabIndex={n === atual ? 0 : -1}
                aria-pressed={n === atual}
                aria-label={resumoDoDia(d)}
                onMouseEnter={() => setSel(n)}
                onFocus={() => setSel(n)}
                onClick={() => setSel(n)}
                className={cn(
                  "flex flex-col-reverse items-center gap-px focus-visible:outline-2 focus-visible:outline-cobalt-500",
                  n === atual && "bg-porta-ativa",
                )}
                style={{ height: ALTURA }}
              >
                {d.partes.map((p) => (
                  <span
                    key={p.tipo}
                    aria-hidden="true"
                    className="block w-[62%] max-w-5"
                    style={{ height: Math.max(1, Math.round((p.valor / teto) * ALTURA) - 1), background: COR_DO_TIPO[p.tipo] }}
                  />
                ))}
              </button>
            ))}
          </div>
        </div>
        <span />
        <div aria-hidden="true" className="mt-1.5 flex justify-between text-12 text-slate-600">
          {marcas.map((n) => (
            <span key={n}>{dias[n].curto}</span>
          ))}
        </div>
      </div>
    </section>
  );
}
