import { ParadaLotou, ParadaPortas } from "./caminho-entrada";
import { ParadaMes, ParadaPedido } from "./caminho-venda";
import { ParadaPost } from "./caminho-post";
import s from "./pagina.module.css";

/** O pedido da Rosana, do anúncio de quarta ao fim do mês. */
export function Caminho() {
  return (
    <div className={s.caminho} id="caminho">
      <div className={s.haste} />
      <div className={s.miolo}>
        <p className={s.siga}>
          <span className={s.linha}>O caminho de um pedido, do anúncio ao pagamento.</span>{" "}
          <span className={s.linha}>A Rosana é uma cliente de exemplo.</span>{" "}
          <span className={s.linha}>P, M e G são os três planos da Girumo.</span>
        </p>
      </div>
      <ParadaPortas />
      <ParadaLotou />
      <ParadaPost />
      <ParadaPedido />
      <ParadaMes />
    </div>
  );
}
