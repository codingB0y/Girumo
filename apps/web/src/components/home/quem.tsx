import { ImagemDupla } from "./tela";
import s from "./pagina.module.css";

export function Quem() {
  return (
    <section className={s.quem} id="quem" data-secao="quem">
      <ImagemDupla pc="maosPc" cel="maosCel" alt="Mãos de clientes escolhendo roupa infantil na arara" />
      <div className={s.miolo}>
        <div className={s.cartao}>
          <h2>A gente já postou novidade em 50 grupos na mão.</h2>
          <p className={s.txt}>
            A Girumo nasceu dentro de um atacado de roupa infantil na região da 44, em Goiânia. Quem responde o WhatsApp é o Igor,
            um dos donos.
          </p>
        </div>
      </div>
    </section>
  );
}
