"use client";

import React, { useCallback, useEffect, useState } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { ehRespostaDoQuiz, linhasDoQuiz, type PerguntaDoQuiz } from "@/lib/jornada/quiz";
import { mensagemDoErro } from "@/lib/jornada/tela-funil";
import { contagem, inteiro } from "@/lib/resultados/anuncios-tela";
import { cn } from "@/lib/utils";

import { CARTAO } from "./alternar";

type Estado = { perguntas: PerguntaDoQuiz[] } | { erro: string | null } | null;

/** Só no funil Quiz. Busca sozinho: não segue o filtro de período da tela. */
export function QuizPerguntas() {
  const [estado, setEstado] = useState<Estado>(null);
  const carregar = useCallback(async () => {
    setEstado(null);
    try {
      const r = await fetch("/api/jornada/quiz", { cache: "no-store" });
      const corpo: unknown = await r.json().catch(() => null);
      if (!r.ok || !ehRespostaDoQuiz(corpo)) return setEstado({ erro: mensagemDoErro(r.status, corpo) });
      setEstado({ perguntas: corpo.perguntas });
    } catch {
      setEstado({ erro: null });
    }
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  return (
    <section className={cn(CARTAO, "space-y-4 p-4 sm:p-6")}>
      <div>
        <h2 className="font-brand text-20 font-bold text-volt-950">Em que pergunta as pessoas pararam</h2>
        <p className="mt-1 text-13 text-slate-600">
          Últimos 90 dias. Este quadro não muda com o período escolhido acima. Quem abriu o quiz em duas visitas conta
          duas vezes.
        </p>
      </div>
      <Conteudo estado={estado} aoTentarDeNovo={carregar} />
    </section>
  );
}

function Conteudo({ estado, aoTentarDeNovo }: { estado: Estado; aoTentarDeNovo: () => void }) {
  if (estado === null) {
    return <div role="status" aria-label="Carregando as perguntas do quiz" className="pn-skeleton h-40 rounded-xl" />;
  }
  if ("erro" in estado) {
    return <ErroDeCarga titulo={estado.erro ?? "Não deu para carregar as perguntas do quiz."} aoTentarDeNovo={aoTentarDeNovo} />;
  }
  if (estado.perguntas.length === 0) {
    return <p className="text-15 text-slate-600">Ninguém respondeu o quiz nos últimos 90 dias.</p>;
  }
  return (
    <ol className="space-y-3">
      {linhasDoQuiz(estado.perguntas).map((l) => (
        <li key={l.n} className="space-y-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-15 font-semibold text-volt-950">Pergunta {l.n}</span>
            <span className="text-15 font-bold tabular-nums text-volt-950">{inteiro(l.pessoas)}</span>
          </div>
          <div aria-hidden className="h-2 overflow-hidden rounded-full bg-canvas-100">
            <div className="h-full rounded-full bg-cobalt-500" style={{ width: `${l.largura}%` }} />
          </div>
          {Boolean(l.puladas) && (
            <p className="text-13 text-slate-600">{contagem(l.puladas!, "pulou", "pularam")} esta pergunta</p>
          )}
          {l.pararam !== null && (
            <p className="text-13 text-slate-600">
              {contagem(l.pararam, "parou", "pararam")} desde a pergunta {l.n - 1}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
