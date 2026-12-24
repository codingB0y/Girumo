import React, { useEffect } from "react";

import Link from "next/link";

import type { LinhaDaFonte, SituacaoDaFonte } from "@/lib/jornada/fontes";
import { acoesPrioritarias, O_QUE_CONTA, type OrigemConhecida } from "@/lib/jornada/tela-rastreamento";
import { cn } from "@/lib/utils";

import { BOTAO } from "../funil/alternar";
import { AJUDA, Cartao } from "./comum";

const ESTADO: Record<SituacaoDaFonte, { texto: string; cor: string; ponto: string }> = {
  ok: { texto: "Funcionando", cor: "text-success-700", ponto: "bg-success-700" },
  parada: { texto: "Parado", cor: "text-danger-700", ponto: "bg-danger-700" },
  nao_ligada: { texto: "Não ligado", cor: "text-slate-600", ponto: "bg-slate-600" },
  sem_sinal: { texto: "Sem sinal recente", cor: "text-slate-600", ponto: "bg-slate-600" },
  erro: { texto: "Não deu para ler", cor: "text-slate-600", ponto: "bg-line-200" },
};

const COLUNAS = "md:grid md:grid-cols-[1.1fr_1.8fr_1fr_0.9fr] md:gap-x-4";

export function TabelaDeFontes({ fontes }: { fontes: LinhaDaFonte[] }) {
  // O aviso do sino chega com `#fonte-bling`: a linha só existe depois da leitura, então quem rola é a tela.
  useEffect(() => {
    const alvo = window.location.hash.startsWith("#fonte-") && document.getElementById(window.location.hash.slice(1));
    if (!alvo) return;
    alvo.scrollIntoView({ block: "center" });
    alvo.focus({ preventScroll: true });
  }, []);
  return (
    <div role="table" aria-label="De onde vêm os dados">
      <div role="row" className={cn("hidden border-b border-line-200 pb-2 text-13 text-slate-600", COLUNAS)}>
        {["Fonte", "O que ela conta", "Último sinal", "Estado"].map((c) => (
          <span role="columnheader" key={c}>{c}</span>
        ))}
      </div>
      {fontes.map((f) => {
        const e = ESTADO[f.situacao];
        return (
          <div
            role="row"
            key={f.id}
            id={`fonte-${f.id}`}
            tabIndex={-1}
            data-fonte={f.id}
            className={cn("border-b border-line-200 py-3 last:border-b-0 focus:outline-2 focus:outline-cobalt-500", COLUNAS)}
          >
            <span role="rowheader" className="block text-15 font-medium text-volt-950">{f.nome}</span>
            <span role="cell" className="block text-13 text-slate-600">
              {O_QUE_CONTA[f.id]}
              {f.detalhe && <span className="mt-1 block text-volt-950">{f.detalhe}</span>}
              {f.acao && (
                <span className="mt-1 block">
                  {f.acao.href ? (
                    <Link href={f.acao.href} className="inline-flex min-h-11 items-center font-semibold text-cobalt-500 underline md:min-h-9">
                      {f.acao.texto}
                    </Link>
                  ) : (
                    <span className="font-medium text-volt-950">{f.acao.texto}</span>
                  )}
                </span>
              )}
            </span>
            <span role="cell" className="block text-13 text-slate-600">{f.sinal}</span>
            <span role="cell" className={cn("mt-1 flex items-start gap-2 text-13 font-medium md:mt-0", e.cor)}>
              <span aria-hidden="true" className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", e.ponto)} />
              {e.texto}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function OrigemDasVendas({ origem }: { origem: OrigemConhecida | null }) {
  const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return (
    <Cartao titulo="Vendas com origem conhecida" ajuda="Vendas pagas dos últimos 30 dias, em valor.">
      {!origem ? (
        <p className="text-15 text-slate-600">Ainda não há venda paga nos últimos 30 dias.</p>
      ) : (
        <>
          <p className="font-brand text-28 font-bold text-volt-950">{origem.conhecida}%</p>
          <div aria-hidden="true" className="flex h-2.5 overflow-hidden rounded-full bg-canvas-100">
            <span className="bg-cobalt-500" style={{ width: `${origem.confirmadas}%` }} />
            <span className="bg-cobalt-500/40" style={{ width: `${origem.ligadas}%` }} />
            <span className="bg-slate-600/30" style={{ width: `${origem.semLigacao}%` }} />
          </div>
          <ul className={cn(AJUDA, "space-y-1")}>
            <li>{origem.confirmadas}% confirmadas por código, clique ou pedido do site</li>
            <li>{origem.ligadas}% ligadas pelo telefone ou contadas pela cliente</li>
            {origem.valorSemLigacao > 0 && (
              <li>{origem.semLigacao}% com origem, mas sem ligação com a cliente, {reais(origem.valorSemLigacao)}</li>
            )}
            <li>{origem.sem}% sem origem, {reais(origem.valorSem)}</li>
          </ul>
        </>
      )}
    </Cartao>
  );
}

export function OQueFazer({ fontes }: { fontes: LinhaDaFonte[] }) {
  const acoes = acoesPrioritarias(fontes);
  return (
    <Cartao titulo="O que mais aumenta esse número agora">
      {acoes.length === 0 ? (
        <p className="text-15 text-slate-600">Nada parado e nada para ligar agora.</p>
      ) : (
        <ul>
          {acoes.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-200 py-3 first:pt-0 last:border-b-0 last:pb-0">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-15 font-semibold text-volt-950">{f.nome}</p>
                <p className={AJUDA}>{f.acao!.texto}</p>
              </div>
              {f.acao!.href && (
                <Link href={f.acao!.href} aria-label={`Abrir: ${f.nome}`} className={BOTAO}>
                  Abrir
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </Cartao>
  );
}
