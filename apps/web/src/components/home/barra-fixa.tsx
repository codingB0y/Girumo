"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { BotaoZap } from "./botoes";
import { TAMANHOS } from "./conteudo";
import s from "./pagina.module.css";

/** No celular, o preço e o WhatsApp acompanham quem já passou do botão do topo. */
export function BarraFixa() {
  const [vem, setVem] = useState(false);

  useEffect(() => {
    const botaoDoTopo = document.querySelector("[data-acoes-do-topo]");
    if (!botaoDoTopo) return;
    const olho = new IntersectionObserver(([entrada]) => {
      setVem(!entrada.isIntersecting && entrada.boundingClientRect.top < 0);
    });
    olho.observe(botaoDoTopo);
    return () => olho.disconnect();
  }, []);

  return (
    <div className={cn(s.barraFixa, vem && s.vem)} inert={!vem}>
      <a className={s.precos} href="#tamanhos" data-outbound="price_click" data-onde="barra-fixa">
        <b>
          R$ {TAMANHOS[0].preco} a R$ {TAMANHOS[2].preco}
        </b>
        Ver os três tamanhos
      </a>
      <BotaoZap onde="barra-fixa" mensagem="Oi, Igor. Estou na página da Girumo e quero saber qual tamanho serve para a minha loja.">
        Falar com o Igor
      </BotaoZap>
    </div>
  );
}
