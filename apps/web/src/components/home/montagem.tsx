import { cn } from "@/lib/utils";
import { BotaoZap } from "./botoes";
import { folhaDaSemana } from "./semana";
import s from "./pagina.module.css";
import { Tela } from "./tela";

export function Montagem() {
  const { mes, ano, dias } = folhaDaSemana(new Date());
  return (
    <section className={s.montagem} id="montagem" data-secao="montagem">
      <div className={cn(s.miolo, s.largo)}>
        <div>
          <h2>No tamanho G, a gente monta a Girumo na sua loja em uma semana.</h2>
          <p className={s.txt}>
            O chip fica com você. É só ler um código no celular dos grupos, como no WhatsApp Web, e liberar o Bling e o Instagram.
            A semana conta a partir daí.
          </p>
          <p className={s.txt}>
            A primeira cobrança só vem depois que você conferir a lista e der o seu ok. Passou de 30 dias sem ok? Acabou, sem
            cobrança.
          </p>
          <BotaoZap onde="montagem" plano="g" mensagem="Oi, Igor. Quero que vocês montem a Girumo na minha loja. Qual é a próxima data?" />
        </div>
        <Tela className={s.folha}>
          <div className={s.barra} />
          <div className={s.folhaMes}>
            <b>{mes}</b>
            <span>{ano}</span>
          </div>
          <div className={s.dias}>
            {["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((dia) => (
              <i key={dia}>{dia}</i>
            ))}
            {dias.map(({ chave, dia, tarefa }) => (
              <span key={chave} className={tarefa ? s.liga : undefined}>
                {dia}
                {tarefa && <small>{tarefa}</small>}
              </span>
            ))}
          </div>
        </Tela>
      </div>
    </section>
  );
}
