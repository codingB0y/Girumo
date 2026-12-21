"use client";

import React from "react";
import { horas } from "@/lib/ig/flow/labels";
import { DEFAULT_TEXTS } from "@/lib/ig/flow/recipes";
import { MAX_MESSAGE_BYTES, MAX_TEXT_WITH_BUTTON, type MessageNode } from "@/lib/ig/flow/types";
import { ajuda, campo, rotulo, type FormProps } from "./bloco-comum";
import { ContadorBytes } from "./contador-bytes";
import { Interruptor } from "./interruptor";

const TEMPOS = [30, 60, 120, 180, 360];
const TEMPO_INICIAL = 120;
const MAX_TEXTO = 4000;

/** O lembrete deste bloco, com os mesmos botões: de quem não respondeu à pergunta ou, sem espera, de quem não clicou no link do grupo. */
export function Lembrete({ node, primeiroDepoisDoComentario, nome, aoMudar }: Pick<FormProps, "primeiroDepoisDoComentario" | "aoMudar"> & { node: MessageNode; nome: (c: string) => string }) {
  const lembrete = node.reminder ?? null;
  // Depois de um comentário o Instagram só deixa mandar um direct até ela responder.
  if (primeiroDepoisDoComentario && !lembrete) return null;
  const titulo = node.wait ? "Lembrar quem não responder" : "Lembrar quem não clicar no link do grupo";
  const comBotao = node.button !== null || (node.buttons?.length ?? 0) > 0;
  const tempos = lembrete && !TEMPOS.includes(lembrete.minutes) ? [...TEMPOS, lembrete.minutes].sort((a, b) => a - b) : TEMPOS;
  return (
    <div>
      <span className="flex items-center justify-between">
        <span className={rotulo}>{titulo}</span>
        <Interruptor ligado={lembrete !== null} aoMudar={(on) => aoMudar({ reminder: on ? { minutes: TEMPO_INICIAL, text: node.wait ? DEFAULT_TEXTS.lembreteDaPergunta : DEFAULT_TEXTS.lembreteDoClique } : null })} rotulo={nome(titulo)} />
      </span>
      {lembrete && (
        <div className="mt-2 grid gap-3">
          <label className="block">
            <span className={rotulo}>Depois de</span>
            <select aria-label={nome("Lembrar depois de")} value={lembrete.minutes} onChange={(e) => aoMudar({ reminder: { ...lembrete, minutes: Number(e.target.value) } })} className={`${campo} mt-1`}>
              {tempos.map((m) => <option key={m} value={m}>{horas(m)}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="flex items-center justify-between">
              <span className={rotulo}>Mensagem do lembrete</span>
              <ContadorBytes texto={lembrete.text} max={comBotao ? MAX_TEXT_WITH_BUTTON : MAX_MESSAGE_BYTES} emCaracteres={comBotao} />
            </span>
            <textarea aria-label={nome("Mensagem do lembrete")} maxLength={MAX_TEXTO} value={lembrete.text} onChange={(e) => aoMudar({ reminder: { ...lembrete, text: e.target.value } })} rows={2} className={`${campo} mt-1 resize-y`} />
          </label>
          <p className={ajuda}>Vai uma vez por atendimento, com os mesmos botões {node.wait ? "da pergunta" : "desta mensagem"}. Das 21h às 8h ele espera a manhã, e não sai se a loja estiver na conversa{node.wait ? "" : " nem para quem já clicou antes"}.</p>
        </div>
      )}
    </div>
  );
}
