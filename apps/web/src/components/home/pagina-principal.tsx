import { FirstTouchCookie } from "@/components/analytics/first-touch-cookie";
import { OutboundTracker } from "@/components/analytics/outbound-tracker";
import { BarraFixa } from "./barra-fixa";
import { Cabecalho } from "./cabecalho";
import { Caminho } from "./caminho";
import { Costura } from "./costura";
import { Duvidas } from "./duvidas";
import { Fecho, Rodape } from "./fecho";
import { Montagem } from "./montagem";
import s from "./pagina.module.css";
import { Quem } from "./quem";
import { RecolherNoCelular } from "./recolher-no-celular";
import { Resposta } from "./resposta";
import { Romaneio } from "./romaneio";
import { Site } from "./site";
import { Tamanhos } from "./tamanhos";
import { Topo } from "./topo";

/** A página de `/lp2`: o caminho de um pedido, do anúncio ao pagamento, e os três tamanhos. Textos e preços em `conteudo.ts`. */
export function PaginaPrincipal() {
  return (
    <div className={s.pg}>
      <Cabecalho />
      <main>
        <Topo />
        <Resposta />
        <Quem />
        <Caminho />
        <Site />
        <Montagem />
        <Tamanhos />
        <Romaneio />
        <Duvidas />
        <Costura />
        <Fecho />
      </main>
      <Rodape />
      <BarraFixa />
      <RecolherNoCelular />
      <FirstTouchCookie />
      <OutboundTracker />
    </div>
  );
}
