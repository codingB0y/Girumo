import { cn } from "@/lib/utils";
import { BotaoZap } from "./botoes";
import { Comparacao } from "./comparacao";
import { COMPARTILHAR, RECADOS, TAMANHOS, type Letra } from "./conteudo";
import { Cordas } from "./cordas";
import s from "./pagina.module.css";

const ETIQUETA: Readonly<Record<Letra, string>> = { p: s.tamP, m: s.tamM, g: s.tamG };

/** `data-secao="planos"` é o nome que o relatório de visitas conta como "chegou ao preço". */
export function Tamanhos() {
  return (
    <section className={s.tamanhos} id="tamanhos" data-secao="planos">
      <div className={s.miolo}>
        <div className={s.secCab}>
          <h2>O que você quer que a Girumo faça?</h2>
          <p className={s.txt}>O que ainda não está pronto está mais embaixo, fora do preço.</p>
        </div>
        <div>
          <div className={s.vara} />
          <Cordas>
            {TAMANHOS.map(({ letra, nome, preco, resumo, soma, itens }) => (
              <div key={letra} className={cn(s.corda, letra === "m" && s.cordaM)}>
                <div className={cn(s.etiqueta, ETIQUETA[letra])}>
                  <div className={s.letra}>{letra.toUpperCase()}</div>
                  <div className={s.nome}>{nome}</div>
                  <div className={s.valor}>
                    R$ {preco}
                    <small>por mês</small>
                  </div>
                  <p className={s.resumo}>{resumo}</p>
                  <ul>
                    {soma && <li className={s.mais}>{soma}</li>}
                    {itens.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  {letra === "g" ? (
                    <>
                      <BotaoZap
                        onde="tamanho-g"
                        plano="g"
                        mensagem="Oi! Quero o tamanho G da Girumo, com a montagem. Como a gente começa?"
                      >
                        Falar com a Girumo
                      </BotaoZap>
                      <p className={s.condicao}>Você confere tudo, dá o ok e só depois paga.</p>
                    </>
                  ) : (
                    <>
                      <a
                        className={s.botao}
                        href={`/signup?plano=${letra}`}
                        data-outbound="signup_click"
                        data-onde={`tamanho-${letra}`}
                        data-plano={letra}
                      >
                        Testar 7 dias
                      </a>
                      <p className={s.condicao}>Pede cartão. Cobra no 8º dia. Cancelou antes, não paga.</p>
                    </>
                  )}
                </div>
              </div>
            ))}
          </Cordas>
        </div>
        <p className={s.mandar}>
          <b>Quer mostrar para alguém?</b>{" "}
          <a className={s.elo} href={COMPARTILHAR} data-outbound="share_click" data-onde="tamanhos">
            Mandar no WhatsApp
          </a>
          , com o preço e o resumo já escritos.
        </p>
        <ul className={s.recados}>
          {RECADOS.map(({ titulo, texto }) => (
            <li key={titulo}>
              <b>{titulo}</b>
              {texto}
            </li>
          ))}
        </ul>
        <Comparacao />
      </div>
    </section>
  );
}
