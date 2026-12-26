// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de cartao-meta.tsx).
import React from "react";

import { WHATSAPP_URL } from "@/components/lp3/landing-data";
import { withWhatsAppText } from "@/components/lp-shared/lead-message";
import { O_QUE_FAZ, planoQueTem, type RecursoComTrava } from "@/lib/billing/fora-do-plano-texto";
import { cn } from "@/lib/utils";

const PEDIR =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

/** "M, R$ 297 por mês.": a letra e o preço do menor tamanho que dá o recurso. */
export function tamanhoEPreco(recurso: RecursoComTrava): string {
  const plano = planoQueTem(recurso);
  return `${plano.size.toUpperCase()}, R$ ${(plano.priceCents / 100).toLocaleString("pt-BR")} por mês.`;
}

/** Onde a loja assina e troca entre P e M sozinha. */
const ABA_PLANO = "/painel/configuracoes?secao=plano";

/**
 * O caminho para o tamanho maior: o M ela assina sozinha, na aba Plano; o G é fechado com a gente, no WhatsApp. Quem chama
 * já conferiu que a pessoa pode pedir.
 */
export function PedirOTamanho({ recurso, className }: { recurso: RecursoComTrava; className?: string }) {
  const { size, sale } = planoQueTem(recurso);
  const letra = size.toUpperCase();
  if (sale === "trial") return <a href={ABA_PLANO} className={cn(PEDIR, className)}>{`Quero o ${letra}`}</a>;
  return (
    <a
      href={withWhatsAppText(WHATSAPP_URL, `Oi, Igor. Uso a Girumo e quero passar para o ${letra}.`)}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(PEDIR, className)}
    >
      {`Quero o ${letra}`}
    </a>
  );
}

/**
 * A tela travada: o que a função faz, em que tamanho vem e quanto custa. `podePedir` é de quem chama (dono e
 * administração, `billing:view`). `semMoldura`: dentro de um cartão que já tem título.
 */
export function ForaDoPlano({ recurso, podePedir, semMoldura }: { recurso: RecursoComTrava; podePedir: boolean; semMoldura?: boolean }) {
  const { titulo, texto } = O_QUE_FAZ[recurso];
  return (
    <div data-testid="fora-do-plano" className={cn("grid justify-items-start gap-2", !semMoldura && "pn-card rounded-[var(--radius-control)] p-6")}>
      {!semMoldura && <h2 className="font-brand text-20 font-bold text-volt-950">{titulo}</h2>}
      <p className="text-15 text-volt-950">{texto}</p>
      <p className="text-13 text-slate-600">{`Vem no ${tamanhoEPreco(recurso)}`}</p>
      {podePedir && <PedirOTamanho recurso={recurso} className="mt-1" />}
    </div>
  );
}
