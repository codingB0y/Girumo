import React from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import type { RespostaDosCortes } from "@/lib/jornada/relatorio";
import {
  CORTES_DA_TELA, notasDoCorte, ROTULO_DO_CORTE, tabelaDoCorte, type CorteDaTela,
} from "@/lib/jornada/tela-funil";
import type { Carga } from "@/lib/painel/types";
import { cn } from "@/lib/utils";

import { Alternar, CARTAO } from "./alternar";

const OPCOES = CORTES_DA_TELA.map((c) => [c, ROTULO_DO_CORTE[c]] as const);

/** A tabela por origem, página, campanha, palavra ou produto. No celular cada linha vira um cartão. */
export function Cortes({
  por,
  aoEscolher,
  carga,
  resposta,
  erro,
  aoTentarDeNovo,
}: {
  por: CorteDaTela;
  aoEscolher: (por: CorteDaTela) => void;
  carga: Carga;
  resposta: RespostaDosCortes | null;
  erro?: string | null;
  aoTentarDeNovo: () => void;
}) {
  // A tabela é a da resposta que chegou: durante a troca, os títulos não se adiantam aos números.
  const doCorte = CORTES_DA_TELA.find((c) => c === resposta?.por) ?? por;
  const tabela = resposta ? tabelaDoCorte(doCorte, resposta.linhas) : null;

  return (
    <section aria-label="Ver as vendas por" className={cn(CARTAO, "pt-4")}>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 pb-3 sm:px-5">
        <h2 className="font-brand text-15 font-bold text-volt-950">Ver as vendas por</h2>
        <Alternar rotulo="Ver por" opcoes={OPCOES} atual={por} aoEscolher={aoEscolher} />
      </div>
      {carga === "erro" ? (
        <div className="p-4">
          <ErroDeCarga titulo={erro ?? "Não deu para carregar esta tabela."} aoTentarDeNovo={aoTentarDeNovo} />
        </div>
      ) : !resposta || !tabela ? (
        <div role="status" aria-label="Carregando a tabela" className="p-4">
          <div className="pn-skeleton h-40 rounded-lg" />
        </div>
      ) : tabela.linhas.length === 0 ? (
        <p className="border-t border-line-200 px-4 py-6 text-13 text-slate-600 sm:px-5">Nada para mostrar neste período.</p>
      ) : (
        <div aria-busy={carga === "carregando"} className={cn(carga === "carregando" && "opacity-60")}>
          <table className="hidden w-full border-collapse text-13 md:table">
            <thead>
              <tr className="border-b border-line-200 text-slate-600">
                <th scope="col" className="px-5 py-2 text-left font-medium">{tabela.titulo}</th>
                {tabela.colunas.map((c) => (
                  <th key={c} scope="col" className="px-2 py-2 text-right font-medium last:pr-5">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tabela.linhas.map((l) => (
                <tr key={l.chave} className="border-b border-line-200 last:border-b-0 hover:bg-hover-ficha">
                  <th scope="row" className="px-5 py-2.5 text-left font-medium text-volt-950">
                    <NomeDaLinha {...l} />
                  </th>
                  {l.celulas.map((v, n) => (
                    <td key={tabela.colunas[n]} className="whitespace-nowrap px-2 py-2.5 text-right font-data tabular-nums text-volt-950 last:pr-5">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="md:hidden">
            {tabela.linhas.map((l) => (
              <li key={l.chave} className="space-y-2 border-t border-line-200 px-4 py-3 text-13 font-medium text-volt-950">
                <NomeDaLinha {...l} />
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {l.celulas.map((v, n) => (
                    <div key={tabela.colunas[n]} className="flex justify-between gap-2">
                      <dt className="font-normal text-slate-600">{tabela.colunas[n]}</dt>
                      <dd className="min-w-0 font-data tabular-nums [overflow-wrap:anywhere]">{v}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <div className="space-y-1 border-t border-line-200 px-4 py-3 text-13 text-slate-600 sm:px-5">
            {notasDoCorte(doCorte, resposta.periodo, resposta.linhas, resposta.total).map((n) => (
              <p key={n}>{n}</p>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function NomeDaLinha({ nome, detalhe, cor }: { nome: string; detalhe: string | null; cor: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <span aria-hidden="true" className="h-2.5 w-2.5 flex-none rounded-[3px]" style={{ background: cor }} />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {nome}
        {detalhe && <span className="block font-normal text-slate-600">{detalhe}</span>}
      </span>
    </span>
  );
}
