// apps/web/src/components/painel/chat/roteiro-blocos.tsx
"use client";

import React, { useState } from "react";

import {
  adicionarOpcao,
  destinoDaOpcao,
  editarBloco,
  editarOpcao,
  inserirBloco,
  moverBloco,
  mudarDestino,
  podeRemoverOpcao,
  quantasSeguem,
  removerBloco,
  removerOpcao,
  resumoDoBloco,
  ROTULO_DO_CAMPO,
  rotuloDoBloco,
  type BlocoDaLista,
  type ListaDoRoteiro,
  type TipoDeBloco,
} from "@/lib/chat/lista";
import { LIMITES } from "@/lib/chat/schema";
import type { ChatFlow, TipoDeCampo } from "@/lib/chat/tipos";
import { cn } from "@/lib/utils";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

/** As classes da aba Roteiro (as mesmas da casca do PR 7 e das abas do Link da bio). */
export const ESTILO = {
  foco: FOCO,
  campo:
    "min-h-11 w-full rounded-lg border border-line-200 bg-paper-0 px-3 py-2.5 text-[16px] leading-snug text-volt-950 aria-invalid:border-danger-700 focus-visible:outline-2 focus-visible:outline-cobalt-500",
  rotulo: "text-15 font-semibold text-volt-950",
  ajuda: "text-13 text-slate-600",
  cartao: "pn-card rounded-xl",
  titulo: "font-brand text-15 font-bold text-volt-950",
  secundario: `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`,
  fantasma: `inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg px-3 text-15 font-semibold text-slate-600 transition-colors hover:text-volt-950 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`,
} as const;

/** Muda o roteiro da edição. Recebe a edição de agora e devolve a nova (as funções de `lista.ts`). */
export type MudarRoteiro = (f: (r: ChatFlow) => ChatFlow) => void;

const TIPOS_DE_CAMPO: TipoDeCampo[] = ["nome", "whatsapp", "email", "texto"];
const ROTULO_DO_TIPO_NOVO: Record<TipoDeBloco, string> = { mensagem: "Mensagem", pergunta: "Pergunta", campo: "Campo" };

/** "Adicionar bloco": abre as três escolhas e insere depois de `depoisDe` (`null` = no começo). */
export function AdicionarBloco({
  rotulo,
  depoisDe,
  mudarRoteiro,
  aoAbrir,
  roteiro,
}: {
  rotulo: string;
  depoisDe: string | null;
  mudarRoteiro: MudarRoteiro;
  aoAbrir: (id: string) => void;
  roteiro: ChatFlow;
}) {
  const [escolhendo, setEscolhendo] = useState(false);
  const podeInserir = roteiro.nodes.length < LIMITES.nos;
  function inserir(tipo: TipoDeBloco) {
    // O id é determinístico: o mesmo cálculo aqui e dentro de `mudar` dá o mesmo bloco.
    const novo = inserirBloco(roteiro, depoisDe, tipo);
    if (!novo) return;
    mudarRoteiro((r) => inserirBloco(r, depoisDe, tipo)?.roteiro ?? r);
    setEscolhendo(false);
    aoAbrir(novo.id);
  }
  if (!escolhendo) {
    return (
      <button type="button" onClick={() => setEscolhendo(true)} disabled={!podeInserir} className={ESTILO.secundario}>
        {rotulo}
      </button>
    );
  }
  return (
    <div role="group" aria-label="Tipo do bloco novo" className="flex flex-wrap items-center gap-2">
      {(["mensagem", "pergunta", "campo"] as const).map((tipo) => (
        <button key={tipo} type="button" onClick={() => inserir(tipo)} className={ESTILO.secundario}>
          {ROTULO_DO_TIPO_NOVO[tipo]}
        </button>
      ))}
      <button type="button" onClick={() => setEscolhendo(false)} className={ESTILO.fantasma}>
        Cancelar
      </button>
    </div>
  );
}

function OpcoesDaPergunta({ bloco, lista, mudarRoteiro }: { bloco: BlocoDaLista; lista: ListaDoRoteiro; mudarRoteiro: MudarRoteiro }) {
  const no = bloco.no;
  if (no.type !== "pergunta") return null;
  const paradas = lista.finais.filter((f) => f.result === "desqualificado");
  const seguem = quantasSeguem(bloco);
  return (
    <fieldset className="grid gap-2.5">
      <legend className={ESTILO.rotulo}>Opções e para onde cada uma leva</legend>
      <ol className="grid gap-2">
        {no.options.map((o, i) => {
          const destino = destinoDaOpcao(bloco, o.id);
          const k = i + 1;
          return (
            <li key={o.id} className="grid gap-2 rounded-lg border border-line-200 p-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
              <input
                aria-label={`Texto da opção ${k}`}
                value={o.text}
                maxLength={LIMITES.textoDaOpcao}
                onChange={(e) => {
                  const texto = e.target.value;
                  mudarRoteiro((r) => editarOpcao(r, no.id, o.id, texto));
                }}
                className={ESTILO.campo}
              />
              <div className="flex items-center gap-2">
                <select
                  aria-label={`Para onde vai a opção ${k}`}
                  value={destino ?? ""}
                  onChange={(e) => {
                    const fim = e.target.value || null;
                    mudarRoteiro((r) => mudarDestino(r, no.id, o.id, fim));
                  }}
                  className={ESTILO.campo}
                >
                  <option value="">Segue para a próxima</option>
                  {paradas.map((f) => (
                    <option key={f.id} value={f.id} disabled={destino === null && seguem <= 1}>
                      {`Para aqui → ${f.name}`}
                    </option>
                  ))}
                </select>
                {destino !== null && <span className="pn-chip flex-none bg-danger-700/10 text-danger-700">Desqualifica</span>}
              </div>
              <button
                type="button"
                aria-label={`Remover opção ${k}`}
                disabled={!podeRemoverOpcao(bloco, o.id)}
                onClick={() => mudarRoteiro((r) => removerOpcao(r, no.id, o.id))}
                className={ESTILO.fantasma}
              >
                <span aria-hidden="true">✕</span>
              </button>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        onClick={() => mudarRoteiro((r) => adicionarOpcao(r, no.id))}
        disabled={no.options.length >= LIMITES.opcoes}
        className={cn(ESTILO.secundario, "justify-self-start")}
      >
        Adicionar opção
      </button>
    </fieldset>
  );
}

/** O formulário do bloco aberto: muda pelo `mudarRoteiro`, nunca na edição direto. */
export function FormularioDoBloco({ bloco, lista, mudarRoteiro }: { bloco: BlocoDaLista; lista: ListaDoRoteiro; mudarRoteiro: MudarRoteiro }) {
  const no = bloco.no;
  const id = no.id;
  const rotuloDoTexto = no.type === "mensagem" ? "Texto da mensagem" : no.type === "pergunta" ? "O que o chat pergunta" : "O que o chat pede";
  return (
    <div className="grid gap-4">
      {no.type === "campo" && (
        <label className="grid gap-1.5">
          <span className={ESTILO.rotulo}>Tipo do campo</span>
          <select
            value={no.field}
            onChange={(e) => {
              const field = e.target.value as TipoDeCampo;
              mudarRoteiro((r) => editarBloco(r, id, { field }));
            }}
            className={ESTILO.campo}
          >
            {TIPOS_DE_CAMPO.map((t) => (
              <option key={t} value={t}>
                {ROTULO_DO_CAMPO[t]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="grid gap-1.5">
        <span className={ESTILO.rotulo}>{rotuloDoTexto}</span>
        {no.type === "pergunta" ? (
          <input
            value={no.text}
            maxLength={LIMITES.textoDoNo}
            onChange={(e) => {
              const text = e.target.value;
              mudarRoteiro((r) => editarBloco(r, id, { text }));
            }}
            className={ESTILO.campo}
          />
        ) : (
          <textarea
            value={no.text}
            rows={3}
            maxLength={LIMITES.textoDoNo}
            onChange={(e) => {
              const text = e.target.value;
              mudarRoteiro((r) => editarBloco(r, id, { text }));
            }}
            className={ESTILO.campo}
          />
        )}
      </label>
      {no.type === "pergunta" && <OpcoesDaPergunta bloco={bloco} lista={lista} mudarRoteiro={mudarRoteiro} />}
      {no.type !== "mensagem" && (
        <label className="grid gap-1.5">
          <span className={ESTILO.rotulo}>Nome no resumo da vendedora</span>
          <input
            value={no.label}
            maxLength={LIMITES.label}
            onChange={(e) => {
              const label = e.target.value;
              mudarRoteiro((r) => editarBloco(r, id, { label }));
            }}
            className={ESTILO.campo}
          />
        </label>
      )}
      {no.type === "campo" &&
        (no.field === "whatsapp" ? (
          <p className={ESTILO.ajuda}>O WhatsApp não dá para pular: sem ele não existe lead.</p>
        ) : (
          <label className="flex items-start gap-2.5">
            <input
              type="checkbox"
              checked={no.opcional === true}
              onChange={(e) => {
                const opcional = e.target.checked;
                mudarRoteiro((r) => editarBloco(r, id, { opcional }));
              }}
              className="mt-1 h-5 w-5 flex-none accent-cobalt-500"
            />
            <span className="grid gap-0.5">
              <span className={ESTILO.rotulo}>Pode pular</span>
              <span className={ESTILO.ajuda}>A pessoa pode tocar em Pular e seguir sem responder.</span>
            </span>
          </label>
        ))}
    </div>
  );
}

/** A fila de blocos: cartões numerados, um aberto por vez, e "Adicionar bloco" no fim. */
export function ListaDeBlocos({
  lista,
  roteiro,
  aberto,
  aoAbrir,
  mudarRoteiro,
  comErro,
  textoDoErro,
}: {
  lista: ListaDoRoteiro;
  roteiro: ChatFlow;
  aberto: string | null;
  aoAbrir: (id: string | null) => void;
  mudarRoteiro: MudarRoteiro;
  /** Bloco que o último salvar recusou (`rascunho.nodes.{i}`). */
  comErro: string | null;
  textoDoErro: string | null;
}) {
  const ultimo = lista.blocos.length > 0 ? lista.blocos[lista.blocos.length - 1].no.id : null;
  return (
    <div className="grid gap-3">
      <ol className="grid gap-2.5">
        {lista.blocos.map((b, i) => {
          const id = b.no.id;
          const estaAberto = aberto === id;
          return (
            <li key={id} className={cn(ESTILO.cartao, "overflow-hidden", comErro === id && "ring-2 ring-danger-700")}>
              <button
                type="button"
                aria-expanded={estaAberto}
                aria-controls={`bloco-${id}`}
                onClick={() => aoAbrir(estaAberto ? null : id)}
                className={cn("flex w-full items-start gap-3 p-3.5 text-left lg:p-4", FOCO)}
              >
                <span aria-hidden="true" className="grid h-7 w-7 flex-none place-items-center rounded-full bg-canvas-100 text-13 font-bold text-volt-950">
                  {i + 1}
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-13 font-semibold uppercase tracking-wide text-slate-600">{rotuloDoBloco(b.no)}</span>
                  <span className="truncate text-15 text-volt-950">{b.no.text}</span>
                </span>
                <span className="flex-none text-13 text-slate-600">{resumoDoBloco(lista, id)}</span>
              </button>
              {estaAberto && (
                <div id={`bloco-${id}`} className="grid gap-4 border-t border-line-200 p-3.5 lg:p-4">
                  {comErro === id && textoDoErro && (
                    <p role="alert" className="text-13 font-medium text-danger-700">
                      {textoDoErro}
                    </p>
                  )}
                  <FormularioDoBloco bloco={b} lista={lista} mudarRoteiro={mudarRoteiro} />
                  <div className="flex flex-wrap items-center gap-2 border-t border-line-200 pt-3">
                    <button type="button" disabled={i === 0} onClick={() => mudarRoteiro((r) => moverBloco(r, id, -1))} className={ESTILO.fantasma}>
                      Subir
                    </button>
                    <button
                      type="button"
                      disabled={i === lista.blocos.length - 1}
                      onClick={() => mudarRoteiro((r) => moverBloco(r, id, 1))}
                      className={ESTILO.fantasma}
                    >
                      Descer
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        mudarRoteiro((r) => removerBloco(r, id));
                        aoAbrir(null);
                      }}
                      className={cn(ESTILO.fantasma, "text-danger-700 hover:text-danger-700")}
                    >
                      Apagar bloco
                    </button>
                    <span className="flex-1" />
                    <AdicionarBloco rotulo="Adicionar bloco depois deste" depoisDe={id} roteiro={roteiro} mudarRoteiro={mudarRoteiro} aoAbrir={aoAbrir} />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div>
        <AdicionarBloco rotulo="Adicionar bloco" depoisDe={ultimo} roteiro={roteiro} mudarRoteiro={mudarRoteiro} aoAbrir={aoAbrir} />
      </div>
    </div>
  );
}
