/* eslint-disable @next/next/no-img-element -- logo em SVG, sem o que otimizar */
import { BRAND } from "@/lib/brand";
import { LEGAL_CONTACT_EMAIL, LEGAL_ENTITY, controllerLine } from "@/lib/legal";
import { LEGAL_PAGES } from "@/lib/public-pages";
import { BotaoTeste, BotaoZap } from "./botoes";
import { k } from "./css";

export function Rodape() {
  return (
    <footer className={k("roda escuro")}>
      <div className={k("cx g")}>
        <div>
          <img src="/brand/girumo/svg/girumo-lockup-horizontal-paper.svg" width={169} height={30} alt={BRAND.name} />
          <p>Posta nos seus grupos de WhatsApp e mostra quanto cada um vendeu.</p>
        </div>
        <ul>
          <li><a href="#planos">Preços</a></li>
          <li><a href="#duvidas">Dúvidas</a></li>
          <li><a href={LEGAL_PAGES.terms}>Termos</a></li>
          <li><a href={LEGAL_PAGES.privacy}>Privacidade</a></li>
          <li><a href="/login">Entrar</a></li>
        </ul>
        <p className={k("legal")}>
          <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>
          <br />
          {controllerLine()}
          <br />
          {LEGAL_ENTITY.jurisdiction}
        </p>
      </div>
    </footer>
  );
}

/** A barra presa embaixo, no celular. */
export function Doca() {
  return (
    <div className={k("doca")} role="region" aria-label="Atalhos">
      <BotaoZap onde="barra" classe="bt lima" />
      <BotaoTeste onde="barra" classe="bt linha" />
    </div>
  );
}
