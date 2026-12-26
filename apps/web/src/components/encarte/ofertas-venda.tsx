import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { Cartaz, Linha } from "./cartaz";
import s from "./encarte.module.css";
import { IMAGENS } from "./imagens";
import { Etiqueta, Foto } from "./pecas";
import { OFERTAS, VOLTOU } from "./textos";

/** Do fundo para a frente: o último fica por cima, no meio do leque. */
const LEQUE = ["atendimento", "oferta", "quiz", "inicio", "produto"] as const;

/** As ofertas dos dois maiores: anúncio, site, caminho do pedido, Instagram e Bling. */
export function OfertasDeVenda() {
  return (
    <>
      <article className={cn(s.celula, s.rosa, s.anuncio)} data-secao="anuncio">
        <div className={s.testa}>
          <Cartaz nome="anuncio" />
          <Etiqueta oferta="anuncio" />
        </div>
        <div className={s.volta}>
          <p className={cn(s.nome, s.gigante)}>
            <Linha texto={VOLTOU} altura={38} noCelular={34} />
          </p>
          <div className={s.conta}>
            <p className={s.lide}>{OFERTAS.anuncio}</p>
            <p>{OFERTAS.anuncioGasto}</p>
          </div>
        </div>
        {/* A borda repete a primeira e a última coluna da imagem, e a tabela chega às duas bordas da página. */}
        <div className={s.bloco} style={{ "--borda": `url(${IMAGENS.campanhas.src})` } as CSSProperties}>
          <Foto nome="campanhas" />
        </div>
      </article>

      <article className={cn(s.celula, s.rosa, s.site)} data-secao="site">
        <div className={s.testa}>
          <Cartaz nome="site" />
          <Etiqueta oferta="site" />
        </div>
        <p>{OFERTAS.site}</p>
        <div className={s.leque}>
          {LEQUE.map((nome) => (
            <span key={nome}>
              <Foto nome={nome} />
            </span>
          ))}
        </div>
      </article>
      <article className={cn(s.celula, s.branca, s.caminho)} data-secao="caminho">
        <div className={s.testa}>
          <Cartaz nome="caminho" />
          <Etiqueta oferta="caminho" />
        </div>
        <p>{OFERTAS.caminho}</p>
        <Foto nome="caminho" />
      </article>

      <article className={cn(s.celula, s.azul, s.instagram)} data-secao="instagram">
        <div className={s.testa}>
          <Cartaz nome="instagram" />
          <Etiqueta oferta="instagram" />
        </div>
        <div className={s.par}>
          <div>
            <p className={s.lide}>{OFERTAS.instagram}</p>
            <p className={s.aParte}>{OFERTAS.instagramAParte}</p>
          </div>
          <div className={s.bloco}>
            <Foto nome="direct" />
          </div>
        </div>
      </article>
      <article className={cn(s.celula, s.verde, s.bling)} data-secao="bling">
        <div className={s.testa}>
          <Cartaz nome="bling" />
          <Etiqueta oferta="bling" />
        </div>
        <p>{OFERTAS.bling}</p>
        <div className={s.fundoReto}>
          <Foto nome="bling" />
        </div>
      </article>
    </>
  );
}
