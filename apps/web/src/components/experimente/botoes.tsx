"use client";

import type { ReactNode } from "react";
import type { Letra } from "@/components/home/conteudo";
import { mensagem, planoDeTeste, recomendado } from "./contas";
import { k } from "./css";
import { useEstado } from "./estado";

/** O WhatsApp de vendas com a mensagem escrita com o que ela escolheu. `onde` vai junto na medição do clique. */
export function BotaoZap({
  onde,
  classe,
  plano,
  children = "Falar no WhatsApp",
}: {
  onde: string;
  classe: string;
  plano?: Letra;
  children?: ReactNode;
}) {
  const { estado, numeros } = useEstado();
  const href = numeros.zap + encodeURIComponent(mensagem(estado));
  return (
    <a className={k(classe)} href={href} data-outbound="whatsapp_click" data-onde={onde} data-plano={plano}>
      {children}
    </a>
  );
}

/** Sem `plano`, o botão leva o tamanho recomendado naquela hora. */
export function BotaoTeste({ onde, classe, plano }: { onde: string; classe: string; plano?: "p" | "m" }) {
  const { estado, numeros } = useEstado();
  const tamanho = plano ?? planoDeTeste(recomendado(estado));
  return (
    <a className={k(classe)} href={`/signup?plano=${tamanho}`} data-outbound="signup_click" data-onde={onde} data-plano={tamanho}>
      Testar {numeros.diasDeTeste} dias
    </a>
  );
}
