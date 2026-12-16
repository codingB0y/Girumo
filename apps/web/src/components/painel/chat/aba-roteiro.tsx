"use client";

import React, { useState } from "react";

import { NOME_MAX } from "@/lib/chat/painel";
import { paraLista, tirarRegra } from "@/lib/chat/lista";
import { pendenciasParaPublicar } from "@/lib/chat/publicar";
import type { ChatFlow } from "@/lib/chat/tipos";
import { cn } from "@/lib/utils";

import type { PropsDaAba } from "./abas";
import { ESTILO, ListaDeBlocos, type MudarRoteiro } from "./roteiro-blocos";
import { FinaisDoRoteiro } from "./roteiro-finais";
import { PendenciasDoRoteiro, PreviaDoBloco, ResumoDoRoteiro } from "./roteiro-lateral";
import type { EditorDoChat } from "./use-editor-do-chat";

/** O bloco do erro de campo do `PATCH` (`rascunho.nodes.{i}.…`), ou `null`. */
export function noDoErro(rascunho: ChatFlow, campo: string | null): string | null {
  if (!campo) return null;
  const [raiz, nodes, indice] = campo.split(".");
  if (raiz !== "rascunho" || nodes !== "nodes" || !/^\d+$/.test(indice ?? "")) return null;
  return rascunho.nodes[Number(indice)]?.id ?? null;
}

/** Roteiro (PR 8): o editor em lista. Guarda só qual bloco está aberto; o resto é o `EditorDoChat` do PR 7. */
export function AbaRoteiro({ editor }: PropsDaAba) {
  const [aberto, setAberto] = useState<string | null>(null);
  const comErro = editor.edicao ? noDoErro(editor.edicao.rascunho, editor.erro?.campo ?? null) : null;
  return <TelaDoRoteiro editor={editor} aberto={aberto ?? comErro} aoAbrir={setAberto} />;
}

/** A aba sem estado próprio: o teste monta com um `EditorDoChat` de mentira e o bloco aberto. */
export function TelaDoRoteiro({ editor, aberto, aoAbrir }: { editor: EditorDoChat; aberto: string | null; aoAbrir: (id: string | null) => void }) {
  const { edicao, salvo } = editor;
  if (!edicao || !salvo) return null;
  const roteiro = edicao.rascunho;
  const lista = paraLista(roteiro);
  const pendencias = pendenciasParaPublicar(edicao);
  const comErro = noDoErro(roteiro, editor.erro?.campo ?? null);

  const limparErroDoRoteiro = () => {
    const campo = editor.erro?.campo;
    if (campo && (campo.startsWith("rascunho") || campo === "nome")) editor.limparErro();
  };
  const mudarRoteiro: MudarRoteiro = (f) => {
    limparErroDoRoteiro();
    editor.mudar((e) => ({ ...e, rascunho: f(e.rascunho) }));
  };

  return (
    <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <div className="grid min-w-0 gap-4">
        <label className="grid gap-1.5">
          <span className={ESTILO.rotulo}>Nome do chat</span>
          <input
            value={edicao.nome}
            maxLength={NOME_MAX}
            aria-invalid={editor.erro?.campo === "nome" || undefined}
            onChange={(e) => {
              const nome = e.target.value;
              limparErroDoRoteiro();
              editor.mudar((x) => ({ ...x, nome }));
            }}
            className={ESTILO.campo}
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Modo do editor" className="inline-flex rounded-lg border border-line-200 bg-paper-0 p-1">
            <button type="button" aria-pressed="true" className={cn("min-h-9 rounded-md bg-volt-950 px-3 text-13 font-semibold text-paper-0", ESTILO.foco)}>
              Lista
            </button>
            <button type="button" disabled aria-pressed="false" className="min-h-9 cursor-not-allowed rounded-md px-3 text-13 font-semibold text-slate-600">
              {"Árvore "}
              <span className="pn-chip ml-1">fase 2</span>
            </button>
          </div>
          {salvo.versaoPublicada !== null && (
            <p className={ESTILO.ajuda}>
              {`No ar: versão ${salvo.versaoPublicada}. O que você mudar aqui só vale para quem abrir o chat depois de Publicar alterações.`}
            </p>
          )}
        </div>

        {lista ? (
          <>
            <p className="text-15 text-slate-600">As perguntas saem na ordem. Em cada opção você escolhe: segue, ou para aqui num final.</p>
            <ListaDeBlocos
              lista={lista}
              roteiro={roteiro}
              aberto={aberto}
              aoAbrir={aoAbrir}
              mudarRoteiro={mudarRoteiro}
              comErro={comErro}
              textoDoErro={comErro ? (editor.erro?.mensagem ?? null) : null}
            />
            <FinaisDoRoteiro lista={lista} roteiro={roteiro} destino={edicao.ajustes.destino.tipo} mudarRoteiro={mudarRoteiro} />
          </>
        ) : (
          <div className={cn(ESTILO.cartao, "p-5")}>
            <p className="text-15 text-volt-950">
              Este roteiro tem caminhos que se separam e voltam a se juntar. Ele só abre no editor em árvore, que chega na fase 2.
            </p>
          </div>
        )}
      </div>

      <aside className="grid gap-4 lg:sticky lg:top-4">
        {lista && <PreviaDoBloco lista={lista} id={aberto} aparencia={edicao.aparencia} nomeDoChat={edicao.nome} />}
        {lista && <ResumoDoRoteiro lista={lista} pendencias={pendencias} />}
        <PendenciasDoRoteiro pendencias={pendencias} lista={lista} aoAbrir={aoAbrir} aoTirarRegra={() => mudarRoteiro(tirarRegra)} />
      </aside>
    </div>
  );
}
