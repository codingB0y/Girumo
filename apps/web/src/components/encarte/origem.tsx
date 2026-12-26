import { cn } from "@/lib/utils";
import { Cartaz } from "./cartaz";
import s from "./encarte.module.css";
import { Foto } from "./pecas";
import { FAIXA, ORIGEM } from "./textos";

/** Logo abaixo da capa: quem fez a Girumo e o que são as telas. */
export function Faixa() {
  return (
    <section className={s.faixa} id="ofertas" aria-label="De onde vem a Girumo">
      <Foto nome="faixa" />
      <div>
        <p className={s.lide}>{FAIXA.origem}</p>
        <p>{FAIXA.aviso}</p>
      </div>
    </section>
  );
}

export function Origem() {
  return (
    <section className={s.origem} aria-labelledby="origem-t" data-secao="origem">
      <Foto nome="fila" className={s.fotoDaFila} />
      <Foto nome="clientes" className={s.clientes} />
      <div className={cn(s.celula, s.rosa)}>
        <Cartaz nome="origem" id="origem-t" className={s.junto} />
        <p>{ORIGEM}</p>
      </div>
    </section>
  );
}
