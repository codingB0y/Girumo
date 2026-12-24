"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { nomeDaSemana, resumoDaSemana, ultimaSemanaFechada, type ResumoDaSemana } from "@/lib/jornada/resumo-semanal";
import { ehRespostaDoRelatorio, ehRespostaDosCortes } from "@/lib/jornada/tela-funil";
import type { Carga } from "@/lib/painel/types";
import { contagem, dinheiro } from "@/lib/resultados/anuncios-tela";
import type { Periodo } from "@/lib/resultados/periodo-anuncios";
import { cn } from "@/lib/utils";

import { BOTAO, CARTAO } from "./alternar";

export type PropsDoCartaoDoResumo = {
  semana: Periodo;
  carga: Carga;
  resumo: ResumoDaSemana | null;
  aoTentarDeNovo: () => void;
};

const TOM = { alta: "text-success-700", queda: "text-danger-700", neutro: "text-slate-600" } as const;
const UMA_CASA = { minimumFractionDigits: 1, maximumFractionDigits: 1 } as const;
const SUBTITULO = "text-13 font-semibold text-slate-600";

/** Só desenha. */
export function CartaoDoResumo({ semana, carga, resumo, aoTentarDeNovo }: PropsDoCartaoDoResumo) {
  return (
    <section aria-label="Resumo da semana" className={cn(CARTAO, "space-y-3 p-5")}>
      <h2 className="font-brand text-16 font-bold text-volt-950">Resumo da semana · {nomeDaSemana(semana)}</h2>
      {carga === "erro" ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-15 text-slate-600">Não deu para carregar o resumo.</p>
          <button type="button" onClick={aoTentarDeNovo} className={BOTAO}>
            Tentar de novo
          </button>
        </div>
      ) : !resumo ? (
        <div role="status" aria-label="Carregando o resumo da semana" className="pn-skeleton h-24 rounded-lg" />
      ) : (
        <Pronto resumo={resumo} />
      )}
    </section>
  );
}

function Pronto({ resumo }: { resumo: ResumoDaSemana }) {
  const { anuncios, origens, acao } = resumo;
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-[1fr_1fr_1.3fr]">
      <div className="space-y-1">
        {resumo.pagos > 0 ? (
          <>
            <p className="font-brand text-28 font-bold text-volt-950">{dinheiro(resumo.vendido)}</p>
            <p className="text-13 text-slate-600">{contagem(resumo.pagos, "pedido pago", "pedidos pagos")}</p>
          </>
        ) : (
          <p className="text-15 font-semibold text-volt-950">Nenhuma venda paga nesta semana.</p>
        )}
        <p className={cn("text-13", TOM[resumo.comparacao.tom])}>{resumo.comparacao.texto}</p>
        {anuncios && (
          <p className="text-13 text-slate-600">
            Gasto em anúncio: {dinheiro(anuncios.gasto)}. Vendas de anúncio: {dinheiro(anuncios.vendido)}.
            {anuncios.vezes !== null && ` Voltou ${anuncios.vezes.toLocaleString("pt-BR", UMA_CASA)} vezes.`}
          </p>
        )}
      </div>

      {(origens.length > 0 || resumo.perda) && (
        <div className="min-w-0 space-y-3">
          {origens.length > 0 && (
            <div className="space-y-1">
              <h3 className={SUBTITULO}>Mais vendeu</h3>
              <ul className="space-y-0.5">
                {origens.map((o) => (
                  <li key={`${o.nome}|${o.detalhe}`} className="flex justify-between gap-3 text-13 text-volt-950">
                    <span className="min-w-0 break-words">
                      {o.nome}
                      {o.detalhe && <span className="text-slate-600"> · {o.detalhe}</span>}
                    </span>
                    <span className="whitespace-nowrap font-semibold">{dinheiro(o.vendido)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {resumo.perda && (
            <div className="space-y-1">
              <h3 className={SUBTITULO}>O passo que mais perde gente</h3>
              <p className="text-13 text-volt-950">{resumo.perda}</p>
            </div>
          )}
        </div>
      )}

      <div className="space-y-2 md:col-span-2 lg:col-span-1">
        <h3 className={SUBTITULO}>O que fazer amanhã</h3>
        <p className="text-15 text-volt-950">{acao.texto}</p>
        {/* O cartão já mora no funil: "Ver o funil" só faz sentido no e-mail. */}
        {acao.href !== "/painel/resultados" && (
          <Link href={acao.href} className={BOTAO}>
            {acao.rotulo}
          </Link>
        )}
      </div>
    </div>
  );
}

async function ler<T>(url: string, valido: (v: unknown) => v is T, signal: AbortSignal): Promise<T> {
  const r = await fetch(url, { cache: "no-store", signal });
  const corpo: unknown = await r.json().catch(() => null);
  if (!r.ok || !valido(corpo)) throw new Error("resumo da semana");
  return corpo;
}

/**
 * A última semana fechada, com a mesma conta do e-mail de segunda (`resumoDaSemana`). Não acompanha o período nem o
 * funil escolhidos na tela.
 */
export function ResumoDaSemanaNoFunil() {
  const [semana] = useState(() => ultimaSemanaFechada(new Date()));
  const [estado, setEstado] = useState<{ carga: Carga; resumo: ResumoDaSemana | null }>({
    carga: "carregando",
    resumo: null,
  });
  const [tentativa, setTentativa] = useState(0);
  const { de, ate } = semana;

  useEffect(() => {
    const cancelar = new AbortController();
    const q = `de=${de}&ate=${ate}`;
    Promise.all([
      ler(`/api/jornada/relatorio?${q}`, ehRespostaDoRelatorio, cancelar.signal),
      ler(`/api/jornada/cortes?${q}&por=origem`, ehRespostaDosCortes, cancelar.signal),
    ])
      .then(([r, c]) => setEstado({ carga: "ok", resumo: resumoDaSemana(r.relatorio, c.linhas) }))
      .catch(() => {
        if (!cancelar.signal.aborted) setEstado({ carga: "erro", resumo: null });
      });
    return () => cancelar.abort();
  }, [de, ate, tentativa]);

  const tentarDeNovo = useCallback(() => {
    setEstado({ carga: "carregando", resumo: null });
    setTentativa((n) => n + 1);
  }, []);

  return <CartaoDoResumo semana={semana} {...estado} aoTentarDeNovo={tentarDeNovo} />;
}
