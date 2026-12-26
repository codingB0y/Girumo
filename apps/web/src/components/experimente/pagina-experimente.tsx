import { FirstTouchCookie } from "@/components/analytics/first-touch-cookie";
import { OutboundTracker } from "@/components/analytics/outbound-tracker";
import { Cabecalho } from "./cabecalho";
import { k } from "./css";
import { Duvidas } from "./duvidas";
import { Pagina } from "./estado";
import { Fecho } from "./fecho";
import { Lotou } from "./lotou";
import { NaMao } from "./mao";
import { Origem } from "./origem";
import { Painel } from "./painel";
import { Tamanhos } from "./planos";
import { Doca, Rodape } from "./rodape";
import { NUMEROS, PLANOS } from "./textos";
import { Topo } from "./topo";
import { Veio } from "./veio";
import { Vendeu } from "./vendeu";

/** Sem JavaScript, o que só funciona com ele some; o que é exemplo fica parado. */
const SEM_JS = [
  "[data-so-js]{display:none!important}",
  "[data-sem-js]{display:block!important}",
  "[data-previa]{pointer-events:none;outline:0!important}",
  // Sem o controle de grupos, o número e a palavra ficam na mesma linha; e a barra do celular não cobre a página.
  "[data-qtd]{display:block!important}[data-qtd] label{display:flex!important;align-items:flex-end;gap:12px}",
  "[data-acao]{position:static!important;margin-top:20px;padding:0!important;border:0!important}",
].join("");

/** A página de `/lp3`: a visitante usa o produto, de brincadeira, antes de ler. Textos e preços em `textos.ts`. */
export function PaginaExperimente() {
  return (
    <Pagina numeros={NUMEROS}>
      <noscript>
        <style>{SEM_JS}</style>
      </noscript>
      <a className={k("pula")} href="#topo">
        Ir para o conteúdo
      </a>
      <Cabecalho />
      <main>
        <Topo />
        <NaMao />
        <Lotou />
        <Vendeu />
        <Painel />
        <Veio />
        <Tamanhos planos={PLANOS} />
        <Origem />
        <Duvidas />
        <Fecho />
      </main>
      <Rodape />
      <Doca />
      <FirstTouchCookie />
      <OutboundTracker />
    </Pagina>
  );
}
