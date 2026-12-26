// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de aba-plano.tsx).
import React from "react";

import { withWhatsAppText } from "@/components/lp-shared/lead-message";
import { WHATSAPP_URL } from "@/components/lp3/landing-data";
import { planLabel } from "@/lib/billing/plan-catalog";
import { formatarPreco, PLANO_COM_A_GENTE } from "@/lib/billing/plan-display";
import { cn } from "@/lib/utils";

/** Leva ao WhatsApp de vendas com a mensagem escrita. */
export function FalarComOIgor({ mensagem, sobre }: { mensagem: string; /** "o plano M": sem isso, dois links iguais na mesma lista não se distinguem no leitor de tela. */ sobre: string }) {
  return (
    <a
      href={withWhatsAppText(WHATSAPP_URL, mensagem)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Falar com o Igor sobre ${sobre} (abre o WhatsApp)`}
      className="inline-flex min-h-11 shrink-0 items-center rounded-[var(--radius-control)] border border-line-200 bg-paper-0 px-4 text-sm font-semibold text-volt-950 transition-colors duration-[var(--duration-micro)] hover:border-cobalt-500 hover:text-cobalt-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500"
    >
      Falar com o Igor
    </a>
  );
}

/** O G, depois dos planos que ela assina sozinha. O preço é o do catálogo: o do banco pode ser o antigo. */
export function PlanoComAGente({ className }: { className?: string }) {
  return (
    <div
      data-testid="plano-com-a-gente"
      className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-volt-950", className)}
    >
      <div className="min-w-0">
        <p className="font-medium">{planLabel(PLANO_COM_A_GENTE)}</p>
        <p className="text-sm text-volt-950/70">
          {formatarPreco(PLANO_COM_A_GENTE.priceCents)} por mês. A gente monta em uma semana.
        </p>
      </div>
      <FalarComOIgor sobre="o plano G" mensagem="Olá! Quero o plano G, com tudo montado." />
    </div>
  );
}
