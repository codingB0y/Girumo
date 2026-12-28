import React from "react";

import Link from "next/link";

import { HREF_DO_LINK } from "@/lib/jornada/link-para-postar";
import type { ModeloDeCredito, RelatorioDaJornada } from "@/lib/jornada/relatorio";
import {
  COR_DO_TIPO, fatia, MINIMO_PARA_PORCENTAGEM, NOME_DO_TIPO, NOTA_DO_CREDITO, O_QUE_E_DIRETO, ROTULO_DO_CREDITO, TIPOS_NA_TELA,
} from "@/lib/jornada/tela-funil";
import { dinheiro, porcentagem } from "@/lib/resultados/anuncios-tela";
import { cn } from "@/lib/utils";

import { Alternar, BOTAO, CARTAO } from "./alternar";

const CREDITOS_NA_TELA = (["ultimo", "primeiro"] as const).map((c) => [c, ROTULO_DO_CREDITO[c]] as const);

const CERTEZAS = [
  ["confirmada", "Confirmada"],
  ["telefone", "Pelo telefone"],
  ["declarada", "Contada pela cliente"],
  ["nenhuma", "Sem ligação"],
] as const;

/** De onde vieram as vendas: por tipo de entrada, e com que certeza cada venda achou a visita. */
export function Origens({
  relatorio,
  credito,
  marcar,
  aoEscolherCredito,
}: {
  relatorio: RelatorioDaJornada;
  credito: ModeloDeCredito;
  /** A lista das vendas sem origem, na tela Clientes. */
  marcar: string;
  aoEscolherCredito: (credito: ModeloDeCredito) => void;
}) {
  const tipos = TIPOS_NA_TELA.flatMap((tipo) => relatorio.tipos.filter((t) => t.tipo === tipo && t.valor > 0));
  const maior = Math.max(1, ...tipos.map((t) => t.valor));
  const comTaxa = relatorio.pagos >= MINIMO_PARA_PORCENTAGEM;

  return (
    <section aria-label="De onde vieram as vendas" className={cn(CARTAO, "space-y-4 p-4")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-brand text-15 font-bold text-volt-950">De onde vieram as vendas</h2>
        <Alternar rotulo="Crédito da venda" opcoes={CREDITOS_NA_TELA} atual={credito} aoEscolher={aoEscolherCredito} />
      </div>
      {tipos.length === 0 ? (
        <p className="text-13 text-slate-600">Sem venda paga no período.</p>
      ) : (
        <ul className="space-y-3">
          {tipos.map((t) => (
            <li key={t.tipo} className="space-y-1">
              <div className="flex justify-between gap-3 text-13">
                <span className="flex items-center gap-2 text-volt-950">
                  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px]" style={{ background: COR_DO_TIPO[t.tipo] }} />
                  {NOME_DO_TIPO[t.tipo]}
                </span>
                <span className="font-data tabular-nums text-volt-950">
                  {dinheiro(t.valor)}
                  {comTaxa && <span className="text-slate-600"> {porcentagem(t.valor, relatorio.vendido)}</span>}
                </span>
              </div>
              <div aria-hidden="true" className="h-2 rounded bg-porta-ativa">
                <div className="h-2 rounded-r" style={{ width: `${(t.valor / maior) * 100}%`, background: COR_DO_TIPO[t.tipo] }} />
              </div>
              {t.tipo === "direto" && (
                <>
                  <p className="text-13 text-slate-600">{O_QUE_E_DIRETO}</p>
                  <Link href={HREF_DO_LINK} className={cn(BOTAO, "mt-1.5")}>Criar link para postar</Link>
                </>
              )}
              {t.tipo === "sem" && <Link href={marcar} className={cn(BOTAO, "mt-1.5")}>Marcar a origem</Link>}
            </li>
          ))}
        </ul>
      )}
      <p className="text-13 text-slate-600">{NOTA_DO_CREDITO[credito]}</p>
      <div className="space-y-1.5 border-t border-line-200 pt-3">
        <h3 className="text-13 font-semibold text-volt-950">Como a venda achou a visita</h3>
        <dl className="space-y-1 text-13">
          {CERTEZAS.map(([chave, nome]) => (
            <div key={chave} className="flex justify-between gap-3">
              <dt className="text-slate-600">{nome}</dt>
              <dd className="font-data tabular-nums text-volt-950">
                {dinheiro(relatorio.certeza[chave])}
                {comTaxa && <span className="text-slate-600"> {fatia(relatorio.certeza[chave], relatorio.vendido)}</span>}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-13 text-slate-600">Sem ligação: a visita não foi ligada a uma pessoa. A venda ainda pode ter origem.</p>
      </div>
    </section>
  );
}
