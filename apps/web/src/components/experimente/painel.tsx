/* eslint-disable @next/next/no-img-element -- telas em webp já no tamanho certo */
import { k } from "./css";
import { IMAGENS } from "./imagens";

const TELAS = [
  [IMAGENS.painelInicio, "Início do painel no celular: post saindo, 9 de 12 grupos", "O post que está saindo agora"],
  [IMAGENS.painelDisparos, "Tela de escolher os grupos que recebem o post", "Você escolhe quais grupos recebem"],
  [IMAGENS.painelCampanha, "Tela da campanha com o link, os 12 grupos e quem entrou hoje", "O link, os grupos e quem entrou hoje"],
] as const;

export function Painel() {
  return (
    <section className={k("real")} aria-labelledby="real-t" data-secao="painel">
      <div className={k("cx")}>
        <h2 id="real-t">Até aqui foi de brincadeira. O painel de verdade é este.</h2>
        <p className={k("txt")}>Nele o post também pode ser vídeo, áudio, PDF ou enquete, e sair na hora que você marcar.</p>
        <div className={k("largo")}>
          <img
            {...IMAGENS.painelPc}
            loading="lazy"
            alt="Tela Início do painel: quantas pessoas entraram e saíram hoje, o post que está saindo e o mapa dos 16 grupos, com 13 lotados"
          />
        </div>
        <div className={k("telas")} tabIndex={0} role="group" aria-label="Telas do painel no celular">
          {TELAS.map(([tela, alt, legenda]) => (
            <figure key={tela.src}>
              <img {...tela} loading="lazy" alt={alt} />
              <figcaption>{legenda}</figcaption>
            </figure>
          ))}
        </div>
        <p className={k("miudo")}>Tela de exemplo, com uma loja inventada.</p>
      </div>
    </section>
  );
}
