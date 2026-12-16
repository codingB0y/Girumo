"use client";

import React, { useId, useRef, useState } from "react";
import { CircleHelp, Clapperboard, GitBranch, Globe, Link2, MessageSquare, Phone, Plus, Rows2, Store, Tag, type LucideIcon } from "lucide-react";
import { antesDoPrimeiroDirect, BLOCOS_COM_BOTAO, insertAt, linkOut, type NovoBloco } from "@/lib/ig/flow/blocks-edit";
import { nodeById, targetOf } from "@/lib/ig/flow/graph";
import { nomeDoBloco, rotuloDaSaida, tituloDoBloco } from "@/lib/ig/flow/labels";
import { MAX_NODES, type FlowDef, type FlowOut } from "@/lib/ig/flow/types";
import { campo } from "./bloco-comum";

type Opcao = { tipo: NovoBloco; titulo: string; texto: string; Icone: LucideIcon };

const GRUPOS: { titulo: string; opcoes: Opcao[] }[] = [
  {
    titulo: "Mandar mensagem",
    opcoes: [
      { tipo: "mensagem", titulo: "Mensagem", texto: "Só texto. O fluxo segue direto pro próximo bloco.", Icone: MessageSquare },
      { tipo: "botoes", titulo: "Mensagem com botões", texto: "Até 3 botões. Cada um leva a um bloco ou abre um link.", Icone: Rows2 },
      { tipo: "midia", titulo: "Foto ou vídeo", texto: "Mostra a loja, a peça ou o kit. O fluxo segue direto pro próximo bloco.", Icone: Clapperboard },
      { tipo: "pergunta", titulo: "Pergunta com escolhas", texto: "Respostas rápidas ou texto livre. Guarda a resposta na ficha.", Icone: CircleHelp },
      { tipo: "grupo", titulo: "Link do grupo", texto: "Botão com o link da campanha. Conta o clique.", Icone: Link2 },
      { tipo: "whatsapp", titulo: "Link de WhatsApp", texto: "Abre a conversa com a vendedora, com mensagem pronta.", Icone: Phone },
      { tipo: "site", titulo: "Link de site", texto: "Catálogo, loja virtual ou qualquer endereço.", Icone: Globe },
    ],
  },
  {
    titulo: "Organizar sem mandar nada",
    opcoes: [
      { tipo: "etiqueta", titulo: "Etiqueta", texto: "Põe ou tira etiquetas da pessoa.", Icone: Tag },
      { tipo: "se", titulo: "Se…", texto: "Desvia pelo campo ou pela etiqueta da ficha.", Icone: GitBranch },
    ],
  },
  {
    titulo: "Encerrar",
    opcoes: [{ tipo: "loja", titulo: "Passar pra loja", texto: "A conversa vai pra Aguardando você e o robô pausa 24 h com a pessoa.", Icone: Store }],
  },
];

const foco = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

/**
 * "+ Novo bloco aqui" numa saída do bloco `de`: escolhe o tipo e o bloco entra já ligado ali. Numa saída
 * ocupada ele entra no meio; numa saída solta dá também pra ligar a um bloco que já existe.
 */
export function NovoBlocoAqui({ def, de, saida, editar }: { def: FlowDef; de: string; saida: FlowOut; editar: (fn: (d: FlowDef) => FlowDef) => void }) {
  const [aberto, setAberto] = useState(false);
  const painelId = useId();
  const gatilho = useRef<HTMLButtonElement>(null);
  const origem = nodeById(def, de);
  if (!origem) return null;
  const ocupada = targetOf(def, de, saida) !== null;
  const semBotao = antesDoPrimeiroDirect(def, de);
  const onde = ocupada ? `depois do passo ${tituloDoBloco(origem)} (${de})` : `em “${rotuloDaSaida(saida, origem)}” de ${tituloDoBloco(origem)} (${de})`;
  const destinos = def.nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.type !== "trigger" && n.id !== de);
  const fechar = () => {
    setAberto(false);
    gatilho.current?.focus();
  };
  const aplicar = (fn: (d: FlowDef) => FlowDef) => {
    editar(fn);
    setAberto(false);
    // Numa saída solta este botão some (a saída passa a mostrar o bloco novo): o foco vai para o título do roteiro.
    requestAnimationFrame(() => (gatilho.current?.isConnected ? gatilho.current.focus() : document.getElementById("roteiro")?.focus()));
  };
  const motivo = (tipo: NovoBloco): string | null => {
    if (def.nodes.length >= MAX_NODES) return `O fluxo já tem o máximo de ${MAX_NODES} blocos.`;
    if (semBotao && BLOCOS_COM_BOTAO.includes(tipo)) return "O 1º direct depois de um comentário não leva botão.";
    if (semBotao && tipo === "midia") return "O 1º direct depois de um comentário só leva texto.";
    if (tipo === "loja" && ocupada) return "Só no fim de um caminho: aqui ainda vem algo depois.";
    return null;
  };

  return (
    <div className="mt-2">
      <button
        ref={gatilho}
        type="button"
        aria-expanded={aberto}
        aria-controls={painelId}
        aria-label={`Novo bloco ${onde}`}
        onClick={() => setAberto((a) => !a)}
        className={`inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] border border-dashed border-line-200 px-2.5 text-13 text-volt-950 hover:bg-hover-ficha ${foco}`}
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        {ocupada ? "Novo bloco depois deste" : "Novo bloco aqui"}
      </button>
      {aberto && (
        <div
          id={painelId}
          role="group"
          aria-label={`Escolher o bloco novo ${onde}`}
          onKeyDown={(e) => e.key === "Escape" && fechar()}
          className="mt-2 grid gap-4 rounded-[10px] border border-line-200 bg-paper-0 p-4"
        >
          <p className="text-12 text-slate-600">{ocupada ? "O que vinha depois passa a vir depois do bloco novo." : "O bloco novo já entra ligado aqui."}</p>
          {GRUPOS.map((g) => (
            <div key={g.titulo}>
              <h4 className="text-12 font-semibold uppercase tracking-wide text-slate-600">{g.titulo}</h4>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {g.opcoes.map(({ tipo, titulo, texto, Icone }) => {
                  const porque = motivo(tipo);
                  return (
                    // aria-disabled em vez de disabled: a opção continua no Tab e o motivo chega a quem usa teclado.
                    <button
                      key={tipo}
                      type="button"
                      aria-disabled={porque !== null}
                      onClick={() => porque === null && aplicar((d) => insertAt(d, de, saida, tipo))}
                      className={`flex gap-2.5 rounded-[var(--radius-control)] border border-line-200 p-3 text-left text-volt-950 hover:bg-hover-ficha aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:bg-transparent ${foco}`}
                    >
                      <Icone className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" strokeWidth={1.75} aria-hidden="true" />
                      <span>
                        <span className="block text-13 font-semibold">{titulo}</span>
                        <span className="mt-0.5 block text-12 text-slate-600">{porque ?? texto}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {!ocupada && destinos.length > 0 && (
            <label className="grid items-center gap-1 border-t border-line-200 pt-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:gap-3">
              <span className="text-13 font-medium text-volt-950">Ou ligar a um bloco que já existe</span>
              <select aria-label={`Ligar a um bloco que já existe ${onde}`} value="" onChange={(e) => e.target.value && aplicar((d) => linkOut(d, de, saida, e.target.value))} className={campo}>
                <option value="">Escolher bloco…</option>
                {destinos.map(({ n, i }) => <option key={n.id} value={n.id}>{`${i + 1}. ${nomeDoBloco(n)}`}</option>)}
              </select>
            </label>
          )}
          <div>
            <button type="button" onClick={fechar} className={`text-13 font-medium text-volt-950 underline underline-offset-2 ${foco}`}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
