import { k } from "./css";
import { IMAGENS } from "./imagens";

export function Origem() {
  return (
    <section className={k("orig")} aria-labelledby="orig-t" data-secao="origem">
      <div className={k("bloco")}>
        <h2 id="orig-t">A gente já postou novidade em 50 grupos na mão.</h2>
        <p>A Girumo nasceu dentro de um atacado de roupa infantil na região da 44, em Goiânia.</p>
      </div>
      <picture>
        <source media="(min-width:700px)" srcSet={IMAGENS.atacadoPc.src} width={IMAGENS.atacadoPc.width} height={IMAGENS.atacadoPc.height} />
        <img {...IMAGENS.atacadoCel} loading="lazy" alt="Atacado de roupa infantil cheio, com clientes escolhendo peças e enchendo os carrinhos" />
      </picture>
    </section>
  );
}
