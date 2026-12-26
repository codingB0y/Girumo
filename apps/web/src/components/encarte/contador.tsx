"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CONTAGEM, recadoDaContagem } from "./contagem";
import s from "./encarte.module.css";
import { emCss, vesteNumero } from "./letras";

/** Altura do número, em % da largura da célula: no computador e no celular. */
const ALTURA = 46;
const NO_CELULAR = 56;

/** Quanto segurar até correr, e de quanto em quanto tempo anda depois disso. */
const SEGURAR_MS = 420;
const PASSO_MS = 85;

/** Um toque anda um; segurar o botão faz correr. */
function useSegurar(anda: () => void) {
  const relogio = useRef<number>(undefined);
  const correu = useRef(false);
  const para = () => window.clearTimeout(relogio.current);
  const corre = () => {
    correu.current = true;
    anda();
    relogio.current = window.setTimeout(corre, PASSO_MS);
  };
  useEffect(() => () => window.clearTimeout(relogio.current), []);
  return {
    onPointerDown: () => {
      correu.current = false;
      para();
      relogio.current = window.setTimeout(corre, SEGURAR_MS);
    },
    onPointerUp: para,
    onPointerLeave: para,
    onPointerCancel: para,
    onBlur: para,
    onClick: () => {
      if (!correu.current) anda();
      correu.current = false;
    },
  };
}

/** Quantos grupos a pessoa tem: o número enche a caixa, e a mensagem do WhatsApp sai com ele. `zap` é o link sem a mensagem. */
export function Contador({ zap, botao, aviso }: { zap: string; botao: ReactNode; aviso: string }) {
  const [grupos, setGrupos] = useState<number>(CONTAGEM.inicio);
  const menos = useSegurar(() => setGrupos((n) => Math.max(CONTAGEM.menos, n - 1)));
  const mais = useSegurar(() => setGrupos((n) => Math.min(CONTAGEM.mais, n + 1)));

  const recado = recadoDaContagem(grupos);
  const [antes, depois] = recado.split(String(grupos));
  const estilo = { ...emCss(vesteNumero(grupos, ALTURA)), ...emCss(vesteNumero(grupos, NO_CELULAR), "m") } as CSSProperties;

  return (
    <div className={s.fim}>
      <div className={s.conte} role="group" aria-label="Quantos grupos você tem">
        <button type="button" className={s.passo} aria-label="Um grupo a menos" aria-disabled={grupos === CONTAGEM.menos} {...menos} />
        <output className={s.nome}>
          <span className={s.linha} style={estilo}>
            {grupos}
          </span>
        </output>
        <button type="button" className={`${s.passo} ${s.mais}`} aria-label="Um grupo a mais" aria-disabled={grupos === CONTAGEM.mais} {...mais} />
      </div>
      <div className={s.manda}>
        <p className={s.recado}>
          {antes}
          <b>{grupos}</b>
          {depois}
        </p>
        <a
          className={s.botao}
          href={zap + encodeURIComponent(recado)}
          data-outbound="whatsapp_click"
          data-onde="fecho"
          data-dispensa-barra
        >
          {botao}
        </a>
        <p className={s.apoio}>{aviso}</p>
      </div>
    </div>
  );
}
