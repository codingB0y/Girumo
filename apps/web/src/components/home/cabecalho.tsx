/* eslint-disable @next/next/no-img-element -- logo em SVG, sem o que otimizar */
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { BotaoZap } from "./botoes";
import { ENDERECO } from "./conteudo";
import s from "./pagina.module.css";

export function Cabecalho() {
  return (
    <div className={s.topoFixo}>
      <header className={cn(s.miolo, s.topo)}>
        <Link href={ENDERECO}>
          <img className={s.logo} src="/brand/girumo/svg/girumo-lockup-horizontal-volt.svg" alt={BRAND.name} width={9031} height={1606} />
        </Link>
        <nav aria-label="Principal">
          <a href="#caminho">O caminho do pedido</a>
          <a href="#tamanhos" data-outbound="price_click" data-onde="menu">
            Tamanhos e preço
          </a>
          <a href="#romaneio">Tudo o que vem</a>
          <a href="#duvidas">Dúvidas</a>
        </nav>
        <div className={s.fim}>
          <a href="/login">Entrar</a>
          <BotaoZap
            className={s.pequeno}
            icone={false}
            onde="menu"
            mensagem="Oi! Vim pela página da Girumo e quero tirar uma dúvida."
          >
            WhatsApp
          </BotaoZap>
        </div>
      </header>
    </div>
  );
}
