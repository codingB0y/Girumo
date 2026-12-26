"use client";

// React no escopo: o tsx do teste usa o runtime clássico de JSX.
import React, { useId, useRef, useState } from "react";
import Link from "next/link";

import { brl } from "@/components/painel/home/format";
import { nomeDoMes } from "@/lib/painel/vendas";
import type { Carga } from "@/lib/painel/types";
import { larguraDaBarra, mesesDaEscolha, type VendasPorGrupo } from "@/lib/resultados/vendas-por-grupo";

export type PropsDosGrupos = {
  /** A última resposta que chegou. Trocando de mês, a anterior continua na tela até a nova. */
  dados: VendasPorGrupo | null;
  carga: Carga;
  /** O mês escolhido (AAAA-MM). */
  mes: string;
  /** O mês de agora em Brasília. */
  agora: string;
  aoEscolherMes: (mes: string) => void;
  aoTentarDeNovo: () => void;
};

const QUANTOS_ANTES_DO_VER_TODOS = 10;
const BOTAO =
  "inline-flex min-h-11 items-center rounded-[var(--radius-control)] border border-line-200 px-4 text-15 font-semibold text-volt-950 transition-colors hover:bg-canvas-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

/** Quanto cada grupo vendeu no mês. A conta é a de `GET /api/resultados/por-grupo`; aqui só se desenha. */
export function QuantoCadaGrupoVendeu({ dados, carga, mes, agora, aoEscolherMes, aoTentarDeNovo }: PropsDosGrupos) {
  const titulo = useId();
  const cabeca = useRef<HTMLHeadingElement>(null);
  const [todos, setTodos] = useState(false);
  const trocando = carga === "carregando" && dados !== null;
  const grupos = dados ? (todos ? dados.grupos : dados.grupos.slice(0, QUANTOS_ANTES_DO_VER_TODOS)) : [];
  const maior = dados?.grupos[0]?.total ?? 0;

  return (
    <section aria-labelledby={titulo} aria-busy={carga === "carregando"} className="pn-card rounded-[var(--radius-control)] p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={titulo} ref={cabeca} tabIndex={-1} className="outline-none font-brand text-20 font-bold text-volt-950">Quanto cada grupo vendeu</h2>
        <select
          aria-label="Mês das vendas"
          value={mes}
          onChange={(e) => {
            setTodos(false);
            aoEscolherMes(e.target.value);
          }}
          className="h-11 rounded-[var(--radius-control)] border border-line-200 bg-paper-0 px-3 text-[16px] text-volt-950"
        >
          {mesesDaEscolha(agora, mes, dados?.meses ?? []).map((m) => (
            <option key={m} value={m}>{`${nomeDoMes(m)} de ${m.slice(0, 4)}`}</option>
          ))}
        </select>
      </div>

      <p role="status" className="sr-only">
        {carga === "carregando" ? `Somando as vendas de ${nomeDoMes(mes)}` : carga === "ok" ? `Vendas de ${nomeDoMes(mes)} na tela` : ""}
      </p>

      {/* Trocando de mês, o anterior fica apagado até o novo chegar. */}
      <div className={trocando ? "opacity-60 transition-opacity" : undefined}>
        {carga === "erro" ? (
          <div role="alert" className="mt-4">
            <p className="text-15 text-volt-950">Não deu para somar as vendas por grupo.</p>
            <button type="button" onClick={() => { cabeca.current?.focus(); aoTentarDeNovo(); }} className={`mt-3 ${BOTAO}`}>Tentar de novo</button>
          </div>
        ) : dados === null ? (
          <div aria-hidden="true" className="mt-5 space-y-4">
            {[0, 1, 2].map((i) => <div key={i} className="pn-skeleton h-9 rounded-[var(--radius-control)]" />)}
          </div>
        ) : dados.vendas === 0 ? (
          <div className="mt-4">
            <p className="max-w-[60ch] text-15 text-slate-600">
              {`Nenhuma venda anotada em ${nomeDoMes(dados.mes)}. Anote pelo número da cliente e a Girumo acha o grupo dela.`}
            </p>
            <Link href="/painel/vendas" className={`mt-3 ${BOTAO}`}>Anotar uma venda</Link>
          </div>
        ) : (
          <>
            {/* O funil credita a origem da visita, e este bloco o grupo em que ela estava: sem a frase, os dois "grupo" não batem. */}
            <p className="mt-1 max-w-[72ch] text-13 text-slate-600">
              Conta toda compra de quem estava no grupo, mesmo quando a cliente chegou pelo site ou por um anúncio.
              Se a cliente está em dois grupos, a venda vai para o primeiro em que a Girumo viu ela.
            </p>
            {grupos.length > 0 && (
              <ul className="mt-5 space-y-4">
                {grupos.map((g) => (
                  <li key={g.id}>
                    <Linha nome={g.nome?.trim() || "Grupo sem nome"} total={g.total} />
                    <span
                      className="pn-etiqueta-preco__barra mt-1.5"
                      style={{ ["--p" as string]: larguraDaBarra(g.total, maior) }}
                      aria-hidden="true"
                    />
                  </li>
                ))}
              </ul>
            )}
            {dados.grupos.length > QUANTOS_ANTES_DO_VER_TODOS && (
              <button type="button" aria-expanded={todos} onClick={() => setTodos((v) => !v)} className={`mt-4 ${BOTAO}`}>
                {todos ? "Ver menos" : "Ver todos"}
              </button>
            )}
            <div className="mt-5 border-t border-line-200 pt-4">
              <Linha nome="Fora dos grupos" total={dados.fora.total} fora />
              <p className="mt-0.5 text-13 text-slate-600">Comprou e não está em grupo seu</p>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function Linha({ nome, total, fora = false }: { nome: string; total: number; fora?: boolean }) {
  const cor = fora ? "text-slate-600" : "text-volt-950";
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className={`min-w-0 truncate text-15 ${cor}`} title={nome}>{nome}</span>
      <span className={`font-data shrink-0 text-15 tabular-nums ${cor}`}>{brl.format(total)}</span>
    </div>
  );
}
