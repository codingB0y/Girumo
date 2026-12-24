"use client";

import React from "react";

import { Folha } from "@/components/painel/folha";
import type { Falta } from "@/lib/modelos/publicar";
import type { Modelo } from "@/lib/modelos/tipos";

import { PRIMARIO, SECUNDARIO } from "./formulario";
import { instrucaoDaFalta, linhasDasVersoes, nomeDaFalta, podePublicarDaFolha, type LinhaDaVersao } from "./publicacao-regras";
import { ID_LISTA_DE_VERSOES, ID_PERGUNTA_DA_VERSAO, type Publicacao } from "./use-publicacao";

const ERRO = "text-13 font-medium text-danger-700";

type PropsDasPendencias = {
  faltas: readonly Falta[];
  nomeDaParte: (parte: string) => string;
  marcadas: ReadonlySet<string>;
  aoMarcar: (chave: string, sim: boolean) => void;
  aoIr: (falta: Falta) => void;
  aoPublicar: () => void;
  publicando: boolean;
  /** A página terminou de abrir: dá para ir até o campo e publicar. */
  pronto: boolean;
  erro: string | null;
};

/** O que falta para publicar, com o caminho até cada campo. */
export function ListaDePendencias(p: PropsDasPendencias) {
  return (
    <div className="grid gap-4 pb-2">
      <p className="text-15 text-volt-950">Nada mudou no ar. Resolva o que está abaixo para publicar.</p>
      <ul className="grid gap-3">
        {p.faltas.map((f) => (
          <li key={f.campo} className="grid gap-2 rounded-lg border border-line-200 p-3">
            <p className="text-15 font-semibold text-volt-950">
              {nomeDaFalta(f)} <span className="font-normal text-slate-600">{`em ${p.nomeDaParte(f.parte)}`}</span>
            </p>
            {f.confirmar ? (
              <>
                <ul className="grid gap-1 text-15 text-volt-950">
                  {(f.frases ?? []).map((frase, i) => (
                    <li key={i} className="[overflow-wrap:anywhere]">{`“${frase}”`}</li>
                  ))}
                </ul>
                <label className="flex min-h-11 items-center gap-3 text-15 text-volt-950">
                  <input
                    type="checkbox"
                    className="h-5 w-5 flex-none accent-volt-950"
                    checked={p.marcadas.has(f.confirmar)}
                    onChange={(e) => p.aoMarcar(f.confirmar!, e.target.checked)}
                  />
                  É verdade na minha loja
                </label>
              </>
            ) : (
              <p className="text-13 text-slate-600">{instrucaoDaFalta(f)}</p>
            )}
            <button
              type="button"
              className={`${SECUNDARIO} justify-self-start`}
              disabled={!p.pronto}
              aria-label={`Ir para ${nomeDaFalta(f)} em ${p.nomeDaParte(f.parte)}`}
              onClick={() => p.aoIr(f)}
            >
              Ir para o campo
            </button>
          </li>
        ))}
      </ul>
      {p.erro && <p role="alert" className={ERRO}>{p.erro}</p>}
      <button
        type="button"
        className={PRIMARIO}
        disabled={!p.pronto || p.publicando || !podePublicarDaFolha(p.faltas, p.marcadas)}
        onClick={p.aoPublicar}
      >
        {p.publicando ? "Publicando…" : "Publicar"}
      </button>
    </div>
  );
}

type PropsDasVersoes = {
  linhas: readonly LinhaDaVersao[];
  pausada: boolean;
  /** A versão que espera a confirmação. */
  escolhida: number | null;
  aoEscolher: (versao: number | null) => void;
  aoConfirmar: (versao: number) => void;
  ocupado: boolean;
  erro: string | null;
};

/** A confirmação fica dentro da própria folha: duas folhas abertas brigam pelo foco. */
export function ListaDeVersoes(p: PropsDasVersoes) {
  if (p.escolhida !== null) {
    return (
      <div className="grid gap-4 pb-2">
        <p id={ID_PERGUNTA_DA_VERSAO} tabIndex={-1} className="text-15 text-volt-950">
          {`Voltar para a versão ${p.escolhida}? As mudanças que não foram publicadas se perdem, e ela entra no ar como uma versão nova.`}
          {p.pausada && " A página está pausada e volta ao ar."}
        </p>
        {p.erro && <p role="alert" className={ERRO}>{p.erro}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={SECUNDARIO} disabled={p.ocupado} onClick={() => p.aoEscolher(null)}>Cancelar</button>
          <button type="button" className={PRIMARIO} disabled={p.ocupado} onClick={() => p.aoConfirmar(p.escolhida!)}>
            {p.ocupado ? "Voltando…" : "Voltar para esta"}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-2 pb-2">
      {p.erro && <p role="alert" className={ERRO}>{p.erro}</p>}
      <ul id={ID_LISTA_DE_VERSOES} tabIndex={-1} className="grid divide-y divide-line-200">
        {p.linhas.map((l) => (
          <li key={l.versao} className="flex min-h-14 flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-15 text-volt-950">
              {l.rotulo}
              {l.atual && <span className="block text-13 font-semibold text-slate-600">Versão atual</span>}
            </span>
            {l.podeVoltar && (
              <button type="button" className={SECUNDARIO} disabled={p.ocupado} aria-label={`Voltar para a versão ${l.versao}`} onClick={() => p.aoEscolher(l.versao)}>
                Voltar para esta
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PaginaPublicada({ url, aviso, aoCopiar }: { url: string; aviso: string; aoCopiar: () => void }) {
  return (
    <div className="grid gap-4 pb-2">
      <p className="rounded-lg bg-canvas-100 p-3 text-15 text-volt-950 [overflow-wrap:anywhere]">{url}</p>
      <div className="flex flex-wrap gap-2">
        <a href={url} target="_blank" rel="noopener" className={PRIMARIO}>Abrir</a>
        <button type="button" className={SECUNDARIO} onClick={aoCopiar}>Copiar</button>
      </div>
      <p role="status" className="text-13 text-slate-600">{aviso}</p>
    </div>
  );
}

/** As três folhas. Cada uma é uma `Folha` própria: trocar de uma para outra leva o foco junto. */
export function FolhasDePublicacao({ publicacao: p, modelo, mudou, pausada, pronto, ocupado }: {
  publicacao: Publicacao;
  modelo: Modelo | null;
  /** Há mudança por publicar. */
  mudou: boolean;
  pausada: boolean;
  pronto: boolean;
  ocupado: boolean;
}) {
  const f = p.folha;
  const nomeDaParte = (id: string) => modelo?.partes.find((x) => x.id === id)?.nome ?? id;
  return (
    <>
      <Folha aberta={f?.tipo === "pendencias"} aoFechar={p.fechar} titulo="Falta para publicar" testId="modelo-pendencias" emQualquerLargura>
        {f?.tipo === "pendencias" && (
          <ListaDePendencias
            faltas={f.faltas}
            nomeDaParte={nomeDaParte}
            marcadas={f.marcadas}
            aoMarcar={p.marcar}
            aoIr={p.irPara}
            aoPublicar={() => void p.publicar([...f.marcadas])}
            publicando={p.publicando}
            pronto={pronto && !ocupado}
            erro={f.erro}
          />
        )}
      </Folha>
      <Folha aberta={f?.tipo === "publicada"} aoFechar={p.fechar} titulo="Sua página está no ar" testId="modelo-publicada" emQualquerLargura>
        {f?.tipo === "publicada" && <PaginaPublicada url={f.url} aviso={f.aviso} aoCopiar={() => void p.copiar(f.url)} />}
      </Folha>
      <Folha aberta={f?.tipo === "versoes"} aoFechar={p.fechar} titulo="Versões publicadas" testId="modelo-versoes" emQualquerLargura>
        {f?.tipo === "versoes" && !f.dados && !f.erro && <p role="status" className="pb-4 text-15 text-slate-600">Carregando as versões…</p>}
        {f?.tipo === "versoes" && !f.dados && f.erro && (
          <div className="grid justify-items-start gap-3 pb-4">
            <p role="alert" className={ERRO}>{f.erro}</p>
            <button type="button" className={SECUNDARIO} onClick={() => void p.abrirVersoes()}>Tentar de novo</button>
          </div>
        )}
        {f?.tipo === "versoes" && f.dados && (
          <ListaDeVersoes
            linhas={linhasDasVersoes(f.dados.versoes, f.dados.atual, mudou)}
            pausada={pausada}
            escolhida={f.escolhida}
            aoEscolher={p.escolher}
            aoConfirmar={(v) => void p.voltarVersao(v)}
            ocupado={ocupado}
            erro={f.erro}
          />
        )}
      </Folha>
    </>
  );
}
