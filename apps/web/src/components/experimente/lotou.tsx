"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { mil, nomeDaLoja, slug } from "./contas";
import { k } from "./css";
import { useEstado } from "./estado";

/** Perto de lotar abre o próximo, e o link passa a levar para ele. */
export function Lotou() {
  const { estado, faz, numeros } = useEstado();
  const { cabe } = numeros;
  const { lotacao, loja } = estado;
  const { atual, gente, nasceu } = lotacao;
  const fila = useRef<HTMLDivElement>(null);
  const bico = useRef<HTMLElement>(null);

  // O bico do link fica embaixo do grupo para onde ele leva.
  useEffect(() => {
    const aponta = () => {
      const trilho = fila.current;
      const alvo = trilho?.querySelector<HTMLElement>(`[data-i="${atual}"]`);
      if (!trilho || !alvo) return;
      bico.current?.style.setProperty("--x", `${alvo.offsetLeft - trilho.offsetLeft + alvo.offsetWidth / 2}px`);
    };
    aponta();
    window.addEventListener("resize", aponta);
    return () => window.removeEventListener("resize", aponta);
  }, [atual]);

  // Cinco na fila; o CSS esconde o primeiro no celular e o último no computador.
  const grupos = [-2, -1, 0, 1, 2].map((d) => atual + d);

  return (
    <section className={k("lotou")} id="lotou" aria-labelledby="lotou-t" data-secao="lotou">
      <div className={k("cx")}>
        <div className={k("cab")}>
          <h2 id="lotou-t">Lotou? O próximo abre sozinho.</h2>
          <p className={k("txt")}>
            Cabem até {mil(cabe)} pessoas num grupo. Perto de lotar, a Girumo abre o próximo com foto e descrição, e o seu link passa a
            levar para ele.
          </p>
        </div>
        <div className={k("vitrine")}>
          <div className={k("fila")} ref={fila}>
            {grupos.map((i) => {
              let nivel = 0;
              let classe = "gr";
              let destaque = "";
              let linha = "";
              if (i < atual) {
                classe = "gr cheio";
                nivel = 1;
                destaque = "Lotado";
                linha = `o link foi para o ${i + 1}`;
              } else if (i === atual) {
                nivel = gente / cabe;
                destaque = mil(gente);
                linha = `de ${mil(cabe)} pessoas`;
              } else if (i === atual + 1 && nasceu) {
                destaque = "Já abriu";
                linha = "com foto e descrição";
              } else {
                classe = "gr vem";
                if (i === atual + 1) {
                  destaque = "O próximo";
                  linha = "ainda não existe";
                }
              }
              return (
                <div key={i} className={k(classe)} data-i={i}>
                  <i className={k("nivel")} style={{ "--v": nivel } as CSSProperties} />
                  <p className={k("dono")}>
                    <span>{nomeDaLoja(loja)}</span>VIP
                  </p>
                  <b className={k("num")}>{i}</b>
                  <p className={k("base")}>
                    <b>{destaque}</b>
                    {linha}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
        <div className={k("link escuro")}>
          <i className={k("bico")} ref={bico} data-so-js="" />
          <p>
            Seu link, sempre o mesmo<b>links.sualoja.com.br/r/{slug(nomeDaLoja(loja))}</b>
          </p>
          <p>No anúncio, na bio, na sacola e no balcão.</p>
        </div>
        <div className={k("mexe")}>
          <p role="status">{lotacao.fala}</p>
          <button className={k("bt preto")} type="button" onClick={() => faz({ tipo: "chegam" })} data-so-js="">
            Chegaram mais 100 pessoas
          </button>
        </div>
      </div>
    </section>
  );
}
