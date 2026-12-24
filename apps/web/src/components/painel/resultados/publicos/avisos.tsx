"use client";

import React, { useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import type { AjustesDaJornada } from "@/lib/jornada/ajustes";
import type { Contagens, ResumoDasConversoes } from "@/lib/jornada/conversoes/painel";
import { AVISOS_DA_TELA, valorDoAviso } from "@/lib/jornada/conversoes/tela";
import { quandoFoi } from "@/lib/jornada/fonte-parada";
import { PLATAFORMA, type Plataforma } from "@/lib/jornada/publicos/tela";
import { cn } from "@/lib/utils";

import { BOTAO, CARTAO } from "../funil/alternar";
import { AJUDA, Aviso, gravar, PRINCIPAL, TITULO, type Recado } from "../rastreamento/comum";
import { FolhaDoDestino } from "./destino";

const PLATAFORMAS: readonly Plataforma[] = ["meta", "google"];
const nomeDoEvento = (e: string) => AVISOS_DA_TELA.find((a) => a.evento === e)?.nome ?? e;

function Numeros({ c }: { c: Contagens }) {
  const resto = [c.aguardando > 0 && `${c.aguardando} aguardando`, c.fora > 0 && `${c.fora} não foram`].filter(Boolean).join(" · ");
  return (
    <>
      <span className="font-data text-15 font-semibold tabular-nums text-volt-950">{c.aceitas.toLocaleString("pt-BR")}</span>
      {resto && <span className="block text-12 text-slate-600">{resto}</span>}
    </>
  );
}

type Props = { resumo: ResumoDasConversoes; ajustes: AjustesDaJornada | null; aoMudar: () => void };

export function AvisosDeVenda({ resumo, ajustes, aoMudar }: Props) {
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const [escolhendo, setEscolhendo] = useState(false);
  const [recado, setRecado] = useState<Recado>(null);
  const celula = (evento: string, p: Plataforma, c: Contagens) =>
    evento === "pedido" && p === "google" ? <span className="text-13 text-slate-600">não envia</span> : <Numeros c={c} />;

  async function desligar() {
    const ok = await pedirConfirmacao({
      titulo: "Desligar o envio",
      texto: "O que já estava na fila termina de sair por ela; o que vier depois sai como antes.",
      rotulo: "Desligar",
    });
    if (!ok) return;
    const r = await gravar("/api/jornada/ajustes", { conversoes: null });
    if (!r.ok) return setRecado({ erro: true, texto: r.erro });
    setRecado({ erro: false, texto: "Envio desligado." });
    aoMudar();
  }

  return (
    <section aria-label="O que a Girumo avisa para o anúncio" className={cn(CARTAO, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <h2 className={TITULO}>O que a Girumo avisa para o anúncio</h2>
        <span className={cn("rounded-md border border-line-200 px-2 py-0.5 text-13 font-semibold", resumo.ligado ? "text-success-700" : "text-slate-600")}>
          {resumo.ligado ? "Ligado" : "Desligado"}
        </span>
      </div>
      {resumo.problema && <p role="alert" className="px-4 pb-3 text-13 text-danger-700 sm:px-5">{resumo.problema}</p>}
      {resumo.parcial && <p role="status" className="px-4 pb-3 text-13 text-slate-600 sm:px-5">Há mais avisos do que os contados: os números são um piso.</p>}

      <table className="hidden w-full table-fixed border-collapse text-13 md:table">
        <thead>
          <tr className="border-t border-line-200 text-slate-600">
            <th scope="col" className="w-[18%] px-5 py-2 text-left font-medium">Aviso</th>
            <th scope="col" className="w-[40%] px-2 py-2 text-left font-medium">Quando sai</th>
            <th scope="col" className="w-[14%] px-2 py-2 text-left font-medium">Valor enviado</th>
            <th scope="col" className="w-[14%] px-2 py-2 text-right font-medium">Meta, 7 dias</th>
            <th scope="col" className="w-[14%] px-2 py-2 pr-5 text-right font-medium">Google, 7 dias</th>
          </tr>
        </thead>
        <tbody>
          {AVISOS_DA_TELA.map((a) => {
            const n = resumo.avisos.find((x) => x.evento === a.evento)!;
            return (
              <tr key={a.evento} className="border-t border-line-200 align-top">
                <th scope="row" className="px-5 py-3 text-left font-semibold text-volt-950">{a.nome}</th>
                <td className="px-2 py-3 text-slate-600">{a.quando}</td>
                <td className="px-2 py-3 text-volt-950">{a.valor}</td>
                {PLATAFORMAS.map((p) => <td key={p} className="px-2 py-3 text-right last:pr-5">{celula(a.evento, p, n[p])}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
      <ul className="md:hidden">
        {AVISOS_DA_TELA.map((a) => {
          const n = resumo.avisos.find((x) => x.evento === a.evento)!;
          return (
            <li key={a.evento} className="space-y-1 border-t border-line-200 px-4 py-3">
              <p className="text-15 font-semibold text-volt-950">{a.nome}</p>
              <p className={AJUDA}>{a.quando} Valor: {a.valor}.</p>
              <dl className="grid grid-cols-2 gap-3">
                {PLATAFORMAS.map((p) => (
                  <div key={p}>
                    <dt className="text-13 text-slate-600">{PLATAFORMA[p].nome}, 7 dias</dt>
                    <dd>{celula(a.evento, p, n[p])}</dd>
                  </div>
                ))}
              </dl>
            </li>
          );
        })}
      </ul>

      <div className="space-y-1 border-t border-line-200 px-4 py-3 text-13 text-slate-600 sm:px-5">
        <p>Venda que a Yampi já avisou para a Meta não sai de novo por aqui, para não contar em dobro.</p>
        {resumo.notaDaMeta !== null && (
          <p className="text-volt-950">Nota da Meta para o Lead do site: {resumo.notaDaMeta.toLocaleString("pt-BR")} de 10.</p>
        )}
        <p>Venda do WhatsApp não tem nota da Meta: aqui aparece só quantas foram aceitas.</p>
      </div>

      {resumo.naoForam.length > 0 && (
        <div className="space-y-2 border-t border-line-200 px-4 py-3 sm:px-5">
          <h3 className="text-15 font-semibold text-volt-950">Por que alguns não foram</h3>
          <ul className="space-y-2">
            {resumo.naoForam.map((x) => (
              <li key={`${x.plataforma} ${x.motivo} ${x.frase}`} className="text-13 text-volt-950 [overflow-wrap:anywhere]">
                <p className={x.erro ? "text-danger-700" : undefined}>
                  <strong>{x.quantas}</strong> · {PLATAFORMA[x.plataforma].nome}: {x.frase}
                </p>
                {x.fazer && <p className="text-slate-600">{x.fazer}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {resumo.ultimas.length > 0 && (
        <details className="border-t border-line-200 px-4 sm:px-5">
          <summary className="flex min-h-11 cursor-pointer items-center text-13 font-semibold text-volt-950">Os últimos {resumo.ultimas.length} avisos</summary>
          <ul className="pb-3">
            {resumo.ultimas.map((u, i) => (
              <li key={i} className="border-t border-line-200 py-2 text-13 text-volt-950 [overflow-wrap:anywhere]">
                <span className="font-data text-slate-600">{quandoFoi(u.quando)}</span> · {nomeDoEvento(u.evento)} · {PLATAFORMA[u.plataforma].nome} ·{" "}
                {valorDoAviso(u.valor)} · {u.frase}
              </li>
            ))}
          </ul>
        </details>
      )}

      {ajustes?.podeMudar && (
        <div className="space-y-2 border-t border-line-200 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap gap-2">
            {ajustes.conversoes ? (
              <>
                <button type="button" onClick={() => setEscolhendo(true)} className={BOTAO}>Mudar</button>
                <button type="button" onClick={desligar} className={BOTAO}>Desligar o envio</button>
              </>
            ) : (
              <button type="button" onClick={() => setEscolhendo(true)} className={PRINCIPAL}>Escolher para onde vai</button>
            )}
          </div>
          {ajustes.conversoes && <p className={AJUDA}>Antes de desligar a Jornada desta loja, desligue este envio e espere a fila esvaziar.</p>}
          <Aviso recado={recado} />
        </div>
      )}
      {escolhendo && ajustes && (
        <FolhaDoDestino
          gravado={ajustes.conversoes}
          aoFechar={() => setEscolhendo(false)}
          aoLigar={() => {
            setEscolhendo(false);
            setRecado({ erro: false, texto: "Envio ligado." });
            aoMudar();
          }}
        />
      )}
      {folhaDeConfirmacao}
    </section>
  );
}
