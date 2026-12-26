import { Cartaz } from "./cartaz";
import s from "./encarte.module.css";
import { BotaoTeste } from "./pecas";
import { VALE } from "./textos";

const TESOURA =
  "M20.6 15.6 62 36.9c-3.7 4-8.6 4.6-13 2.2L27.5 27.2l-7.2 3.9a10.5 10.5 0 1 1-3-5.3l6.9-3.7-6.9-3.8a10.5 10.5 0 1 1 3.3-2.7ZM10.5 17.2a5.2 5.2 0 1 0 0-10.4 5.2 5.2 0 0 0 0 10.4Zm0 20.2a5.2 5.2 0 1 0 0-10.4 5.2 5.2 0 0 0 0 10.4ZM31.4 18.3 49 4.9c4.4-3.3 9.4-3.2 13.4.5L40.2 22.8Z";

/** O cupom do teste, com a linha de recorte. */
export function Vale() {
  return (
    <section className={s.vale} aria-labelledby="vale-t" data-secao="vale">
      <div className={s.cupom}>
        <svg className={s.tesoura} viewBox="0 0 64 44" aria-hidden="true">
          <path d={TESOURA} />
        </svg>
        <div>
          <Cartaz nome="vale" id="vale-t" className={s.junto} />
        </div>
        <div>
          <p>{VALE.texto}</p>
          <BotaoTeste onde="vale" />
          <small>{VALE.semTeste}</small>
        </div>
      </div>
    </section>
  );
}
