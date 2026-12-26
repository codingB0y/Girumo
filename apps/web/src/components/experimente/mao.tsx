/* eslint-disable @next/next/no-img-element -- foto em webp já no tamanho certo */
"use client";

import type { CSSProperties } from "react";
import { naMao } from "./contas";
import { k } from "./css";
import { agoraEmSegundos, useEstado } from "./estado";
import { Ic } from "./icones";
import { IMAGENS } from "./imagens";

/** Quantas horas por mês vão em colar o mesmo post à mão. */
export function NaMao() {
  const { estado, faz, numeros } = useEstado();
  const { limites } = numeros;
  const { grupos, posts, minutos } = estado;
  const conta = naMao(grupos, posts, minutos);

  const passo = (qual: "grupos" | "posts" | "minutos", d: number) => {
    if (qual === "grupos") faz({ tipo: "grupos", valor: grupos + d, agora: agoraEmSegundos() });
    else faz({ tipo: "conta", qual, passo: d });
  };

  const linhas = [
    { qual: "grupos", rotulo: "grupos", valor: grupos, nome: "Grupos", menos: "Menos um grupo", mais: "Mais um grupo" },
    { qual: "posts", rotulo: `${posts > 1 ? "posts" : "post"} por dia`, valor: posts, nome: "Posts por dia", menos: "Um post a menos", mais: "Um post a mais" },
    {
      qual: "minutos",
      rotulo: `${minutos > 1 ? "minutos" : "minuto"} em cada grupo`,
      valor: minutos,
      nome: "Minutos em cada grupo",
      menos: "Um minuto a menos",
      mais: "Um minuto a mais",
    },
  ] as const;

  return (
    <section className={k("mao")} id="mao" aria-labelledby="mao-t" data-secao="mao">
      <div className={k("cx mao-g")}>
        <div>
          <h2 id="mao-t">Na mão, dá quanto?</h2>
          <div className={k("mao-r")}>
            <b className={k("num")} style={{ "--tam": conta.escala } as CSSProperties}>
              {conta.numero}
            </b>
            <p>{conta.legenda}</p>
          </div>
          <div className={k("conta")}>
            {linhas.map(({ qual, rotulo, valor, nome, menos, mais }) => (
              <div key={qual}>
                <span>{rotulo}</span>
                <div className={k("passo")} role="group" aria-label={nome}>
                  <button type="button" aria-label={menos} aria-disabled={valor <= limites[qual][0]} onClick={() => passo(qual, -1)} data-so-js="">
                    <Ic i="menos" />
                  </button>
                  <b>{valor}</b>
                  <button type="button" aria-label={mais} aria-disabled={valor >= limites[qual][1]} onClick={() => passo(qual, 1)} data-so-js="">
                    <Ic i="mais" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <p className={k("miudo")}>Contando de segunda a sábado. A Girumo posta até {limites.posts[1]} vezes por dia em cada grupo.</p>
        </div>
        <div className={k("mao-f")}>
          <img {...IMAGENS.fila} loading="lazy" alt="Loja de roupa infantil cheia: clientes na fila e uma mulher com os braços cheios de peças" />
        </div>
      </div>
    </section>
  );
}
