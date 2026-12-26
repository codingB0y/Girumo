/* eslint-disable @next/next/no-img-element -- telas em webp já no tamanho certo; a foto pode ser do aparelho (blob:) */
"use client";

import { useRef, useState } from "react";
import { reais } from "@/components/home/reais";
import { nomeDaLoja, POST_DE_EXEMPLO } from "./contas";
import { k } from "./css";
import { comoRolar, useEstado } from "./estado";
import { Ic } from "./icones";
import { FOTOS, IMAGENS } from "./imagens";

const PARADAS = 4;

/** O caminho de uma cliente de exemplo, do anúncio ao pedido. */
export function Veio() {
  const { estado, numeros } = useEstado();
  const { preco } = numeros;
  const { loja, texto, foto, fotoSrc, fotoAlt } = estado;
  const [em, anda] = useState(0);
  const trilha = useRef<HTMLOListElement>(null);
  const guiado = useRef(0);

  const nome = nomeDaLoja(loja);
  const post = texto.trim() || POST_DE_EXEMPLO;
  const mini = FOTOS.find((f) => f.src === fotoSrc)?.mini ?? fotoSrc;

  const paradas = () => Array.from(trilha.current?.children ?? []) as HTMLElement[];
  const vai = (i: number) => {
    anda(i);
    guiado.current = Date.now();
    const p = paradas();
    trilha.current?.scrollTo({ left: p[i].offsetLeft - p[0].offsetLeft, behavior: comoRolar() });
  };

  // Arrastou com o dedo: acende as paradas que ficaram para trás.
  function rolou() {
    const t = trilha.current;
    if (!t || Date.now() - guiado.current < 1100) return;
    const x = t.scrollLeft;
    const p = paradas();
    let passou = 0;
    p.forEach((parada, i) => {
      if (parada.offsetLeft - p[0].offsetLeft <= x + 60) passou = i;
    });
    if (x + t.clientWidth >= t.scrollWidth - 4 && x > 40) passou = p.length - 1;
    anda((antes) => Math.max(antes, passou));
  }

  const andou = (i: number) => k(i <= em && "andou");

  return (
    <section className={k("veio escuro")} id="veio" aria-labelledby="veio-t" data-secao="veio">
      <div className={k("cx cab")}>
        <div>
          <h2 id="veio-t">De onde veio o pedido</h2>
          <p className={k("txt")}>
            Nos planos de {reais(preco.m)} e {reais(preco.g)}, dá para seguir a cliente do anúncio até o pedido. A Rosana é uma cliente
            de exemplo.
          </p>
        </div>
        <div className={k("siga")} data-so-js="">
          <button className={k("bt")} type="button" onClick={() => vai(em < PARADAS - 1 ? em + 1 : 0)}>
            {em === 0 ? "Seguir a Rosana" : em < PARADAS - 1 ? "E depois?" : "Ver desde o começo"}
          </button>
        </div>
      </div>
      <ol
        className={k("trilha")}
        ref={trilha}
        tabIndex={0}
        aria-label="O caminho da Rosana"
        onScroll={rolou}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" && em < PARADAS - 1) {
            e.preventDefault();
            vai(em + 1);
          }
          if (e.key === "ArrowLeft" && em) {
            e.preventDefault();
            vai(em - 1);
          }
        }}
      >
        <li className={andou(0)}>
          <div className={k("parada")}>
            <b>Viu o anúncio</b>
            <span>2 de dezembro, 20h14, no Instagram.</span>
          </div>
          <div className={k("quadro anuncio")}>
            <header>
              <i className={k("av")}>{[...nome][0].toUpperCase()}</i>
              <div>
                <b>{nome}</b>
                <small>Patrocinado</small>
              </div>
            </header>
            {/* Enquanto ela não escolhe uma foto, o anúncio mostra outra, para a mesma arara não aparecer duas vezes. */}
            <img
              className={k("im", !foto && "nossa")}
              src={foto ? fotoSrc : IMAGENS.clientes.src}
              width={IMAGENS.clientes.width}
              height={IMAGENS.clientes.height}
              loading="lazy"
              alt={foto ? `Foto do anúncio: ${fotoAlt}` : "Foto do anúncio de exemplo: clientes escolhendo roupa numa arara"}
            />
            <div className={k("cta")}>
              <span>Entrar no grupo</span>
              <Ic i="seta" />
            </div>
            <div className={k("leg")}>
              <p>{post}</p>
            </div>
          </div>
        </li>
        <li className={andou(1)}>
          <div className={k("parada")}>
            <b>Caiu na página do grupo</b>
            <span>Um minuto depois, deixou o WhatsApp.</span>
          </div>
          <div className={k("quadro pagina")}>
            <img {...IMAGENS.paginaDoGrupo} loading="lazy" alt="Página do grupo VIP com o campo de WhatsApp e o botão Entrar no grupo VIP" />
          </div>
        </li>
        <li className={andou(2)}>
          <div className={k("parada")}>
            <b>Entrou no grupo com vaga</b>
            <span>Às 20h16 já estava vendo os seus posts.</span>
          </div>
          <div className={k("quadro zapg")}>
            <header>
              <img src={mini} width={38} height={38} loading="lazy" alt="" />
              <div>
                <b>
                  <em>{nome}</em> <span>VIP 12</span>
                </b>
                <small>Rosana e mais 611 pessoas</small>
              </div>
            </header>
            <p className={k("sis")}>Rosana entrou pelo link do grupo</p>
            <div className={k("post")}>
              <img src={fotoSrc} width={IMAGENS.arara.width} height={IMAGENS.arara.height} loading="lazy" alt="Foto do post" />
              <p>{post}</p>
            </div>
          </div>
        </li>
        <li className={k("larga", em >= 3 && "andou")}>
          <div className={k("parada")}>
            <b>Comprou, e voltou a comprar</b>
            <span>Em 4 e em 18 de dezembro. É a ficha dela, na tela de verdade.</span>
          </div>
          <div className={k("quadro ficha")}>
            <picture>
              <source media="(min-width:700px)" srcSet={IMAGENS.caminhoPc.src} width={IMAGENS.caminhoPc.width} height={IMAGENS.caminhoPc.height} />
              <img
                {...IMAGENS.caminhoCel}
                loading="lazy"
                alt="O caminho da Rosana: abriu a página, deixou o contato, entrou no VIP Atacado 12, pedido pago de R$ 1.284 e outro de R$ 1.910"
              />
            </picture>
          </div>
        </li>
      </ol>
      <div className={k("cx voltou")}>
        <div className={k("volt-g")}>
          <b className={k("num")}>7,9×</b>
          <div>
            <h3>
              Foi quanto voltou da campanha que trouxe a Rosana. Gastou {reais(1400)}, vendeu {reais(11076)}.
            </h3>
            <p className={k("txt")}>O gasto do Instagram e do Facebook você digita. O do Google entra sozinho.</p>
          </div>
        </div>
        <picture>
          <source media="(min-width:1080px)" srcSet={IMAGENS.campanhasPc.src} width={IMAGENS.campanhasPc.width} height={IMAGENS.campanhasPc.height} />
          <img {...IMAGENS.campanhaCel} loading="lazy" alt="Tela Anúncios: a campanha Conjuntos de verão gastou R$ 1.400, vendeu R$ 11.076 e voltou 7,9 vezes" />
        </picture>
        <p className={k("miudo")}>Telas de exemplo. Nelas, o pedido veio do Bling, que entra sozinho só no plano de {reais(preco.g)}.</p>
      </div>
    </section>
  );
}
