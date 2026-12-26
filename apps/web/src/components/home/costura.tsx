import { cn } from "@/lib/utils";
import { BotaoZap } from "./botoes";
import { COSTURA } from "./conteudo";
import s from "./pagina.module.css";
import { Imagem, Tela } from "./tela";

export function Costura() {
  return (
    <section className={s.costura} id="costura" data-secao="costura">
      <div className={cn(s.miolo, s.par)}>
        <div>
          <h2>Ainda na costura</h2>
          <p className={s.txt}>
            Isto não está pronto e não está no preço. Pode mudar ou não sair, então não assine por causa disto.
          </p>
          <ul className={s.fila}>
            {COSTURA.map(({ titulo, texto }) => (
              <li key={titulo}>
                <h3>{titulo}</h3>
                <p>{texto}</p>
              </li>
            ))}
          </ul>
          <div className={s.pedido}>
            <h3>Qual destas você queria primeiro?</h3>
            <p>
              Conta para o Igor. Não custa nada e não obriga a nada. Quando for a hora de testar com uma loja, ele chama quem
              pediu.
            </p>
            <BotaoZap
              className={s.vazado}
              icone={false}
              onde="costura"
              mensagem="Oi, Igor. Das que ainda estão na costura, a que eu queria primeiro é: "
            >
              Contar para o Igor no WhatsApp
            </BotaoZap>
          </div>
        </div>
        <Tela className={s.soPc} legenda="A página do pedido, que já existe.">
          <Imagem
            nome="rastreio"
            alt="Página de rastreio da Loja Exemplo: pedido 1541 a caminho, com as datas de confirmado, em separação e enviado"
          />
        </Tela>
      </div>
    </section>
  );
}
