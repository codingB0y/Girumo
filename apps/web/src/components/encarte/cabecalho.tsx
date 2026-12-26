/* eslint-disable @next/next/no-img-element -- logo em SVG, sem o que otimizar */
import { BRAND } from "@/lib/brand";
import s from "./encarte.module.css";
import { Menu } from "./menu";
import { BotaoZap } from "./pecas";
import { RECADO } from "./textos";

/** `/login` mora no host do painel: com `<Link>`, o Next buscaria a página antes do toque, e a CSP barra essa troca de host. */
function Links({ tamanhos }: { tamanhos: string }) {
  return (
    <>
      <a href="#ofertas">Ofertas</a>
      <a href="#tamanhos" data-outbound="price_click" data-onde="menu">
        {tamanhos}
      </a>
      <a href="#duvidas">Dúvidas</a>
      <a href="/login">Entrar</a>
    </>
  );
}

export function Cabecalho() {
  return (
    <header className={s.cabeca}>
      <a className={s.logo} href="#capa">
        <img src="/brand/girumo/svg/girumo-lockup-horizontal-volt.svg" width={9031} height={1606} alt={`${BRAND.name}, início`} />
      </a>
      <p className={s.edicao}>
        Região da 44<span>, Goiânia</span>
      </p>
      <nav aria-label="Principal">
        <Links tamanhos="Tamanhos" />
      </nav>
      <Menu className={s.menu}>
        <nav aria-label="Menu">
          <Links tamanhos="Tamanhos e preços" />
        </nav>
      </Menu>
      <BotaoZap onde="menu" mensagem={RECADO.menu} />
    </header>
  );
}
