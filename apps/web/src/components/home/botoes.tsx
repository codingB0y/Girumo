import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { zap } from "./conteudo";
import s from "./pagina.module.css";

export function IconeZap() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.7-6.1c-.3-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.5 3.9 1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.6-.3Z"
      />
    </svg>
  );
}

/** Botão que abre a conversa com a Girumo. `onde` é o lugar na página, e vai junto na medição do clique. */
export function BotaoZap({
  mensagem,
  onde,
  className = s.escuro,
  icone = true,
  plano,
  children = "Falar com a Girumo no WhatsApp",
}: {
  mensagem: string;
  onde: string;
  className?: string;
  icone?: boolean;
  plano?: string;
  children?: ReactNode;
}) {
  return (
    <a
      className={cn(s.botao, className)}
      href={zap(mensagem)}
      data-outbound="whatsapp_click"
      data-onde={onde}
      data-plano={plano}
    >
      {icone && <IconeZap />}
      {children}
    </a>
  );
}
