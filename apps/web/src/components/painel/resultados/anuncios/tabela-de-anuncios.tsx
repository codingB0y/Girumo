"use client";

// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de aba-plano.tsx).
import React, { useState } from "react";

import {
  alternado,
  colunasDaLinha,
  conversasDaLinha,
  linhasVisiveis,
  SEM_VENDA_DO_WHATSAPP,
  type Contas,
  type NoDaTabela,
} from "@/lib/resultados/anuncios-linhas";
import type { LinhaRelatorio } from "@/lib/resultados/relatorio-anuncios";
import { cn } from "@/lib/utils";
import { MiniFunilA } from "./mini-funil";

type Props = {
  arvore: readonly NoDaTabela[];
  total: Contas;
  /** As campanhas com gasto: só elas entram no retorno do total. */
  comGasto: Contas | null;
  onVerQuem: (linha: LinhaRelatorio) => void;
  /** Chaves abertas na primeira pintura (o teste desenha sem clicar). */
  abertosDeInicio?: readonly string[];
};

const COLUNAS_DE_NUMERO = ["Cadastros", "Compraram", "Vendido", "Retorno"] as const;
/** Cada nível entra 28 px para a direita. */
const RECUO = 28;
const NUMERO = "font-data px-3 py-3 text-right tabular-nums";
const BOTAO_PEQUENO =
  "inline-flex flex-none items-center rounded-md text-13 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

/** O "—" do retorno de campanha de conversa: o motivo no mouse (`title`) e no leitor de tela. */
export function RetornoSemVenda() {
  return (
    // `relative`: sem isso o texto escondido escapa da tabela que rola e alarga a página.
    <span title={SEM_VENDA_DO_WHATSAPP} className="relative">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{SEM_VENDA_DO_WHATSAPP}</span>
    </span>
  );
}

/**
 * Tabela campanha › conjunto › anúncio (spec 2026-10-10-funil-anuncios §4, mockup
 * Main): abre e fecha por nível, mini-funil A em cada linha, gasto e retorno só na
 * campanha (conjunto e anúncio mostram "—"). "Ver quem" só no anúncio: abre a gaveta.
 */
export function TabelaDeAnuncios({ arvore, total, comGasto, onVerQuem, abertosDeInicio = [] }: Props) {
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(() => new Set(abertosDeInicio));
  const alternar = (chave: string) => setAbertos((atual) => alternado(atual, chave));
  const doTotal = colunasDaLinha(total);
  // A coluna só existe em loja com conversa no período.
  const comConversas = (total.conversas ?? 0) > 0;
  // Com uma coluna a mais, o respiro das outras encolhe para a tabela caber no computador.
  const numero = cn(NUMERO, comConversas && "px-2");
  // Até onde vai o nome da campanha sem empurrar o Retorno para fora da tela do computador. Mais comprido, quebra em duas linhas.
  const larguraDoNome = comConversas ? 200 : 214;

  return (
    <div className="overflow-x-auto">
      <table
        aria-label="Resultado por campanha, conjunto e anúncio"
        className="w-full min-w-[980px] border-collapse text-15 text-volt-950"
      >
        <thead>
          <tr className="border-y border-line-200 bg-canvas-100 text-13 text-slate-600">
            <th scope="col" className="py-2.5 pl-5 pr-3 text-left font-medium">
              Campanha › conjunto › anúncio
            </th>
            <th scope="col" className="px-3 py-2.5 text-left font-medium">
              Do cadastro à compra
            </th>
            {["Gasto", ...(comConversas ? ["Conversas"] : []), ...COLUNAS_DE_NUMERO].map((c) => (
              <th key={c} scope="col" className={cn("px-3 py-2.5 text-right font-medium last:pr-5", comConversas && "px-2")}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhasVisiveis(arvore, abertos).map(({ no, profundidade, aberto }) => {
            const col = colunasDaLinha(no.linha);
            const conversas = conversasDaLinha(no.linha);
            // O anúncio tem o "Ver quem" ao lado: aberta até ele, a tabela pode rolar.
            const ehAnuncio = no.linha.nivel === "anuncio";
            return (
              <tr key={no.chave} className={cn("border-b border-line-200", profundidade > 0 && "bg-canvas-100/40")}>
                <th
                  scope="row"
                  className="py-1.5 pr-3 text-left font-normal"
                  style={{ paddingLeft: `${14 + profundidade * RECUO}px` }}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {no.filhos.length > 0 ? (
                      <button
                        type="button"
                        aria-expanded={aberto}
                        aria-label={`${aberto ? "Fechar" : "Abrir"} ${no.rotulo}`}
                        onClick={() => alternar(no.chave)}
                        className={cn(BOTAO_PEQUENO, "h-8 w-8 justify-center text-slate-600 hover:bg-canvas-100")}
                      >
                        <svg
                          aria-hidden="true"
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          className={cn("transition-transform", aberto && "rotate-90")}
                        >
                          <path d="M9 6l6 6-6 6" />
                        </svg>
                      </button>
                    ) : (
                      <span aria-hidden="true" className="w-8 flex-none" />
                    )}
                    <span
                      className="flex min-w-0 max-w-[340px] flex-col"
                      style={ehAnuncio ? undefined : { maxWidth: larguraDoNome - profundidade * RECUO }}
                    >
                      <span className="text-12 text-slate-600">{no.tipo}</span>
                      <span
                        title={no.rotulo}
                        className={cn(ehAnuncio ? "truncate" : "line-clamp-2 [overflow-wrap:anywhere]", profundidade === 0 && "font-semibold")}
                      >
                        {no.rotulo}
                      </span>
                    </span>
                    {ehAnuncio && (
                      <button
                        type="button"
                        aria-label={`Ver quem veio por ${no.rotulo}`}
                        onClick={() => onVerQuem(no.linha)}
                        className={cn(
                          BOTAO_PEQUENO,
                          "ml-auto min-h-8 border border-line-200 bg-paper-0 px-2.5 text-volt-950 hover:bg-canvas-100",
                        )}
                      >
                        Ver quem
                      </button>
                    )}
                  </div>
                </th>
                <td className="px-3 py-1.5">
                  <MiniFunilA contas={no.linha} estreito={comConversas} />
                </td>
                <td className={numero}>{col.gasto}</td>
                {comConversas && (
                  <td className={numero}>
                    {conversas.quantas}
                    {/* Quebra só entre o valor e "por conversa": a coluna fica estreita. */}
                    {conversas.porConversa && (
                      <span className="ml-auto block w-min text-12 text-slate-600">
                        {conversas.porConversa.replace(" conversa", "\u00a0conversa")}
                      </span>
                    )}
                  </td>
                )}
                <td className={numero}>{col.cadastros}</td>
                <td className={numero}>{col.compraram}</td>
                <td className={cn(numero, "font-medium text-success-700")}>{col.vendido}</td>
                <td className={cn(numero, "pr-5 font-medium")}>{conversas.semVenda ? <RetornoSemVenda /> : col.retorno}</td>
              </tr>
            );
          })}
          <tr className="font-semibold">
            <th scope="row" className="py-3.5 pl-5 pr-3 text-left">
              Total dos anúncios
            </th>
            <td className="px-3 py-1.5">
              <MiniFunilA contas={total} estreito={comConversas} />
            </td>
            <td className={numero}>{doTotal.gasto}</td>
            {comConversas && <td className={numero}>{conversasDaLinha(total).quantas}</td>}
            <td className={numero}>{doTotal.cadastros}</td>
            <td className={numero}>{doTotal.compraram}</td>
            <td className={cn(numero, "text-success-700")}>{doTotal.vendido}</td>
            <td className={cn(numero, "pr-5")}>{comGasto ? colunasDaLinha(comGasto).retorno : "—"}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
