/* eslint-disable @next/next/no-img-element -- QR em SVG, sem o que otimizar */
import { cn } from "@/lib/utils";
import { Cartaz } from "./cartaz";
import s from "./encarte.module.css";
import { Etiqueta, Foto } from "./pecas";
import { OFERTAS } from "./textos";

/** As ofertas do menor tamanho: venda por grupo, grupo que lota, link único e post marcado. */
export function OfertasDeGrupo() {
  return (
    <>
      <article className={cn(s.celula, s.branca, s.venda)} data-secao="venda">
        <Cartaz nome="venda" />
        <div className={s.fala}>
          <p className={s.lide}>{OFERTAS.venda}</p>
          <Etiqueta oferta="venda" />
        </div>
        <Foto nome="venda" />
      </article>

      <article className={cn(s.celula, s.verde, s.lotou)} data-secao="lotou">
        <div className={s.testa}>
          <Cartaz nome="lotou" />
          <Etiqueta oferta="lotou" />
        </div>
        <p>{OFERTAS.lotou}</p>
        <div className={s.fundoReto}>
          <Foto nome="lotou" />
        </div>
      </article>

      <article className={cn(s.celula, s.volt, s.link)}>
        <div>
          <Cartaz nome="link" />
          <p>{OFERTAS.link}</p>
          <Etiqueta oferta="link" />
        </div>
        <div className={s.qr}>
          <img src="/principal/qr.svg" width={250} height={250} loading="lazy" alt="QR code de exemplo do link do grupo" />
          <p>
            links.sualoja.com.br
            <br />
            /r/vip-atacado
          </p>
        </div>
      </article>

      <article className={cn(s.celula, s.verde, s.hora)} data-secao="hora">
        <div className={s.testa}>
          <Cartaz nome="hora" />
          <Etiqueta oferta="hora" />
        </div>
        <p className={s.lide}>{OFERTAS.hora}</p>
        <p>{OFERTAS.horaRitmo}</p>
      </article>
      <div className={cn(s.celula, s.arara)}>
        <Foto nome="menino" />
      </div>
      <div className={cn(s.celula, s.branca, s.agenda)}>
        <Foto nome="agenda" />
      </div>
    </>
  );
}
