"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { POST_PASSOS } from "./imagens";
import s from "./pagina.module.css";
import { Imagem } from "./tela";

/** As duas faixas da tela que mudam enquanto o post sai, em % da imagem de 780 x 1450. Cada uma toca uma coluna da folha. */
const FAIXAS: readonly CSSProperties[] = [
  { top: "12.8276%", backgroundPositionX: "0%" },
  { top: "76.6897%", backgroundPositionX: "100%" },
];

/**
 * O post saindo de grupo em grupo. São 13 estados, mas só duas faixas da tela mudam: a foto parada fica no lugar e a folha
 * com os estados (83 KB) só é buscada quando a pessoa chega aqui, ou se ela pedir. Quem pede menos movimento ou economia de
 * dados vê a foto parada.
 */
export function PostSaindo() {
  const caixa = useRef<HTMLElement>(null);
  const [vez, setVez] = useState(0);

  const tocar = useCallback(() => {
    const folha = new Image();
    folha.onload = () => setVez((n) => n + 1);
    folha.src = POST_PASSOS;
  }, []);

  useEffect(() => {
    const alvo = caixa.current;
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
    if (!alvo || connection?.saveData || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const olho = new IntersectionObserver(
      ([visto]) => {
        if (!visto.isIntersecting) return;
        olho.disconnect();
        tocar();
      },
      { threshold: 0.35 },
    );
    olho.observe(alvo);
    return () => olho.disconnect();
  }, [tocar]);

  return (
    <figure ref={caixa} className={cn(s.exemplo, s.telaPost)}>
      <div className={s.quadro}>
        <div className={s.cena}>
          <Imagem nome="post" alt="Tela da Girumo com o post da reposição saindo de grupo em grupo, até 12 de 12. Exemplo." />
          {vez > 0 && FAIXAS.map((faixa) => <i key={`${vez}-${faixa.top}`} aria-hidden="true" className={s.faixa} style={{ ...faixa, backgroundImage: `url(${POST_PASSOS})` }} />)}
        </div>
      </div>
      <figcaption>
        Acelerado.
        <button type="button" onClick={tocar}>
          Ver de novo
        </button>
      </figcaption>
    </figure>
  );
}
