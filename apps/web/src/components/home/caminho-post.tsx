import { cn } from "@/lib/utils";
import { zap } from "./conteudo";
import { Quando } from "./caminho-quando";
import { PostSaindo } from "./post-saindo";
import s from "./pagina.module.css";

export function ParadaPost() {
  return (
    <section className={cn(s.parada, s.post)} data-secao="post">
      <div className={cn(s.miolo, s.par)}>
        <div className={s.texto}>
          <div>
            <Quando>quinta, 14h35</Quando>
            <h2>A mesma novidade em 12&nbsp;grupos, sem copiar e colar</h2>
            <p className={s.txt}>Foto, vídeo, PDF ou enquete. Na hora ou na agenda, com o seu número de sempre.</p>
          </div>
          <dl className={s.linhas}>
            <div>
              <dt>Agenda</dt>
              <dd>Programe a semana na segunda. O que repete todo dia ou toda semana, você cadastra uma vez.</dd>
            </div>
            <div className={s.soPc}>
              <dt>Roteiro pronto</dt>
              <dd>Evento de 2 dias e live. Texto e horário já vêm. Você troca a foto e o preço.</dd>
            </div>
            <div>
              <dt>Vendedora</dt>
              <dd>
                Entra com o acesso dela: anota venda e vê só o que ela vendeu. Se você liberar, posta também. A sua lista de
                clientes não aparece.
              </dd>
            </div>
            <div className={s.soPc}>
              <dt>Depois do post</dt>
              <dd>Mostra quantas pessoas saíram depois de cada post, para você saber qual espanta.</dd>
            </div>
            <div>
              <dt>Meu número pode cair?</dt>
              <dd>
                Pode. Já aconteceu com número ligado aqui. Por isso ela vai devagar: até 2 posts por grupo por dia, com 2 horas
                entre um e outro.
              </dd>
            </div>
            <div>
              <dt>E se eu posto 15 peças por dia?</dt>
              <dd>
                Você junta as 15 num PDF, com cor, tamanho e preço, e ele conta como um post só. Na loja em que a gente mediu,
                com 3 posts ou mais no dia saiu mais gente do grupo.{" "}
                <a
                  className={s.elo}
                  href={zap("Oi, Igor. Hoje eu posto umas ___ peças por dia em ___ grupos. Como fica na Girumo?")}
                  data-outbound="whatsapp_click"
                  data-onde="rotina"
                >
                  Ver com o Igor como fica na sua rotina
                </a>
              </dd>
            </div>
          </dl>
        </div>
        <PostSaindo />
      </div>
    </section>
  );
}
