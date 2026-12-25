"use client";

import React, { useRef } from "react";
import { ArrowDown, ArrowUp, ArrowUpToLine } from "lucide-react";

import { focarDepois } from "@/components/painel/modelos/formulario";
import type { NumerosDoProduto, Produto } from "@/lib/produtos/tela";
import { estoqueEmPalavras, reais } from "@/lib/produtos/texto";
import { cn } from "@/lib/utils";

import { CartaoDoProduto, SeloDoProduto, SelosDoProduto } from "./cartao-do-produto";

const inteiro = (n: number) => n.toLocaleString("pt-BR");

const BOTAO_DE_ORDEM =
  "grid h-8 w-11 place-items-center rounded-lg text-slate-600 hover:bg-canvas-100 hover:text-volt-950 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-cobalt-500";

const COLUNAS = ["Viram", "Na sacola", "Compraram", "Vendido"] as const;
/** Os quatro números em colunas quando a lista é larga; embaixo do nome quando é estreita. */
const NUMEROS = "grid w-full grid-cols-2 gap-x-4 gap-y-1 @2xl:w-[22rem] @2xl:flex-none @2xl:grid-cols-[1fr_1fr_1fr_1.5fr] @2xl:gap-x-2 @2xl:text-right";

export function ListaDeProdutos({ produtos, total, naoSalvos, escolhido, aoEscolher, mover, numeros }: {
  produtos: readonly Produto[];
  /** Quantos há na lista inteira: a última linha desenhada ainda pode descer. */
  total: number;
  /** Ids com texto digitado que ainda não está gravado. */
  naoSalvos: ReadonlySet<string>;
  escolhido: string | null;
  aoEscolher: (id: string) => void;
  /** `null` = não dá para ordenar agora (busca, filtro ou sem permissão). */
  mover: ((de: number, para: number) => void) | null;
  /** `null` = a loja não tem a Jornada, e as colunas não existem. */
  numeros: ReadonlyMap<string, NumerosDoProduto> | null;
}) {
  const arrastado = useRef<number | null>(null);

  function levar(de: number, para: number) {
    const { id } = produtos[de];
    mover!(de, para);
    // Na ponta o botão do mesmo sentido fica desligado: o foco vai para o outro.
    const sobe = para < de ? para > 0 : para === total - 1;
    focarDepois(`produto-${id}-${sobe ? "subir" : "descer"}`);
  }

  return (
    <div className="@container">
      {numeros && (
        <div aria-hidden="true" className="hidden items-center justify-end gap-3 border-b border-line-200 px-4 py-2 text-13 text-slate-600 @2xl:flex">
          <div className={NUMEROS}>
            {COLUNAS.map((c) => <span key={c}>{c}</span>)}
          </div>
        </div>
      )}
      <ul aria-label="Produtos">
        {produtos.map((p, i) => {
          const n = numeros?.get(p.id);
          const aberto = p.id === escolhido;
          return (
            <li
              key={p.id}
              data-produto={p.id}
              draggable={mover !== null}
              onDragStart={(e) => {
                arrastado.current = i;
                e.dataTransfer.effectAllowed = "move";
                // O Firefox só começa o arrasto com algum dado.
                e.dataTransfer.setData("text/plain", p.id);
              }}
              onDragOver={(e) => {
                if (arrastado.current !== null) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (arrastado.current !== null) mover?.(arrastado.current, i);
                arrastado.current = null;
              }}
              onDragEnd={() => {
                arrastado.current = null;
              }}
              className={cn(
                "flex items-center gap-2 border-b border-line-200 px-3 py-2 last:border-b-0 [content-visibility:auto] [contain-intrinsic-size:auto_80px] sm:px-4",
                aberto ? "bg-cobalt-500/10" : "hover:bg-hover-ficha",
                mover && "cursor-grab",
              )}
            >
              {mover && (
                <div className="flex flex-none flex-col">
                  <button type="button" className={BOTAO_DE_ORDEM} disabled={i === 0} onClick={() => levar(i, 0)} aria-label={`Levar ${p.nome} para o topo`}>
                    <ArrowUpToLine className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button type="button" id={`produto-${p.id}-subir`} className={BOTAO_DE_ORDEM} disabled={i === 0} onClick={() => levar(i, i - 1)} aria-label={`Subir ${p.nome}`}>
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button type="button" id={`produto-${p.id}-descer`} className={BOTAO_DE_ORDEM} disabled={i === total - 1} onClick={() => levar(i, i + 1)} aria-label={`Descer ${p.nome}`}>
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                <button type="button" id={`produto-${p.id}`} aria-pressed={aberto} onClick={() => aoEscolher(p.id)} className="flex min-h-[60px] min-w-0 flex-1 basis-56 items-center focus-visible:outline-2 focus-visible:outline-cobalt-500">
                  <CartaoDoProduto nome={p.nome} embaixo={p.nome === p.nomeDaYampi ? undefined : p.nomeDaYampi} foto={p.foto?.url} preco={p.preco} detalhe={estoqueEmPalavras(p.estoque)}>
                    {naoSalvos.has(p.id) && <SeloDoProduto alerta>não salvo</SeloDoProduto>}
                    <SelosDoProduto escondido={p.escondido} escondidas={p.escondidas} semEstoque={p.semEstoque} foraDoCatalogo={p.foraDoCatalogo} />
                  </CartaoDoProduto>
                </button>
                {numeros && (
                  <dl className={cn(NUMEROS, "text-13 tabular-nums")}>
                    {[n && inteiro(n.viram), n && inteiro(n.naSacola), n && inteiro(n.pedidos), n && reais(n.vendido)].map((v, c) => (
                      <div key={COLUNAS[c]} className="flex min-w-0 flex-wrap justify-between gap-x-2 @2xl:block">
                        <dt className="text-slate-600 @2xl:sr-only">{COLUNAS[c]}</dt>
                        <dd className="whitespace-nowrap font-data text-volt-950">{v ?? "—"}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
