/* eslint-disable @next/next/no-img-element -- logo em SVG, sem o que otimizar */
import Link from "next/link";
import { zap } from "@/components/home/conteudo";
import { WhatsAppIcon } from "@/components/landing/icons";
import { BRAND } from "@/lib/brand";
import { LEGAL_CONTACT_EMAIL, LEGAL_ENTITY, controllerLine } from "@/lib/legal";
import { LEGAL_PAGES } from "@/lib/public-pages";
import { Cartaz } from "./cartaz";
import { Contador } from "./contador";
import s from "./encarte.module.css";
import { MESMO_PRECO, REGULAMENTO } from "./textos";

export function Contracapa() {
  return (
    <section className={s.contra} aria-labelledby="contra-t" data-secao="fecho">
      <Cartaz nome="fecho" id="contra-t" />
      <Contador
        zap={zap("")}
        aviso={MESMO_PRECO}
        botao={
          <>
            <WhatsAppIcon />
            Falar com a Girumo no WhatsApp
          </>
        }
      />
    </section>
  );
}

export function Regulamento() {
  return (
    <footer className={s.regra}>
      <h2>Regulamento</h2>
      <div className={s.colunas}>
        {REGULAMENTO.map((regra) => (
          <p key={regra}>{regra}</p>
        ))}
      </div>
      <div className={s.pe}>
        <img src="/brand/girumo/svg/girumo-lockup-horizontal-paper.svg" width={9031} height={1606} alt={BRAND.name} />
        <Link href={LEGAL_PAGES.terms}>Termos</Link>
        <Link href={LEGAL_PAGES.privacy}>Privacidade</Link>
        <a href="/login">Entrar</a>
      </div>
      <p>
        {controllerLine()}. {LEGAL_ENTITY.jurisdiction}. <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>
      </p>
    </footer>
  );
}
