import React from "react";

import type { ConversasNoPeriodo } from "@/lib/jornada/relatorio";
import { duracao } from "@/lib/jornada/tela-funil";
import { contagem } from "@/lib/resultados/anuncios-tela";
import { cn } from "@/lib/utils";

import { CARTAO } from "./alternar";

/** O tempo da primeira resposta no WhatsApp do atendimento. Só em loja que ligou algum número. */
export function Conversas({ conversas: c }: { conversas: ConversasNoPeriodo }) {
  return (
    <section aria-label="WhatsApp do atendimento" className={cn(CARTAO, "space-y-2 p-4")}>
      <h2 className="font-brand text-15 font-bold text-volt-950">WhatsApp do atendimento</h2>
      <p className="text-15 text-volt-950">{contagem(c.conversas, "conversa", "conversas")} no período</p>
      {c.mediana === null ? (
        <p className="text-15 text-volt-950">Ainda sem tempo de resposta para mostrar.</p>
      ) : (
        <p className="text-15 text-volt-950">
          <span className="font-brand text-20 font-bold tabular-nums">{duracao(c.mediana)}</span> até a primeira resposta
        </p>
      )}
      {c.semResposta > 0 && (
        <p className="text-15 text-volt-950">{contagem(c.semResposta, "conversa", "conversas")} sem resposta em 24 horas</p>
      )}
      <p className="text-13 text-slate-600">
        {c.mediana !== null && "Metade das clientes esperou menos que isso. "}Só entram conversas que começaram de segunda a sábado, das 8h às 18h. A mensagem
        automática do aplicativo não conta como resposta.
      </p>
    </section>
  );
}
