/* eslint-disable @next/next/no-img-element -- logo em SVG, sem o que otimizar */
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { LEGAL_CONTACT_EMAIL, LEGAL_ENTITY, controllerLine } from "@/lib/legal";
import { LEGAL_PAGES } from "@/lib/public-pages";
import { cn } from "@/lib/utils";
import { BotaoZap } from "./botoes";
import s from "./pagina.module.css";

export function Fecho() {
  return (
    <section className={s.fecho} data-secao="fecho">
      <div className={cn(s.miolo, s.largo)}>
        <h2>E os seus grupos, quanto venderam este mês?</h2>
        <div>
          <p>
            Conta para o Igor quantos grupos você tem e como a venda fecha hoje. Ele te diz qual tamanho serve, ou se não serve.
          </p>
          <BotaoZap
            onde="fecho"
            mensagem="Oi, Igor. Li a página da Girumo até o fim. Tenho ___ grupos, e hoje a venda fecha por ___."
          />
        </div>
      </div>
    </section>
  );
}

export function Rodape() {
  return (
    <footer className={s.rodape}>
      <div className={s.miolo}>
        <img src="/brand/girumo/svg/girumo-lockup-horizontal-paper.svg" alt={BRAND.name} width={9031} height={1606} />
        <nav aria-label="Rodapé">
          <a href="#tamanhos">Tamanhos e preço</a>
          <a href="#romaneio">Romaneio</a>
          <Link href={LEGAL_PAGES.terms}>Termos</Link>
          <Link href={LEGAL_PAGES.privacy}>Privacidade</Link>
          <Link href="/login">Entrar</Link>
        </nav>
        <p>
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
