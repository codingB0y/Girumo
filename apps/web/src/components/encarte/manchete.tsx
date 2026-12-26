"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import s from "./encarte.module.css";
import { MANCHETE, emCss, vesteManchete, type PalavraDaManchete } from "./letras";

/**
 * Antes de medir, a letra sai para duas alturas da capa, em % da largura: a de uma janela comum e a de uma baixa, que é a menor
 * que o desenho deixa (o CSS estreita a coluna da letra em vez de passar disso).
 */
const COMUM = vesteManchete(83.7);
const BAIXA = vesteManchete(73);
/** No celular a altura é livre, e a letra não depende da janela. */
const EM_PE = vesteManchete();

/** A manchete enche a altura da capa, que muda com a janela: aqui a capa é medida, e a letra acompanha. */
export function Manchete() {
  const caixa = useRef<HTMLSpanElement>(null);
  const [altura, setAltura] = useState<number>();

  useEffect(() => {
    if (!caixa.current) return;
    const olho = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width) setAltura(Math.round((contentRect.height / contentRect.width) * 1000) / 10);
    });
    olho.observe(caixa.current);
    return () => olho.disconnect();
  }, []);

  const medida = altura === undefined ? undefined : vesteManchete(altura);
  const palavra = (qual: PalavraDaManchete, classe = "") => {
    const estilo = { ...emCss((medida ?? COMUM)[qual]), ...emCss((medida ?? BAIXA)[qual], "b"), ...emCss(EM_PE[qual], "m") };
    return (
      <span className={`${s.linha} ${classe}`} style={estilo as CSSProperties}>
        {MANCHETE[qual]}
      </span>
    );
  };

  return (
    <span ref={caixa} className={s.arte} aria-hidden="true">
      <span className={s.filaDaCapa}>
        {palavra("n1", s.numero)}
        {palavra("w1")}
      </span>
      <span className={s.filaDaCapa}>
        {palavra("n2", s.numero)}
        {palavra("w2")}
      </span>
      <span className={s.filaDaCapa}>
        {palavra("n3", s.numero)}
        <span>
          {palavra("w3")}
          {palavra("w4")}
        </span>
      </span>
    </span>
  );
}
