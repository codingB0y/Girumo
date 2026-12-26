import { cn } from "@/lib/utils";
import { DUVIDAS } from "./conteudo";
import s from "./pagina.module.css";

/** Quantas nascem abertas. No celular as outras fecham junto com o romaneio. */
const ABERTAS = 2;

export function Duvidas() {
  return (
    <section className={s.duvidas} id="duvidas" data-secao="duvidas">
      <div className={cn(s.miolo, s.largo)}>
        <div>
          <h2>Pergunte isto a qualquer ferramenta de grupo.</h2>
          <p className={s.txt}>Aqui vai a nossa resposta. Se faltar a sua, a gente responde no WhatsApp.</p>
        </div>
        <div>
          {DUVIDAS.map(({ chave, pergunta, resposta }, i) => (
            <details key={chave} id={`duvida-${chave}`} open={i < ABERTAS} data-duvida={chave}>
              <summary>{pergunta}</summary>
              <p>{resposta}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
