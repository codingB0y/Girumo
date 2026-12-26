"use client";

import React, { useState } from "react";

import { ForaDoPlano } from "@/components/painel/fora-do-plano";
import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { PLATAFORMA } from "@/lib/jornada/publicos/tela";
import { cn } from "@/lib/utils";

import { CARTAO } from "../funil/alternar";
import { Aviso, PRINCIPAL, TITULO, type Recado } from "../rastreamento/comum";
import { useAcoesDasListas, useRolarAteAAncora } from "./acoes";
import { conectarAMeta } from "./meta";

const ACAO = "inline-flex min-h-11 items-center text-13 font-semibold text-cobalt-700 underline md:min-h-9";

/** A resposta de um desligar pode vir sem o plano (leitura falhou depois de gravar): a trava que já havia fica. */
export const mantendoATrava = (antes: PublicosDaLoja, novos: PublicosDaLoja): PublicosDaLoja => ({ foraDoPlano: antes.foraDoPlano, ...novos });

type Props = { dados: PublicosDaLoja; podePedir: boolean; aoMudar: (dados: PublicosDaLoja) => void; recarregar: () => void };

/**
 * Públicos com o plano sem a lista de compradoras: o cartão do tamanho e, embaixo, só o que ainda dá para desfazer
 * (desligar o que está ligado, apagar lista montada e reconectar a Meta para quem sai poder sair). Ligar e montar não
 * aparecem.
 */
export function PublicosForaDoPlano({ dados, podePedir, aoMudar, recarregar }: Props) {
  const { recado, desligar, apagar, folhaDeConfirmacao } = useAcoesDasListas(dados, (novos) => aoMudar(mantendoATrava(dados, novos)));
  const [conectando, setConectando] = useState(false);
  const [recadoDaMeta, setRecadoDaMeta] = useState<Recado>(null);
  useRolarAteAAncora();
  const listas = dados.publicos;
  const ligadas = listas.flatMap((p) => (["meta", "google"] as const).flatMap((pl) => (p[pl]?.ligado ? [{ p, pl }] : [])));
  // A montada com envio ligado já aparece em cima, com o Desligar.
  const montadas = listas.filter((p) => p.pronta === null && !p.meta?.ligado && !p.google?.ligado);
  const { conexao } = dados.meta;
  const reconectar = (conexao === "reconectar" || conexao === "so_leitura") && listas.some((p) => p.meta?.jaExisteLa);
  return (
    <div className="space-y-4">
      <ForaDoPlano recurso="audiences" podePedir={podePedir} />
      {/* Fora do bloco: desligar ou apagar a última lista ainda mostra a confirmação. */}
      <Aviso recado={recado} />
      {(ligadas.length > 0 || montadas.length > 0 || reconectar) && (
        <section id="publicos-meta" aria-label="Suas listas" className={cn(CARTAO, "min-w-0 scroll-mt-20 space-y-2 p-4 sm:p-5")}>
          <span id="publicos-google" className="block scroll-mt-20" />
          <h2 className={TITULO}>Suas listas</h2>
          <p className="text-13 text-slate-600">
            {`Ninguém mais entra nestas listas. Quem precisa sair ${reconectar ? "espera a Meta ser conectada de novo" : "continua saindo"}.`}
          </p>
          {reconectar && dados.podeMudar && (
            <button type="button" disabled={conectando} onClick={() => void conectarAMeta(setConectando, setRecadoDaMeta, recarregar)} className={PRINCIPAL}>
              Conectar a Meta de novo
            </button>
          )}
          <Aviso recado={recadoDaMeta} />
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
            {montadas.map((p) => {
              // Parada e já usada: o banco não apaga, e não há mais o que parar.
              const parada = !p.ativa && !!(p.meta?.jaExisteLa || p.google?.ultimoEnvio);
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line-200 py-1">
                  <p className="min-w-0 text-13 text-volt-950 [overflow-wrap:anywhere]">{`${p.nome} · montada por você${parada ? " · parada" : ""}`}</p>
                  {dados.podeMudar && !parada && (
                    <button type="button" onClick={() => void apagar(p)} className={ACAO} aria-label={`Apagar “${p.nome}”`}>
                      Apagar
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {folhaDeConfirmacao}
    </div>
  );
}
