"use client";

import React, { type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { Folha } from "@/components/painel/folha";
import type { Aviso } from "@/lib/modelos/avisos";
import type { Falta } from "@/lib/modelos/publicar";
import type { Modelo } from "@/lib/modelos/tipos";

import { PRIMARIO, SECUNDARIO } from "./formulario";
import { MotivoDoModelo } from "./motivo-do-modelo";
import {
  avisoDoCadastro, gruposDasFaltas, instrucaoDaFalta, linhasDasVersoes, nomeDaFalta, ondeDaFalta, podePublicarDaFolha, temChaves, totalQueFalta,
  type LinhaDaVersao,
} from "./publicacao-regras";
import { ID_LISTA_DE_VERSOES, ID_PERGUNTA_DA_VERSAO, type Publicacao } from "./use-publicacao";

const ERRO = "text-13 font-medium text-danger-700";

type PropsDoItem = {
  item: Pick<Falta, "parte" | "campo" | "nome" | "frases">;
  nomeDaParte: (parte: string) => string;
  /** A página terminou de abrir: dá para ir até o campo. */
  pronto: boolean;
  aoIr: () => void;
  children: ReactNode;
};

/** Um campo numa lista da folha, com o caminho até ele. */
function ItemDoCampo({ item, nomeDaParte, pronto, aoIr, children }: PropsDoItem) {
  const onde = ondeDaFalta(item, nomeDaParte(item.parte));
  return (
    <li className="grid gap-2 rounded-lg border border-line-200 p-3">
      <p className="text-15 font-semibold text-volt-950">
        {nomeDaFalta(item)} <span className="font-normal text-slate-600">{onde}</span>
      </p>
      {children}
      <button
        type="button"
        className={`${SECUNDARIO} justify-self-start`}
        disabled={!pronto}
        aria-label={`Ir para ${nomeDaFalta(item)} ${onde}`}
        onClick={aoIr}
      >
        Ir para o campo
      </button>
    </li>
  );
}

/** A foto de exemplo numa linha só, que é o próprio botão até o campo. */
function LinhaDaFoto({ item, nomeDaParte, pronto, aoIr }: Omit<PropsDoItem, "children">) {
  const onde = ondeDaFalta(item, nomeDaParte(item.parte));
  return (
    <li>
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-2 px-3 py-1 text-left text-13 leading-tight hover:bg-canvas-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cobalt-500 disabled:opacity-50"
        disabled={!pronto}
        aria-label={`Ir para ${nomeDaFalta(item)} ${onde}`}
        onClick={aoIr}
      >
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span className="font-semibold text-volt-950">{nomeDaFalta(item)}</span> <span className="text-slate-600">{onde}</span>
        </span>
        <ChevronRight className="h-4 w-4 flex-none text-slate-600" aria-hidden="true" />
      </button>
    </li>
  );
}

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
  foraDoPlano?: boolean;
  podePedir?: boolean;
};

/** O que falta para publicar, com o total no alto e o caminho até cada campo. */
export function ListaDePendencias(p: PropsDasPendencias) {
  // O aviso das chaves vai uma vez só, embaixo da primeira frase que ainda tem uma.
  const comChaves = p.faltas.find((f) => !f.textoSimples && f.frases?.some(temChaves));
  const fraseComChaves = comChaves?.frases?.findIndex(temChaves);
  const item = (f: Falta) => (
    <ItemDoCampo key={f.campo} item={f} nomeDaParte={p.nomeDaParte} pronto={p.pronto} aoIr={() => p.aoIr(f)}>
      {f.confirmar ? (
        <>
          {f.confirmacao ? (
            // Texto inteiro: não se repete aqui, e "Ir para o campo" leva a ele.
            <p className="text-13 text-slate-600">Releia o texto antes de marcar.</p>
          ) : (
            <ul className="grid gap-1 text-15 text-volt-950">
              {(f.frases ?? []).map((frase, i) => (
                <li key={i} className="[overflow-wrap:anywhere]">
                  {`“${frase}”`}
                  {f === comChaves && i === fraseComChaves && (
                    <span className="block text-13 text-slate-600">O que está entre chaves a página preenche sozinha.</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {f.semDado && <p className="text-13 text-slate-600">{avisoDoCadastro(f.semDado)}</p>}
          <label className="flex min-h-11 items-center gap-3 text-15 text-volt-950">
            <input
              type="checkbox"
              className="h-5 w-5 flex-none accent-volt-950"
              checked={p.marcadas.has(f.confirmar)}
              disabled={!p.pronto}
              onChange={(e) => p.aoMarcar(f.confirmar!, e.target.checked)}
            />
            {f.confirmacao ?? "É verdade na minha loja"}
          </label>
        </>
      ) : (
        <p className="text-13 text-slate-600">{instrucaoDaFalta(f)}</p>
      )}
    </ItemDoCampo>
  );
  return (
    <div className="grid gap-5 pb-2">
      <div className="grid gap-1">
        <p role="status" className="text-15 font-bold text-volt-950">{totalQueFalta(p.faltas, p.marcadas)}</p>
        <p className="text-13 text-slate-600">Nada mudou no ar.</p>
      </div>
      {gruposDasFaltas(p.faltas).map((g) => (
        <section key={g.id} aria-labelledby={`modelo-faltas-${g.id}`} className="grid gap-3">
          <h3 id={`modelo-faltas-${g.id}`} className="text-15 font-semibold text-volt-950">
            {g.titulo} <span className="font-normal text-slate-600">({g.itens.length})</span>
          </h3>
          {g.id === "fotos" ? (
            <>
              <p className="text-13 text-slate-600">Troque a foto de exemplo por uma foto sua.</p>
              <ul className="grid divide-y divide-line-200 rounded-lg border border-line-200">
                {g.itens.map((f) => (
                  <LinhaDaFoto key={f.campo} item={f} nomeDaParte={p.nomeDaParte} pronto={p.pronto} aoIr={() => p.aoIr(f)} />
                ))}
              </ul>
            </>
          ) : (
            <ul className="grid gap-3">{g.itens.map(item)}</ul>
          )}
        </section>
      ))}
      {p.erro && <p role="alert" className={ERRO}>{p.erro}</p>}
      {p.foraDoPlano && <MotivoDoModelo podePedir={p.podePedir} />}
      <button
        type="button"
        className={PRIMARIO}
        disabled={p.foraDoPlano || !p.pronto || p.publicando || !podePublicarDaFolha(p.faltas, p.marcadas)}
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
  foraDoPlano?: boolean;
  podePedir?: boolean;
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
        {p.foraDoPlano && <MotivoDoModelo podePedir={p.podePedir} />}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={SECUNDARIO} disabled={p.ocupado} onClick={() => p.aoEscolher(null)}>Cancelar</button>
          <button type="button" className={PRIMARIO} disabled={p.ocupado || p.foraDoPlano} onClick={() => p.aoConfirmar(p.escolhida!)}>
            {p.ocupado ? "Voltando…" : "Voltar para esta"}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-2 pb-2">
      {p.erro && <p role="alert" className={ERRO}>{p.erro}</p>}
      {p.foraDoPlano && <MotivoDoModelo podePedir={p.podePedir} />}
      <ul id={ID_LISTA_DE_VERSOES} tabIndex={-1} className="grid divide-y divide-line-200">
        {p.linhas.map((l) => (
          <li key={l.versao} className="flex min-h-14 flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-15 text-volt-950">
              {l.rotulo}
              {l.atual && <span className="block text-13 font-semibold text-slate-600">Versão atual</span>}
            </span>
            {l.podeVoltar && (
              <button type="button" className={SECUNDARIO} disabled={p.ocupado || p.foraDoPlano} aria-label={`Voltar para a versão ${l.versao}`} onClick={() => p.aoEscolher(l.versao)}>
                Voltar para esta
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

type PropsDaPublicada = {
  url: string;
  /** A resposta do botão Copiar. */
  aviso: string;
  aoCopiar: () => void;
  avisos: readonly Aviso[];
  nomeDaParte: (parte: string) => string;
  aoIr: (aviso: Aviso) => void;
  pronto: boolean;
};

export function PaginaPublicada({ url, aviso, aoCopiar, avisos, nomeDaParte, aoIr, pronto }: PropsDaPublicada) {
  return (
    <div className="grid gap-4 pb-2">
      <p className="rounded-lg bg-canvas-100 p-3 text-15 text-volt-950 [overflow-wrap:anywhere]">{url}</p>
      <div className="flex flex-wrap gap-2">
        <a href={url} target="_blank" rel="noopener" className={PRIMARIO}>Abrir</a>
        <button type="button" className={SECUNDARIO} onClick={aoCopiar}>Copiar</button>
      </div>
      <p role="status" className="text-13 text-slate-600">{aviso}</p>
      {avisos.length > 0 && (
        <section aria-labelledby="modelo-avisos" className="grid gap-3 border-t border-line-200 pt-4">
          <h3 id="modelo-avisos" className="text-15 font-semibold text-volt-950">Confira antes de divulgar</h3>
          <ul className="grid gap-3">
            {avisos.map((a) => (
              a.link ? (
                <li key={a.campo} className="grid gap-2 rounded-lg border border-line-200 p-3">
                  <p className="text-15 font-semibold text-volt-950">{a.nome}</p>
                  <p className="text-13 text-slate-600 [overflow-wrap:anywhere]">{a.texto}</p>
                  <Link href={a.link.href} className={`${SECUNDARIO} justify-self-start`}>{a.link.rotulo}</Link>
                </li>
              ) : (
                <ItemDoCampo key={a.campo} item={a} nomeDaParte={nomeDaParte} pronto={pronto} aoIr={() => aoIr(a)}>
                  <p className="text-13 text-slate-600 [overflow-wrap:anywhere]">{a.texto}</p>
                </ItemDoCampo>
              )
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** As três folhas. Cada uma é uma `Folha` própria: trocar de uma para outra leva o foco junto. */
export function FolhasDePublicacao({ publicacao: p, modelo, mudou, pausada, pronto, ocupado, foraDoPlano, podePedir }: {
  publicacao: Publicacao;
  modelo: Modelo | null;
  /** Há mudança por publicar. */
  mudou: boolean;
  pausada: boolean;
  pronto: boolean;
  ocupado: boolean;
  foraDoPlano?: boolean;
  podePedir?: boolean;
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
            marcadas={p.marcadas}
            aoMarcar={p.marcar}
            aoIr={p.irPara}
            aoPublicar={() => void p.publicar([...p.marcadas])}
            publicando={p.publicando}
            pronto={pronto && !ocupado}
            erro={f.erro}
            foraDoPlano={foraDoPlano}
            podePedir={podePedir}
          />
        )}
      </Folha>
      <Folha aberta={f?.tipo === "publicada"} aoFechar={p.fechar} titulo="Sua página está no ar" testId="modelo-publicada" emQualquerLargura>
        {f?.tipo === "publicada" && (
          <PaginaPublicada
            url={f.url}
            aviso={f.aviso}
            aoCopiar={() => void p.copiar(f.url)}
            avisos={f.avisos}
            nomeDaParte={nomeDaParte}
            aoIr={p.irPara}
            pronto={pronto && !ocupado}
          />
        )}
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
            foraDoPlano={foraDoPlano}
            podePedir={podePedir}
          />
        )}
      </Folha>
    </>
  );
}
