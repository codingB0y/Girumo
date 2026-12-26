import s from "./encarte.module.css";
import { Manchete } from "./manchete";
import { BotaoTeste, BotaoZap, Foto, Preco } from "./pecas";
import { CAPA, RECADO } from "./textos";

/** O estouro de oferta: 32 pontas em volta do preço. */
const PONTAS =
  "100,0 109.1,13.5 120.8,2.2 126.9,17.3 140.7,8.6 143.5,24.7 158.8,19.1 158.2,35.3 174.3,33.1 170.4,48.9 186.6,50 179.5,64.6 195.1,69.1 185.1,81.9 199.5,89.5 187,100 199.5,110.5 185.1,118.1 195.1,130.9 179.5,135.4 186.6,150 170.4,151.1 174.3,166.9 158.2,164.7 158.8,180.9 143.5,175.3 140.7,191.4 126.9,182.7 120.8,197.8 109.1,186.5 100,200 90.9,186.5 79.2,197.8 73.1,182.7 59.3,191.4 56.5,175.3 41.2,180.9 41.8,164.7 25.7,166.9 29.6,151.1 13.4,150 20.5,135.4 4.9,130.9 14.9,118.1 .5,110.5 13,100 .5,89.5 14.9,81.9 4.9,69.1 20.5,64.6 13.4,50 29.6,48.9 25.7,33.1 41.8,35.3 41.2,19.1 56.5,24.7 59.3,8.6 73.1,17.3 79.2,2.2 90.9,13.5";

export function Capa() {
  return (
    <section className={s.capa} id="capa" data-secao="topo">
      <div className={s.capaTipo}>
        <h1>
          <span className={s.soLeitor}>{CAPA.leitura}</span>
          <Manchete />
        </h1>
      </div>
      <div className={s.capaFrase}>
        <p>{CAPA.frase}</p>
        <div>
          <BotaoZap className={s.lima} onde="topo" mensagem={RECADO.topo} dispensaBarra>
            <span className={s.soPc}>Falar com a Girumo no WhatsApp</span>
            <span className={s.soCel}>Falar no WhatsApp</span>
          </BotaoZap>
          <BotaoTeste className={s.branco} onde="topo" />
        </div>
      </div>
      <div className={s.capaFoto}>
        <div className={s.fone}>
          <Foto nome="capa" primeira />
        </div>
        <div className={s.estouro}>
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <polygon points={PONTAS} />
          </svg>
          <span>a partir de</span> <Preco plano="p" /> <span>por mês</span>
        </div>
      </div>
    </section>
  );
}
