import { cn } from "@/lib/utils";
import { BotaoZap } from "./botoes";
import { TAMANHOS, reais } from "./conteudo";
import s from "./pagina.module.css";
import { Imagem, ImagemDupla, Tela } from "./tela";

export function Topo() {
  return (
    <section data-secao="topo">
      <div className={cn(s.miolo, s.abre)}>
        <h1>
          <span>Encheu o grupo.</span> <span>Vendeu quanto?</span>
        </h1>
        <div>
          <p className={s.lide}>
            Você escreve a novidade uma vez, a Girumo posta nos seus grupos de WhatsApp, um por um, e mostra quanto cada um
            vendeu.
          </p>
          <div className={s.acoes} data-acoes-do-topo>
            <BotaoZap
              onde="topo"
              mensagem="Oi, Igor. Vi a página da Girumo. Tenho grupos de WhatsApp e quero saber como fica na minha loja."
            />
          </div>
          <p className={s.preco}>
            <b>A partir de {reais(TAMANHOS[0].preco)} por mês, com quantos grupos você tiver.</b> O Igor é um dos donos. Para
            cancelar, é no painel, sem falar com ninguém.
          </p>
        </div>
      </div>
      <div className={s.varal}>
        <div className={s.miolo}>
          <Tela className={s.pendura}>
            <ImagemDupla
              pc="vendasPc"
              cel="vendasCel"
              noTopo
              alt="Tela da Girumo com quanto cada grupo vendeu no mês: VIP Atacado 12 em primeiro, com R$ 12.456, VIP Atacado 1 em oitavo, com R$ 3.390, e no pé R$ 43.041 de quem comprou e não está em grupo. Números de exemplo."
            />
          </Tela>
          <Tela className={cn(s.pendura, s.soPc)}>
            <Imagem nome="postRecorte" alt="Post da reposição saindo de grupo em grupo: 9 de 12 entregues. Exemplo." />
          </Tela>
        </div>
      </div>
    </section>
  );
}
