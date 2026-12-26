"use client";

import type { Letra } from "@/components/home/conteudo";
import { reais } from "@/components/home/reais";
import { BotaoTeste, BotaoZap } from "./botoes";
import { notaDoTeste, recomendacao, type Chaves } from "./contas";
import { k } from "./css";
import { useEstado } from "./estado";

export interface Plano {
  letra: Letra;
  nome: string;
  itens: readonly string[];
}

const PERGUNTAS: readonly [keyof Chaves, string, string][] = [
  ["anuncio", "faz-anuncio", "Faço anúncio"],
  ["insta", "quer-insta", "Quero que quem comenta no Instagram receba o link do grupo"],
  ["bling", "usa-bling", "Uso o Bling"],
  ["monta", "quer-montado", "Quero que a Girumo monte"],
];

/** As quatro chaves dizem qual tamanho serve. */
export function Tamanhos({ planos }: { planos: readonly Plano[] }) {
  const { estado, faz, numeros } = useEstado();
  const { preco, espaco } = numeros;
  const diz = recomendacao(estado, estado.grupos, numeros);

  return (
    <section className={k("tam")} id="planos" aria-labelledby="tam-t" data-secao="planos">
      <div className={k("cx")}>
        <div className={k("tam-c")}>
          <h2 id="tam-t">Qual é o seu tamanho?</h2>
          <div className={k("chaves")} data-so-js="">
            {PERGUNTAS.map(([qual, id, rotulo]) => (
              <label key={qual} className={k("chave")} htmlFor={id}>
                {rotulo}
                <input
                  id={id}
                  type="checkbox"
                  role="switch"
                  checked={estado[qual]}
                  onChange={(e) => faz({ tipo: "chave", qual, ligada: e.target.checked })}
                />
              </label>
            ))}
          </div>
          <div className={k("diz")} role="status">
            <p className={k("seu")}>{diz.frase}</p>
            <p className={k("txt")} hidden={!diz.instagram}>
              {diz.instagram}
            </p>
          </div>
        </div>
        <div className={k("planos")}>
          {planos.map(({ letra, nome, itens }) => {
            const meu = diz.tamanho === letra;
            const comInstagram = meu && Boolean(diz.comInstagram);
            return (
              <article key={letra} className={k("pl", meu && "meu")}>
                <div className={k("alto")}>
                  <b className={k("letra")}>{letra.toUpperCase()}</b>
                  <p className={k("preco")}>
                    {reais(preco[letra])}
                    <small>por mês</small>
                  </p>
                </div>
                <h3>{nome}</h3>
                {letra !== "g" && (
                  <p className={k("com")} hidden={!comInstagram}>
                    {comInstagram && diz.comInstagram}
                  </p>
                )}
                <ul>
                  {itens.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                {letra === "g" ? (
                  <>
                    <BotaoZap onde="tamanho-g" classe="bt linha" plano="g" />
                    <p className={k("miudo")}>A primeira cobrança vem depois do seu ok.</p>
                  </>
                ) : (
                  <>
                    <BotaoTeste onde={`tamanho-${letra}`} classe="bt linha" plano={letra} />
                    <p className={k("miudo")}>{notaDoTeste(comInstagram, numeros.diaDaCobranca)}</p>
                  </>
                )}
              </article>
            );
          })}
        </div>
        <div className={k("regras")}>
          <p>
            <b>O preço não sobe com o número de grupos</b> nem de pessoas neles. O espaço para fotos e vídeos é de {espaco.p}&nbsp;GB no
            P, {espaco.m}&nbsp;GB no M e {espaco.g}&nbsp;GB no G. Cancela no painel, em Configurações, Plano, sem falar com ninguém.
            Ainda não tem Pix.
          </p>
          <p>
            <b>Instagram no P ou no M:</b> mais {reais(numeros.instagramMes)} por mês e {reais(numeros.instagramMontar)} para montar, uma
            vez só. Cobra na hora, fora do teste. Entre o P e o M, você troca no painel.
          </p>
        </div>
      </div>
    </section>
  );
}
