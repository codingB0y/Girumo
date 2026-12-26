import { cn } from "@/lib/utils";
import { Quando } from "./caminho-quando";
import s from "./pagina.module.css";
import { Imagem, ImagemDupla, Tela } from "./tela";

export function ParadaPedido() {
  return (
    <section className={cn(s.parada, s.caiu)} data-secao="pedido">
      <div className={cn(s.miolo, s.largo)}>
        <div>
          <Quando>sexta, 9h02</Quando>
          <h2>O pedido de R$&nbsp;1.284 veio do anúncio e do grupo&nbsp;12</h2>
          <p className={s.txt}>
            É o mesmo telefone que ela deixou na sua página. Anúncio, grupo e pedido ficam na mesma ficha. No dia 18 ela voltou e
            levou mais R$&nbsp;1.910.
          </p>
          <dl className={s.linhas}>
            <div>
              <dt>Bling</dt>
              <dd>O pedido entra sozinho quando fica Atendido no Bling. No G.</dd>
            </div>
            <div>
              <dt>Yampi</dt>
              <dd>O pedido do site também, no M e no G.</dd>
            </div>
            <div>
              <dt>Sem sistema</dt>
              <dd>A vendedora anota no celular, com o número da cliente. Nos três.</dd>
            </div>
          </dl>
          <p className={s.plano}>A ficha vem no M e no G.</p>
        </div>
        <Tela>
          <ImagemDupla
            pc="fichaPc"
            cel="fichaCel"
            alt="Ficha da Rosana no painel: anúncio Vídeo da arara em 02/12, contato, grupo VIP Atacado 12, pedido de R$ 1.284 em 04/12 e de R$ 1.910 em 18/12. Exemplo."
          />
        </Tela>
      </div>
    </section>
  );
}

export function ParadaMes() {
  return (
    <section className={cn(s.parada, s.mes)} data-secao="mes">
      <div className={cn(s.miolo, s.par)}>
        <div>
          <Quando>fim do mês</Quando>
          <h2>E os outros 66 pedidos do mês?</h2>
          <p className={s.txt}>
            Anúncio, grupo, Instagram, direto. A linha “Sem origem” é o que a Girumo não conseguiu ligar a ninguém. Ela aparece
            inteira, na mesma tela.
          </p>
          <p className={s.txt}>
            A Rosana conta nas duas telas: comprou estando no grupo&nbsp;12, e quem trouxe ela foi o anúncio.
          </p>
        </div>
        <Tela>
          <Imagem
            nome="origens"
            alt="De onde vieram as vendas: pago 21%, orgânico 8%, grupo e WhatsApp 29%, direto 6% e sem origem 36%. Exemplo."
          />
        </Tela>
      </div>
      <div className={cn(s.miolo, s.volta)}>
        <div>
          <h3>E o anúncio, quanto voltou?</h3>
          <div>
            <p className={s.txt}>
              Você digita quanto gastou em cada campanha, e a Girumo mostra quanto vendeu e quanto voltou para cada R$&nbsp;1. O
              gasto do Google Ads entra sozinho.
            </p>
            <p className={s.plano}>As duas telas vêm no M e no G.</p>
          </div>
        </div>
        <Tela className={s.voltaTela}>
          <ImagemDupla
            pc="anunciosPc"
            cel="anunciosCel"
            alt="Tela de anúncios: R$ 3.900 de gasto, R$ 21.301 vendidos e R$ 5,46 para cada R$ 1. Por campanha, Conjuntos de verão voltou 7,9 vezes, Reposição da semana 5,8 e Jeans da semana 2,4. Exemplo."
          />
        </Tela>
      </div>
    </section>
  );
}
