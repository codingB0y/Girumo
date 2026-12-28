import React, { type ReactNode } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { SecoesDoResultados } from "@/components/painel/resultados/secoes-do-resultados";
import type { RespostaDoRelatorio, RespostaDosCortes } from "@/lib/jornada/relatorio";
import { enderecoDosSemOrigem } from "@/lib/jornada/tela-clientes";
import {
  diasDoPeriodo, FILTROS_PADRAO, numerosDaLoja, semVenda, temOrigemOuGasto, type FiltrosDoFunil,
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
import { GruposDesconectados } from "./grupos-desconectados";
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
  const comVendas = !p.temVisita && p.dados !== null && temOrigemOuGasto(p.dados.relatorio);
  const comRelatorio = p.temVisita || comVendas;
  // Período escolhido e vazio em loja sem visita: sem os botões, não haveria como voltar.
  const comPeriodo = comRelatorio || p.filtros.atalho !== FILTROS_PADRAO.atalho;

  return (
    <div className="mx-auto max-w-[1100px] space-y-5 px-4 py-6 sm:px-8 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">Resultados</h1>
          <p className="mt-1 text-15 text-slate-600 max-sm:hidden">
            Do primeiro clique até a venda paga, somando todas as páginas da loja.
          </p>
        </div>
        {comPeriodo && (
          <div className="flex flex-wrap items-center gap-3">
            <Alternar rotulo="Período" opcoes={PERIODOS} atual={p.filtros.atalho} aoEscolher={(atalho) => p.aoMudar({ atalho })} />
            {comRelatorio && (
              <a href={p.planilha} download className={BOTAO}>
                Baixar planilha
              </a>
            )}
          </div>
        )}
      </div>

      <div className="border-b border-line-200">
        <SecoesDoResultados atual="funil" jornada />
      </div>

      {!p.temVisita && <SemVisita />}
      {comRelatorio && <Relatorio {...p} />}
      {/* Sem visita, a falha não pode parecer "não há venda". */}
      {!comRelatorio && p.carga === "erro" && (
        <ErroDeCarga titulo={p.erro ?? "Não deu para carregar o funil."} aoTentarDeNovo={p.aoTentarDeNovo} />
      )}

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
  const { relatorio, periodo, medidaDesde, funil } = p.dados;
  const trocando = p.carga === "carregando";
  const tabela = (
    <Cortes
      por={p.filtros.por}
      aoEscolher={(por) => p.aoMudar({ por })}
      carga={p.cargaDosCortes}
      resposta={p.cortes}
      erro={p.erroDosCortes}
      aoTentarDeNovo={p.aoTentarCortes}
    />
  );

  // Sem visita não há funil para desenhar: os totais vendidos e a tabela.
  if (!p.temVisita) {
    return (
      <div aria-busy={trocando} className={cn("flex flex-col gap-5 *:min-w-0", trocando && "opacity-60")}>
        <Numeros cartoes={numerosDaLoja(relatorio)} />
        {tabela}
      </div>
    );
  }

  return (
    // No celular a ordem é: funil, cone, números, vendas do dia e depois o resto. Só CSS: a página é a mesma.
    <div aria-busy={trocando} className={cn("flex flex-col gap-5 *:min-w-0", trocando && "opacity-60")}>
      {semVenda(relatorio) && <SemVendaNoPeriodo />}
      {funil === "vip" && (
        <div className="empty:hidden max-sm:order-1">
          <GruposDesconectados />
        </div>
      )}
      <div className="max-sm:order-3">
        <Numeros cartoes={numerosDaLoja(relatorio)} />
      </div>
      <div className="max-sm:order-1">
        <EscolhaDoFunil funis={relatorio.funis} vendidoDaLoja={relatorio.vendido} atual={p.filtros.funil} aoEscolher={(f) => p.aoMudar({ funil: f })} />
      </div>
      <div className="grid items-start gap-4 *:min-w-0 max-sm:contents lg:grid-cols-[minmax(0,1fr)_340px]">
        <Cone key={funil} relatorio={relatorio} periodo={periodo} medidaDesde={medidaDesde} funil={funil} atalho={p.filtros.atalho}>
          <Origens
            relatorio={relatorio}
            credito={p.filtros.credito}
            marcar={enderecoDosSemOrigem(p.filtros.atalho)}
            aoEscolherCredito={(credito) => p.aoMudar({ credito })}
          />
        </Cone>
      </div>
      {p.filtros.funil === "quiz" && (
        <div className="max-sm:order-5">
          <QuizPerguntas />
        </div>
      )}
      <div className="max-sm:order-6">
        <ResumoDaSemanaNoFunil />
      </div>
      <div className="max-sm:order-4">
        <VendasPorDia key={`${periodo.de}-${periodo.ate}`} dias={diasDoPeriodo(periodo, relatorio.dias)} />
      </div>
      <div className="max-sm:order-7">{tabela}</div>
    </div>
  );
}
