// React no escopo: o tsx do teste usa o runtime clássico de JSX.
import React, { useEffect, useRef } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { ANEL_DE_FOCO } from "@/components/painel/vendas/itens-da-venda";
import { BOTAO, CARTAO } from "@/components/painel/resultados/funil/alternar";
import type { PessoaNaLista } from "@/lib/jornada/pessoas";
import { linhaDaLista } from "@/lib/jornada/tela-clientes";
import { COR_DO_TIPO, COR_NEUTRA } from "@/lib/jornada/tela-funil";
import type { ChaveDoFunil } from "@/lib/jornada/tipos";
import { quandoFoi } from "@/lib/painel/vendas";
import { contagem } from "@/lib/resultados/anuncios-tela";
import { cn } from "@/lib/utils";

export type PropsDaLista = {
  estado: "carregando" | "ok" | "erro";
  /** A mensagem da rota, quando ela diz o que fazer. */
  erro?: string | null;
  pessoas: PessoaNaLista[];
  funil: ChaveDoFunil;
  temMais: boolean;
  carregandoMais: boolean;
  erroAoCarregarMais: boolean;
  comBusca: boolean;
  comFiltro: boolean;
  /** Filtro "Sem origem": diz a ordem da lista e como marcar. */
  semOrigem: boolean;
  selecionada: string | null;
  agora: Date;
  aoAbrir: (id: string) => void;
  aoCarregarMais: () => void;
  /** Busca que não achou nada com um filtro ligado. */
  aoTirarFiltro: () => void;
  aoTentarDeNovo: () => void;
};

function vazio({ comBusca, comFiltro, semOrigem }: PropsDaLista): string {
  if (semOrigem && !comBusca) return "Ninguém com venda sem origem neste período. Venda sem telefone não aparece aqui: marque em Vendas.";
  if (comBusca) return comFiltro ? "Ninguém encontrado para essa busca com esse filtro." : "Ninguém encontrado para essa busca.";
  return comFiltro ? "Ninguém neste período com esse filtro." : "Ninguém neste período.";
}

/** O que o leitor de tela ouve a cada carga. */
function anuncio(p: PropsDaLista): string {
  if (p.estado === "carregando") return "Carregando as pessoas…";
  if (p.estado === "erro") return "";
  if (p.pessoas.length === 0) return vazio(p);
  return `${contagem(p.pessoas.length, "pessoa", "pessoas")} na lista${p.temMais ? ", há mais" : ""}`;
}

function Linha({ pessoa, p }: { pessoa: PessoaNaLista; p: PropsDaLista }) {
  const linha = linhaDaLista(pessoa, p.funil);
  const cor = pessoa.tipo ? COR_DO_TIPO[pessoa.tipo] : pessoa.visitas > 0 ? COR_DO_TIPO.direto : COR_NEUTRA;
  const marcada = p.selecionada === pessoa.id;
  return (
    <li>
      <button
        type="button"
        aria-pressed={marcada}
        data-pessoa={pessoa.id}
        onClick={() => p.aoAbrir(pessoa.id)}
        className={cn(
          "grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-3.5 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cobalt-500",
          marcada ? "bg-porta-ativa shadow-[inset_3px_0_0_var(--color-volt-950)]" : "hover:bg-hover-ficha",
        )}
      >
        <span className="min-w-0">
          <span className="block break-words text-15 font-semibold text-volt-950">{linha.nome}</span>
          <span className="block text-12 text-slate-600">
            {contagem(pessoa.visitas, "visita", "visitas")} · {quandoFoi(pessoa.ultima, p.agora)}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-13 text-slate-600">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: cor }} />
            <span className="truncate">{linha.origem}</span>
          </span>
        </span>
        <span className="flex max-w-[150px] flex-col items-end text-right">
          <span className="font-data text-15 font-semibold tabular-nums text-volt-950">{linha.valor}</span>
          <span className="text-12 text-slate-600">{linha.situacao}</span>
        </span>
      </button>
    </li>
  );
}

export function ListaDePessoas(p: PropsDaLista) {
  const semNada = p.pessoas.length === 0;
  const trocando = p.estado === "carregando" && !semNada;
  const lista = useRef<HTMLUListElement>(null);
  /** Quantas havia no toque em "Carregar mais". */
  const antes = useRef<number | null>(null);

  // A última página tira o botão que tinha o foco: ele vai para a primeira linha nova, não para o `body`.
  useEffect(() => {
    const de = antes.current;
    if (p.estado !== "ok") antes.current = null;
    if (de === null || p.pessoas.length <= de) return;
    antes.current = null;
    if (p.temMais || (document.activeElement && document.activeElement !== document.body)) return;
    lista.current?.querySelectorAll<HTMLElement>("[data-pessoa]")[de]?.focus();
  }, [p.pessoas, p.temMais, p.estado]);
  return (
    <div className="space-y-2">
      <p
        role="status"
        className={cn(
          "text-13 text-slate-600",
          p.estado === "carregando" && semNada && "sr-only",
          p.estado === "ok" && semNada && cn(CARTAO, "p-4 text-15"),
        )}
      >
        {anuncio(p)}
      </p>
      {p.semOrigem && !semNada && (
        <p className="text-13 text-slate-600">
          Do maior valor para o menor. Abra a pessoa, toque em “Origem” na venda mais antiga e marque como ela conheceu a loja. As
          compras seguintes herdam a resposta.
        </p>
      )}
      {p.estado === "ok" && semNada && p.comBusca && p.comFiltro && (
        <button type="button" onClick={p.aoTirarFiltro} className={cn(BOTAO, ANEL_DE_FOCO)}>Procurar sem o filtro</button>
      )}
      {p.estado === "carregando" && semNada && (
        <div aria-hidden="true" className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="pn-skeleton h-[76px] rounded-xl" />
          ))}
        </div>
      )}
      {p.estado === "erro" && (
        <ErroDeCarga titulo={p.erro ?? "Não deu para carregar as pessoas."} aoTentarDeNovo={p.aoTentarDeNovo} />
      )}
      {p.estado !== "erro" && !semNada && (
        <ul ref={lista} aria-label="Pessoas" aria-busy={trocando} className={cn(CARTAO, "divide-y divide-line-200 overflow-hidden", trocando && "opacity-60")}>
          {p.pessoas.map((pessoa) => (
            <Linha key={pessoa.id} pessoa={pessoa} p={p} />
          ))}
        </ul>
      )}
      {p.estado === "ok" && p.temMais && (
        <>
          {p.erroAoCarregarMais && (
            <p role="alert" className="text-13 text-danger-700">Não deu para carregar mais. Tente de novo.</p>
          )}
          <button
            type="button"
            aria-disabled={p.carregandoMais}
            onClick={() => {
              antes.current = p.pessoas.length;
              p.aoCarregarMais();
            }}
            className={cn(BOTAO, "w-full justify-center aria-disabled:opacity-50", ANEL_DE_FOCO)}
          >
            {p.carregandoMais ? "Carregando…" : "Carregar mais"}
          </button>
        </>
      )}
    </div>
  );
}
