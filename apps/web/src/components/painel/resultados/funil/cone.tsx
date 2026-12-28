import React, { useState, type ReactNode } from "react";

import Link from "next/link";

import { faixasDoFunil, type RelatorioDaJornada } from "@/lib/jornada/relatorio";
import { gastoNoCone } from "@/lib/jornada/retorno";
import { enderecoDeQuemParou } from "@/lib/jornada/tela-clientes";
import {
  contaDeQuemChamou, custoPorPessoa, dicaDeQuemParou, larguraDaFaixa, medidaNoMeio, passagem, ROTULO_DO_CUSTO,
} from "@/lib/jornada/tela-funil";
import type { ChaveDoFunil } from "@/lib/jornada/tipos";
import { contagem, dinheiro, inteiro } from "@/lib/resultados/anuncios-tela";
import type { AtalhoDoPeriodo, Periodo } from "@/lib/resultados/periodo-anuncios";
import { cn } from "@/lib/utils";

import { BOTAO, CARTAO } from "./alternar";
import { Conversas } from "./conversas";

/** Do claro ao escuro, de cima para baixo. */
const RAMPA = ["#92B0FF", "#6E94FF", "#4A78FF", "#2E5CF0", "#1B3FB8"];

const LINHA = "grid w-full grid-cols-[88px_minmax(0,1fr)] items-stretch gap-x-3 sm:grid-cols-[minmax(0,1fr)_240px] sm:gap-x-5";

/** Trapézio centrado: `cima` e `baixo` são as larguras em porcentagem da coluna. */
const trapezio = (cima: number, baixo: number) =>
  `polygon(${(100 - cima) / 2}% 0, ${(100 + cima) / 2}% 0, ${(100 + baixo) / 2}% 100%, ${(100 - baixo) / 2}% 100%)`;

export function EscolhaDoFunil({
  funis,
  vendidoDaLoja,
  atual,
  aoEscolher,
}: {
  funis: RelatorioDaJornada["funis"];
  /** O de "Loja toda": o de `funis` é só a parte com visita medida. */
  vendidoDaLoja: number;
  atual: ChaveDoFunil;
  aoEscolher: (funil: ChaveDoFunil) => void;
}) {
  return (
    <section aria-label="Escolher funil" className="space-y-2">
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
        <h2 className="text-13 font-semibold text-volt-950">Funil</h2>
        <p className="hidden text-13 text-slate-600 sm:block">Uma pessoa pode passar por mais de um. Na loja toda ela conta uma vez.</p>
      </div>
      <select
        aria-label="Funil"
        value={atual}
        onChange={(e) => aoEscolher(e.target.value as ChaveDoFunil)}
        className="min-h-11 w-full rounded-lg border border-line-200 bg-paper-0 px-3 text-15 text-volt-950 focus-visible:outline-2 focus-visible:outline-cobalt-500 sm:hidden"
      >
        {funis.map((f) => (
          <option key={f.chave} value={f.chave}>
            {f.nome} · {dinheiro(f.chave === "todos" ? vendidoDaLoja : f.vendido)}
          </option>
        ))}
      </select>
      <div className="hidden grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2 sm:grid">
        {funis.map((f) => (
          <button
            key={f.chave}
            type="button"
            aria-pressed={f.chave === atual}
            onClick={() => aoEscolher(f.chave)}
            className={cn(
              "flex min-h-[60px] flex-col items-start rounded-[10px] border px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500",
              f.chave === atual
                ? "border-volt-950 bg-volt-950 text-white"
                : "border-line-200 bg-paper-0 text-volt-950 hover:bg-hover-ficha",
            )}
          >
            <span className="text-13 font-semibold">{f.nome}</span>
            <span className="font-data text-13 tabular-nums">{dinheiro(f.chave === "todos" ? vendidoDaLoja : f.vendido)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * O cone e o cartão de quem parou. O número e o texto ficam fora do desenho (que é só enfeite para o leitor de tela):
 * cabem em qualquer largura e a lista se lê sozinha. Devolve as duas colunas da grade; `children` fecha a da direita.
 */
export function Cone({
  relatorio,
  periodo,
  medidaDesde,
  funil,
  atalho,
  children,
}: {
  relatorio: RelatorioDaJornada;
  periodo: Periodo;
  medidaDesde: string | null;
  funil: ChaveDoFunil;
  atalho: AtalhoDoPeriodo;
  children: ReactNode;
}) {
  const [escolhida, setEscolhida] = useState(0);
  const { faixas, doFunil, fora } = relatorio;
  const gasto = gastoNoCone(relatorio);
  const noMeio = medidaNoMeio(periodo, medidaDesde, gasto.porPessoa !== null && (relatorio.gasto ?? 0) > 0);
  const quandos = faixasDoFunil(funil).faixas.map((f) => f.quando);
  const nome = relatorio.funis.find((f) => f.chave === funil)?.nome ?? faixasDoFunil(funil).nome;
  const larguras = faixas.map((f) => larguraDaFaixa(f.pessoas, faixas[0].pessoas));
  const i = Math.max(0, Math.min(escolhida, faixas.length - 2));
  const parou = faixas.length > 1 ? faixas[i].pessoas - faixas[i + 1].pessoas : 0;
  // Só neste funil a faixa muda de conta; no Catálogo ela é mesmo o toque no botão.
  const quemChamou = funil === "x1" ? contaDeQuemChamou(relatorio.conversas) : null;
  const dica = faixas.length > 1 ? dicaDeQuemParou(quandos[i], quandos[i + 1]) : "";

  return (
    <>
      <section aria-label={`Funil: ${nome}`} className={cn(CARTAO, "p-4 max-sm:order-2 sm:p-5")}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="font-brand text-20 font-bold text-volt-950">{nome}</h2>
          <p className="text-13 text-slate-600">Pessoas, não cliques. Toque numa faixa para ver quem parou ali.</p>
        </div>
        {noMeio && <p className="mt-2 text-13 text-volt-950">{noMeio}</p>}
        <ol className="mt-4 space-y-0.5">
          {faixas.map((f, n) => {
            const seguiram = passagem(f.pessoas, n === 0 ? null : faixas[n - 1].pessoas);
            const custo = noMeio ? null : custoPorPessoa(gasto.porPessoa, f.pessoas);
            const conteudo = (
              <>
                <span
                  aria-hidden="true"
                  className="block h-full min-h-[76px]"
                  style={{
                    background: RAMPA[Math.min(n, RAMPA.length - 1)],
                    clipPath: trapezio(larguras[n], larguras[n + 1] ?? larguras[n]),
                  }}
                />
                <span className="flex min-w-0 flex-col py-1 pr-2">
                  <span className="font-brand text-28 font-bold tabular-nums text-volt-950">{inteiro(f.pessoas)}</span>
                  <span className="text-13 font-semibold text-volt-950">{f.nome}</span>
                  <span className="text-13 text-slate-600">
                    {[seguiram, custo && `${custo} ${ROTULO_DO_CUSTO[quandos[n]]}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </>
            );
            return (
              <li key={`${n}-${f.nome}`}>
                {n === faixas.length - 1 ? (
                  // Depois da última não há quem parou: não é botão.
                  <div className={LINHA}>{conteudo}</div>
                ) : (
                  <button
                    type="button"
                    aria-pressed={n === i}
                    onClick={() => setEscolhida(n)}
                    className={cn(
                      LINHA,
                      "rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500",
                      n === i ? "bg-porta-ativa" : "hover:bg-hover-ficha",
                    )}
                  >
                    {conteudo}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
        <div className={cn(LINHA, "mt-0.5")}>
          <span
            aria-hidden="true"
            className="block h-full rounded-b-lg bg-success-700"
            style={{ clipPath: trapezio(larguras.at(-1) ?? 100, larguras.at(-1) ?? 100) }}
          />
          <p className="flex flex-col py-1">
            <span className="font-brand text-28 font-bold tabular-nums text-success-700">{dinheiro(doFunil.vendido)}</span>
            <span className="text-13 font-semibold text-volt-950">
              {/* Em "Loja toda" o cone soma só o que tem visita antes; o resto está em "Sem visita medida". */}
              {fora && fora.pedidos > 0 ? "vendidos com visita medida" : "vendidos"}
            </span>
            <span className="text-13 text-slate-600">
              {contagem(doFunil.pedidos, "pedido", "pedidos")}, contando os em aberto
              {gasto.pe && ` · ${gasto.pe}`}
            </span>
          </p>
        </div>
        {quemChamou && <p className="mt-3 text-13 text-slate-600">{quemChamou}</p>}
        {/* No celular o cartão ao lado fica depois dos números e das vendas: o toque na faixa responde aqui. */}
        {faixas.length > 1 && (
          <p aria-live="polite" className="mt-3 border-t border-line-200 pt-3 text-13 text-volt-950 sm:hidden">
            Quem parou em “{faixas[i].nome}”: {inteiro(parou)} {parou === 1 ? "pessoa não passou" : "pessoas não passaram"} para “
            {faixas[i + 1].nome}”. {parou > 0 && dica}
          </p>
        )}
        {parou > 0 && (
          <Link href={enderecoDeQuemParou(atalho, funil, i)} className={cn(BOTAO, "mt-2 sm:hidden")}>
            Ver quem parou
          </Link>
        )}
      </section>

      <div className="min-w-0 space-y-4 max-sm:order-5">
        {faixas.length > 1 && (
          <section aria-live="polite" className={cn(CARTAO, "space-y-2 p-4 max-sm:hidden")}>
            <h2 className="font-brand text-15 font-bold text-volt-950">Quem parou em “{faixas[i].nome}”</h2>
            <p className="text-15 text-volt-950">
              <span className="font-brand text-20 font-bold tabular-nums">{inteiro(parou)}</span>{" "}
              {parou === 1 ? "pessoa não passou" : "pessoas não passaram"} para “{faixas[i + 1].nome}”.
            </p>
            {parou > 0 && <p className="text-13 text-slate-600">{dica}</p>}
            {parou > 0 && (
              <Link href={enderecoDeQuemParou(atalho, funil, i)} className={BOTAO}>
                Ver quem parou
              </Link>
            )}
          </section>
        )}
        {fora && fora.pedidos > 0 && (
          <section className={cn(CARTAO, "space-y-2 p-4")}>
            <h2 className="font-brand text-15 font-bold text-volt-950">Sem visita medida</h2>
            <p className="text-15 text-volt-950">
              {contagem(fora.pedidos, "pedido", "pedidos")} · {dinheiro(fora.valor)} pagos
            </p>
            <p className="text-13 text-slate-600">
              Pedidos sem visita vista pela etiqueta antes. Ficam fora do funil. Só os pagos entram no total vendido.
            </p>
          </section>
        )}
        {relatorio.conversas && <Conversas conversas={relatorio.conversas} />}
        {children}
      </div>
    </>
  );
}
