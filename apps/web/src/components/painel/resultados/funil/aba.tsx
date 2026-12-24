import React, { type ReactNode } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { SecoesDoResultados } from "@/components/painel/resultados/secoes-do-resultados";
import type { RespostaDoRelatorio, RespostaDosCortes } from "@/lib/jornada/relatorio";
import {
  diasDoPeriodo, numerosDaLoja, semVenda, type FiltrosDoFunil,
} from "@/lib/jornada/tela-funil";
import type { ChaveDoFunil } from "@/lib/jornada/tipos";
import type { Carga } from "@/lib/painel/types";
import { ROTULO_DO_ATALHO } from "@/lib/resultados/anuncios-tela";
import { ATALHOS } from "@/lib/resultados/periodo-anuncios";
import { cn } from "@/lib/utils";

import { Alternar, BOTAO } from "./alternar";
import { Esqueleto, SemVendaNoPeriodo, SemVisita } from "./avisos";
import { Cone, EscolhaDoFunil } from "./cone";
import { Cortes } from "./cortes";
import { Numeros } from "./numeros";
import { Origens } from "./origens";
import { QuizPerguntas } from "./quiz-perguntas";
import { ResumoDaSemanaNoFunil } from "./resumo-da-semana";
import { VendasPorDia } from "./vendas-por-dia";

/** O relatório na tela e o funil a que ele pertence, que pode ainda não ser o marcado. */
export type RelatorioCarregado = RespostaDoRelatorio & { funil: ChaveDoFunil };

export type PropsDaAbaFunil = {
  temVisita: boolean;
  filtros: FiltrosDoFunil;
  aoMudar: (muda: Partial<FiltrosDoFunil>) => void;
  carga: Carga;
  dados: RelatorioCarregado | null;
  aoTentarDeNovo: () => void;
  /** A mensagem da rota, quando ela diz o que fazer. */
  erro?: string | null;
  erroDosCortes?: string | null;
  cargaDosCortes: Carga;
  cortes: RespostaDosCortes | null;
  aoTentarCortes: () => void;
  planilha: string;
  /** A visão geral de sempre, embaixo do funil. */
  children: ReactNode;
};

const PERIODOS = ATALHOS.map((a) => [a, ROTULO_DO_ATALHO[a]] as const);

/** Resultados › Funil, a primeira aba de loja com a Jornada ligada. Só desenha. */
export function AbaFunil(p: PropsDaAbaFunil) {
  return (
    <div className="mx-auto max-w-[1100px] space-y-5 px-4 py-6 sm:px-8 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">Resultados</h1>
          <p className="mt-1 text-15 text-slate-600">
            Do primeiro clique até a venda paga, somando todas as páginas da loja.
          </p>
        </div>
        {p.temVisita && (
          <div className="flex flex-wrap items-center gap-3">
            <Alternar rotulo="Período" opcoes={PERIODOS} atual={p.filtros.atalho} aoEscolher={(atalho) => p.aoMudar({ atalho })} />
            <a href={p.planilha} download className={BOTAO}>
              Baixar planilha
            </a>
          </div>
        )}
      </div>

      <div className="border-b border-line-200">
        <SecoesDoResultados atual="funil" jornada />
      </div>

      {!p.temVisita ? <SemVisita /> : <Relatorio {...p} />}

      {p.children}
    </div>
  );
}

function Relatorio(p: PropsDaAbaFunil) {
  if (p.carga === "erro") {
    return (
      <div className="space-y-3">
        <ErroDeCarga titulo={p.erro ?? "Não deu para carregar o funil."} aoTentarDeNovo={p.aoTentarDeNovo} />
        {/* Funil próprio apagado, por exemplo: tentar de novo não resolve. */}
        {p.filtros.funil !== "todos" && (
          <button type="button" onClick={() => p.aoMudar({ funil: "todos" })} className={BOTAO}>
            Ver a loja toda
          </button>
        )}
      </div>
    );
  }
  if (!p.dados) return <Esqueleto />;
  const { relatorio, periodo, funil } = p.dados;
  const trocando = p.carga === "carregando";

  return (
    <div aria-busy={trocando} className={cn("space-y-5", trocando && "opacity-60")}>
      {semVenda(relatorio) && <SemVendaNoPeriodo />}
      <Numeros cartoes={numerosDaLoja(relatorio)} />
      <EscolhaDoFunil funis={relatorio.funis} vendidoDaLoja={relatorio.vendido} atual={p.filtros.funil} aoEscolher={(f) => p.aoMudar({ funil: f })} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Cone key={funil} relatorio={relatorio} funil={funil} atalho={p.filtros.atalho}>
          <Origens relatorio={relatorio} credito={p.filtros.credito} aoEscolherCredito={(credito) => p.aoMudar({ credito })} />
        </Cone>
      </div>
      {p.filtros.funil === "quiz" && <QuizPerguntas />}
      <ResumoDaSemanaNoFunil />
      <VendasPorDia key={`${periodo.de}-${periodo.ate}`} dias={diasDoPeriodo(periodo, relatorio.dias)} />
      <Cortes
        por={p.filtros.por}
        aoEscolher={(por) => p.aoMudar({ por })}
        carga={p.cargaDosCortes}
        resposta={p.cortes}
        erro={p.erroDosCortes}
        aoTentarDeNovo={p.aoTentarCortes}
      />
    </div>
  );
}
