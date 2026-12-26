import localFont from "next/font/local";
import { FirstTouchCookie } from "@/components/analytics/first-touch-cookie";
import { OutboundTracker } from "@/components/analytics/outbound-tracker";
import { cn } from "@/lib/utils";
import { Balcao } from "./balcao";
import { Barra } from "./barra";
import { Cabecalho } from "./cabecalho";
import { Capa } from "./capa";
import { Contracapa, Regulamento } from "./contracapa";
import s from "./encarte.module.css";
import { OfertasDeGrupo } from "./ofertas-grupos";
import { OfertasDeVenda } from "./ofertas-venda";
import { Faixa, Origem } from "./origem";
import { BotaoZap } from "./pecas";
import { Tamanhos } from "./tamanhos";
import { PRECO, RECADO } from "./textos";
import { Vale } from "./vale";

/** A letra de cartaz. `block`: a página inteira é medida por ela, e o arquivo tem 8 KB. Ver `src/fonts/README.md`. */
const anybody = localFont({
  src: "../../fonts/anybody/anybody-900-caixa-alta.woff2",
  weight: "900",
  style: "normal",
  declarations: [{ prop: "font-stretch", value: "50% 150%" }],
  variable: "--font-anybody",
  display: "block",
  adjustFontFallback: false,
  fallback: ["Arial Narrow", "Impact", "sans-serif"],
});

/** A página de `/lp2`: um encarte de atacado, em que cada recurso é uma oferta com a etiqueta de preço dele. Textos em `textos.ts`. */
export function PaginaEncarte() {
  return (
    <div className={cn(anybody.variable, s.pg)}>
      <Cabecalho />
      <main>
        <Capa />
        <Faixa />
        <section className={s.encarte} aria-label="Ofertas">
          <OfertasDeGrupo />
          <OfertasDeVenda />
        </section>
        <Origem />
        <Tamanhos />
        <Vale />
        <Balcao />
        <Contracapa />
      </main>
      <Regulamento />
      <Barra>
        <p>
          A partir de<b>R$&nbsp;{PRECO.p} por mês</b>
        </p>
        <BotaoZap className={s.lima} onde="barra-fixa" mensagem={RECADO.menu} />
      </Barra>
      <FirstTouchCookie />
      <OutboundTracker />
    </div>
  );
}
