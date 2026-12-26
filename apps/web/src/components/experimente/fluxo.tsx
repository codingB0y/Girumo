/* eslint-disable @next/next/no-img-element -- a mesma foto do post, que pode ser do aparelho (blob:) */
"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { quando } from "./contas";
import { k } from "./css";
import { useEstado } from "./estado";
import { Vv } from "./icones";

/** No computador, o post aparece chegando em cada grupo, ao lado do celular. */
export function Fluxo() {
  const { estado } = useEstado();
  const { fase, feitos, grupos, passo, novo, inicio, fotoSrc } = estado;
  const lista = useRef<HTMLUListElement>(null);
  const [{ largura, altura }, mede] = useState({ largura: 0, altura: 0 });

  useEffect(() => {
    const ul = lista.current;
    if (!ul) return;
    const olho = new ResizeObserver(() => mede({ largura: ul.clientWidth, altura: ul.clientHeight }));
    olho.observe(ul);
    return () => olho.disconnect();
  }, []);

  const colunas = Math.max(1, Math.floor((largura + 14) / 200));
  const w = (largura - 14 * (colunas - 1)) / colunas;
  const h = Math.round(w * 0.6 + 44);
  const cabem = (Math.ceil(altura / (h + 14)) + 1) * colunas;
  const espera = fase === "escrevendo";

  const itens: { n: number; coluna: number; linha: number }[] = [];
  if (largura >= 130) {
    if (espera) {
      for (let n = 1; n <= Math.min(grupos, cabem); n++) itens.push({ n, coluna: (n - 1) % colunas, linha: Math.floor((n - 1) / colunas) });
    } else {
      for (let n = Math.max(1, feitos - cabem + 1); n <= feitos; n++) {
        itens.push({ n, coluna: n % colunas, linha: Math.floor((feitos - n) / colunas) });
      }
    }
  }

  return (
    <ul
      className={k("fluxo")}
      ref={lista}
      style={{ "--t": `${Math.min(500, passo * colunas * 0.94)}ms`, "--w": `${w}px`, "--h": `${h}px` } as CSSProperties}
    >
      {itens.map(({ n, coluna, linha }) => (
        <Chegada
          key={(espera ? "e" : "p") + n}
          classe={espera ? "espera" : novo && n === feitos ? "novo" : ""}
          foto={fotoSrc}
          grupo={n}
          hora={espera ? "na fila" : quando(inicio, n)}
          chegou={!espera}
          style={{ "--c": coluna, "--i": linha } as CSSProperties}
        />
      ))}
    </ul>
  );
}

function Chegada({
  classe,
  foto,
  grupo,
  hora,
  chegou,
  style,
}: {
  classe: string;
  foto: string;
  grupo: number;
  hora: string;
  chegou: boolean;
  style: CSSProperties;
}) {
  // A classe é a de quando entrou: tirar depois cortaria a queda no meio.
  const [deEntrada] = useState(classe);
  return (
    <li className={k(deEntrada)} style={style}>
      <img src={foto} alt="" />
      <p>
        <span>VIP {grupo}</span>
        <small>
          {hora}
          {chegou && <Vv />}
        </small>
      </p>
    </li>
  );
}
