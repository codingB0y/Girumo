"use client";

import { BotaoTeste, BotaoZap } from "./botoes";
import { hhmm, mensagem } from "./contas";
import { k } from "./css";
import { useEstado } from "./estado";
import { Vv } from "./icones";

/** A mensagem do WhatsApp, já escrita com o que ela escolheu. */
export function Fecho() {
  const { estado } = useEstado();
  return (
    <section className={k("fim")} id="fim" aria-labelledby="fim-t" data-secao="fecho">
      <div className={k("cx")}>
        <h2 id="fim-t">A sua mensagem já está escrita.</h2>
        <p className={k("recado")}>
          <span>{mensagem(estado)}</span>
          <span className={k("hora")}>
            <span>{hhmm(estado.agora)}</span>
            <Vv />
          </span>
        </p>
        <div className={k("bts")}>
          <BotaoZap onde="fecho" classe="bt lima">
            Falar com a Girumo no WhatsApp
          </BotaoZap>
          <BotaoTeste onde="fecho" classe="bt linha" />
        </div>
      </div>
    </section>
  );
}
