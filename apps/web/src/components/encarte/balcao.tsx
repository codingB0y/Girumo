import { DUVIDAS } from "@/components/home/conteudo";
import { Cartaz } from "./cartaz";
import s from "./encarte.module.css";

/** Quantas nascem abertas. */
const ABERTAS = 2;

export function Balcao() {
  return (
    <section className={s.balcao} id="duvidas" aria-labelledby="duvidas-t" data-secao="duvidas">
      <Cartaz nome="duvidas" id="duvidas-t" className={s.junto} />
      <div className={s.lista}>
        {DUVIDAS.map(({ chave, pergunta, resposta }, i) => (
          <details key={chave} id={`duvida-${chave}`} open={i < ABERTAS} data-duvida={chave}>
            <summary>
              {pergunta}
              <i />
            </summary>
            <p>{resposta}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
