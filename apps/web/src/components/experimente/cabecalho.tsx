/* eslint-disable @next/next/no-img-element -- logo em SVG, sem o que otimizar */
import { BRAND } from "@/lib/brand";
import { BotaoZap } from "./botoes";
import { k } from "./css";
import { Voo } from "./voo";
import { FAIXA, MENU } from "./textos";

export function Cabecalho() {
  return (
    <>
      <div className={k("faixa")} role="region" aria-label="Condições">
        <ul className={k("cx")}>
          <li>{FAIXA.preco}</li>
          <li>{FAIXA.origem}</li>
          <li>{FAIXA.numero}</li>
          <li>{FAIXA.cancela}</li>
        </ul>
      </div>
      <header className={k("nav")}>
        <div className={k("cx")}>
          <a className={k("marca")} href="#topo">
            <img src="/brand/girumo/svg/girumo-lockup-horizontal-volt.svg" width={152} height={27} alt={BRAND.name} />
          </a>
          <Voo />
          <nav aria-label="Seções">
            {MENU.map(([href, nome]) => (
              <a key={href} className={k("tx")} href={href}>
                {nome}
              </a>
            ))}
          </nav>
          <a className={k("tx x so-cel")} href="#planos">
            Preços
          </a>
          <a className={k("tx")} href="/login">
            Entrar
          </a>
          <BotaoZap onde="cabecalho" classe="bt preto" />
        </div>
      </header>
    </>
  );
}
