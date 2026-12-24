"use client";

import React from "react";
import { updateNode } from "@/lib/ig/flow/edit";
import { horas } from "@/lib/ig/flow/labels";
import { DEFAULT_TEXTS } from "@/lib/ig/flow/recipes";
import { MAX_BUTTON_LABEL, MAX_MESSAGE_BYTES, MAX_TEXT_WITH_BUTTON, botaoDoLembrete, type MessageNode } from "@/lib/ig/flow/types";
import { ajuda, campo, confirmarSoltos, rotulo, type FormProps } from "./bloco-comum";
import { ContadorBytes } from "./contador-bytes";
import { Interruptor } from "./interruptor";

const TEMPOS = [30, 60, 120, 180, 360];
const TEMPO_INICIAL = 120;
const MAX_TEXTO = 4000;

/** O lembrete deste bloco, com os mesmos botões ou um próprio, que leva a outro bloco: de quem não respondeu à pergunta ou, sem espera, de quem não clicou no link do grupo. */
export function Lembrete({ node, def, confirmar, primeiroDepoisDoComentario, nome, aoMudar }: Pick<FormProps, "def" | "confirmar" | "primeiroDepoisDoComentario" | "aoMudar"> & { node: MessageNode; nome: (c: string) => string }) {
  const lembrete = node.reminder ?? null;
  // Depois de um comentário o Instagram só deixa mandar um direct até ela responder.
  if (primeiroDepoisDoComentario && !lembrete) return null;
  const titulo = node.wait ? "Lembrar quem não responder" : "Lembrar quem não clicar no link do grupo";
  const proprio = botaoDoLembrete(node);
  const comBotao = proprio !== null || node.button !== null || (node.buttons?.length ?? 0) > 0;
  const tempos = lembrete && !TEMPOS.includes(lembrete.minutes) ? [...TEMPOS, lembrete.minutes].sort((a, b) => a - b) : TEMPOS;
  /** Desligar solta o caminho do botão: se algum bloco fica sem caminho, pergunta antes. */
  const desligar = async (reminder: MessageNode["reminder"], tituloDaPergunta: string) => {
    if (await confirmarSoltos(def, updateNode(def, node.id, { reminder }), confirmar, tituloDaPergunta, "Desligar")) aoMudar({ reminder });
  };
  return (
    <div>
      <span className="flex items-center justify-between">
        <span className={rotulo}>{titulo}</span>
        <Interruptor ligado={lembrete !== null} aoMudar={(on) => (on ? aoMudar({ reminder: { minutes: TEMPO_INICIAL, text: node.wait ? DEFAULT_TEXTS.lembreteDaPergunta : DEFAULT_TEXTS.lembreteDoClique } }) : void desligar(null, "Desligar o lembrete"))} rotulo={nome(titulo)} />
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
          {node.wait && (
            <div>
              <span className="flex items-center justify-between">
                <span className={rotulo}>Botão que leva a outro bloco</span>
                <Interruptor ligado={proprio !== null} aoMudar={(on) => (on ? aoMudar({ reminder: { ...lembrete, button: DEFAULT_TEXTS.botaoDoLembrete } }) : void desligar({ ...lembrete, button: null }, "Desligar o botão do lembrete"))} rotulo={nome("Botão que leva a outro bloco")} />
              </span>
              {proprio !== null && (
                <>
                  <input aria-label={nome("Texto do botão do lembrete")} maxLength={MAX_BUTTON_LABEL} value={proprio} onChange={(e) => aoMudar({ reminder: { ...lembrete, button: e.target.value } })} className={`${campo} mt-1`} />
                  <p className={ajuda}>Ele sai no lugar dos botões da pergunta, que continuam valendo mais acima na conversa. Escolha o destino em “Para onde vai cada resposta”.</p>
                </>
              )}
            </div>
          )}
          <p className={ajuda}>Vai uma vez por atendimento{proprio !== null ? "" : `, com os mesmos botões ${node.wait ? "da pergunta" : "desta mensagem"}`}. Das 21h às 8h ele espera a manhã, e não sai se a loja estiver na conversa{node.wait ? "" : " nem para quem já clicou antes"}.</p>
        </div>
      )}
    </div>
  );
}
