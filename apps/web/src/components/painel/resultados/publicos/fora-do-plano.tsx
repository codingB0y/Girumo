"use client";

import React from "react";

import { ForaDoPlano } from "@/components/painel/fora-do-plano";
import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { PLATAFORMA } from "@/lib/jornada/publicos/tela";
import { cn } from "@/lib/utils";

import { CARTAO } from "../funil/alternar";
import { Aviso, TITULO } from "../rastreamento/comum";
import { useAcoesDasListas } from "./acoes";

const ACAO = "inline-flex min-h-11 items-center text-13 font-semibold text-cobalt-700 underline md:min-h-9";

/**
 * Públicos com o plano sem a lista de compradoras: o cartão do tamanho e, embaixo, só o que ainda dá para desfazer
 * (desligar o que está ligado e apagar lista montada). Ligar e montar não aparecem.
 */
export function PublicosForaDoPlano({ dados, podePedir, aoMudar }: { dados: PublicosDaLoja; podePedir: boolean; aoMudar: (dados: PublicosDaLoja) => void }) {
  const { recado, desligar, apagar, folhaDeConfirmacao } = useAcoesDasListas(dados, aoMudar);
  const listas = dados.publicos;
  const ligadas = listas.flatMap((p) => (["meta", "google"] as const).flatMap((pl) => (p[pl]?.ligado ? [{ p, pl }] : [])));
  const montadas = listas.filter((p) => p.pronta === null);
  return (
    <div className="space-y-4">
      <ForaDoPlano recurso="audiences" podePedir={podePedir} />
      {(ligadas.length > 0 || montadas.length > 0) && (
        <section id="publicos-meta" aria-label="Suas listas" className={cn(CARTAO, "min-w-0 scroll-mt-20 space-y-2 p-4 sm:p-5")}>
          <span id="publicos-google" className="block scroll-mt-20" />
          <h2 className={TITULO}>Suas listas</h2>
          <p className="text-13 text-slate-600">Ninguém mais entra nestas listas. Quem precisa sair continua saindo.</p>
          <Aviso recado={recado} />
          <ul>
            {ligadas.map(({ p, pl }) => (
              <li key={`${p.id}/${pl}`} className="flex flex-wrap items-center justify-between gap-3 border-t border-line-200 py-1">
                <p className="min-w-0 text-13 text-volt-950 [overflow-wrap:anywhere]">{`${p.nome} · ${PLATAFORMA[pl].nome}`}</p>
                {dados.podeMudar && (
                  <button type="button" onClick={() => void desligar(p, pl)} className={ACAO} aria-label={`Desligar “${p.nome}” ${pl === "meta" ? "na Meta" : "no Google"}`}>
                    Desligar
                  </button>
                )}
              </li>
            ))}
            {montadas.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line-200 py-1">
                <p className="min-w-0 text-13 text-volt-950 [overflow-wrap:anywhere]">{`${p.nome} · montada por você`}</p>
                {dados.podeMudar && (
                  <button type="button" onClick={() => void apagar(p)} className={ACAO} aria-label={`Apagar “${p.nome}”`}>
                    Apagar
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {folhaDeConfirmacao}
    </div>
  );
}
