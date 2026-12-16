"use client";

import React from "react";
import { resumoDaLista, ROTULO_DO_CAMPO, type ListaDoRoteiro } from "@/lib/chat/lista";
import type { Aparencia, Pendencia, TipoDeCampo } from "@/lib/chat/tipos";
import { cn } from "@/lib/utils";

import { ESTILO } from "./roteiro-blocos";

/** Os avisos da conversa antes do número e do e-mail (Global Constraints do índice). */
const AVISO_DO_CAMPO: Partial<Record<TipoDeCampo, string>> = {
  whatsapp: "Seu número vai só pra vendedora te chamar.",
  email: "Seu e-mail é só pra achar o seu cadastro na hora do pedido.",
};

const EXEMPLO_DO_CAMPO: Record<TipoDeCampo, string> = {
  nome: "Seu nome",
  whatsapp: "(11) 90000-0000",
  email: "voce@exemplo.com.br",
  texto: "Escreva aqui",
};

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase() || "?";
}

/**
 * Desenho simples do bloco aberto, com cara da conversa. Não é o iframe (a prévia de verdade é do PR 9 e o
 * simulador, do PR 15): não usa as cores da aparência, só o nome e a linha do topo.
 */
export function PreviaDoBloco({ lista, id, aparencia, nomeDoChat }: { lista: ListaDoRoteiro; id: string | null; aparencia: Aparencia; nomeDoChat: string }) {
  const i = id === null ? -1 : lista.blocos.findIndex((b) => b.no.id === id);
  const bloco = i >= 0 ? lista.blocos[i] : null;
  const nome = aparencia.nome || nomeDoChat;
  const perguntas = lista.blocos.filter((b) => b.no.type === "pergunta");
  const posicao = bloco ? perguntas.findIndex((b) => b.no.id === bloco.no.id) : -1;
  const linha = posicao >= 0 ? `${aparencia.linha} · pergunta ${posicao + 1} de ${perguntas.length}` : aparencia.linha;
  return (
    <section aria-labelledby="titulo-previa" className={cn(ESTILO.cartao, "grid gap-3 p-4")}>
      <h2 id="titulo-previa" className={ESTILO.titulo}>
        {bloco ? `Prévia do bloco ${i + 1}` : "Prévia do bloco"}
      </h2>
      {!bloco ? (
        <p className={ESTILO.ajuda}>Abra um bloco para ver como ele aparece.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line-200 bg-canvas-100">
          <div className="flex items-center gap-2.5 bg-volt-950 px-3 py-2.5 text-paper-0">
            <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-full bg-paper-0/20 text-13 font-bold">
              {iniciais(nome)}
            </span>
            <span className="grid min-w-0">
              <span className="truncate text-15 font-semibold">{nome}</span>
              <span className="truncate text-13 opacity-80">{linha}</span>
            </span>
          </div>
          <div className="grid gap-2 p-3">
            <p className="max-w-[85%] justify-self-start rounded-xl rounded-tl-sm bg-paper-0 px-3 py-2 text-15 text-volt-950 shadow-sm">{bloco.no.text}</p>
            {bloco.no.type === "pergunta" &&
              bloco.no.options.map((o) => (
                <span key={o.id} className="justify-self-end rounded-full border border-cobalt-500 bg-paper-0 px-3 py-1.5 text-13 font-semibold text-cobalt-700">
                  {o.text}
                </span>
              ))}
            {bloco.no.type === "campo" && (
              <>
                {AVISO_DO_CAMPO[bloco.no.field] && <p className="text-13 text-slate-600">{AVISO_DO_CAMPO[bloco.no.field]}</p>}
                <div className="flex items-center gap-2">
                  <span className="min-h-10 flex-1 rounded-full border border-line-200 bg-paper-0 px-3 py-2 text-13 text-slate-600">
                    {EXEMPLO_DO_CAMPO[bloco.no.field]}
                  </span>
                  {bloco.no.opcional && <span className="text-13 font-semibold text-cobalt-700">Pular</span>}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/** "Resumo do roteiro": perguntas, campos, respostas que param e finais. */
export function ResumoDoRoteiro({ lista, pendencias }: { lista: ListaDoRoteiro; pendencias: Pendencia[] }) {
  const r = resumoDaLista(lista);
  const zapDepois =
    r.campos.includes("whatsapp") &&
    r.param > 0 &&
    !pendencias.some((p) => p.codigo === "contato-antes-de-parar" && lista.blocos.some((b) => b.no.id === p.no && b.no.type === "campo" && b.no.field === "whatsapp"));
  const linhas: [string, string][] = [
    ["Perguntas", String(r.perguntas)],
    [r.campos.length > 0 ? `Campos (${r.campos.map((c) => ROTULO_DO_CAMPO[c]).join(", ")})` : "Campos", String(r.campos.length)],
    ["Respostas que param a conversa", String(r.param)],
    ["Finais", `${r.qualificados} + ${r.desqualificados}`],
  ];
  return (
    <section aria-labelledby="titulo-resumo" className={cn(ESTILO.cartao, "grid gap-3 p-4")}>
      <h2 id="titulo-resumo" className={ESTILO.titulo}>
        Resumo do roteiro
      </h2>
      <dl className="grid gap-2">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex items-baseline justify-between gap-3">
            <dt className="text-13 text-slate-600">{rotulo}</dt>
            <dd className="text-15 font-semibold tabular-nums text-volt-950">{valor}</dd>
          </div>
        ))}
      </dl>
      {zapDepois && <p className={ESTILO.ajuda}>O WhatsApp é pedido só depois da última pergunta. Quem para antes não deixa contato e não conta como lead.</p>}
    </section>
  );
}

/** As pendências do que está sendo editado: erro barra o Publicar, aviso não. */
export function PendenciasDoRoteiro({
  pendencias,
  lista,
  aoAbrir,
  aoTirarRegra,
}: {
  pendencias: Pendencia[];
  lista: ListaDoRoteiro | null;
  aoAbrir: (id: string) => void;
  aoTirarRegra: () => void;
}) {
  return (
    <section aria-labelledby="titulo-pendencias" className={cn(ESTILO.cartao, "grid gap-3 p-4")}>
      <h2 id="titulo-pendencias" className={ESTILO.titulo}>
        Pendências
      </h2>
      {pendencias.length === 0 ? (
        <p className={ESTILO.ajuda}>Nada pendente. Dá para publicar.</p>
      ) : (
        <ul className="grid gap-2.5">
          {pendencias.map((p, i) => {
            const ehBloco = p.no !== null && lista !== null && lista.blocos.some((b) => b.no.id === p.no);
            return (
              <li key={`${p.codigo}-${p.no ?? ""}-${i}`} className="grid gap-1.5">
                <div className="flex items-start gap-2">
                  <span className={cn("pn-chip flex-none", p.nivel === "erro" ? "bg-danger-700/10 text-danger-700" : "bg-quase/15 text-volt-950")}>
                    {p.nivel === "erro" ? "Falta" : "Atenção"}
                  </span>
                  <span className="text-13 text-volt-950">{p.texto}</span>
                </div>
                {(ehBloco || p.codigo === "se-orfao") && (
                  <div className="flex flex-wrap gap-2">
                    {ehBloco && p.no !== null && (
                      <button type="button" onClick={() => aoAbrir(p.no as string)} className={ESTILO.fantasma}>
                        Ver bloco
                      </button>
                    )}
                    {p.codigo === "se-orfao" && (
                      <button type="button" onClick={aoTirarRegra} className={ESTILO.fantasma}>
                        Tirar a regra
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
