import { cn } from "@/lib/utils";
import { PedirTeste } from "./pedir-teste";
import s from "./pagina.module.css";

export function Resposta() {
  return (
    <section className={s.resposta} data-secao="resposta">
      <div className={cn(s.miolo, s.largo)}>
        <h2>
          <span className={s.linha}>O grupo 12 vendeu R$&nbsp;12.456.</span> <span className={s.linha}>O grupo 1, R$&nbsp;3.390.</span>
        </h2>
        <div>
          <p className={s.txt}>
            A vendedora anota a venda pelo número da cliente, e a Girumo vê de qual grupo ela é. Fechou no WhatsApp dela ou no
            balcão? Vale igual.
          </p>
          <p className={s.txt}>
            Conta também quem já estava no grupo antes de você assinar. Quem comprou e não está em grupo nenhum aparece na última
            linha.
          </p>
        </div>
      </div>
      <div className={s.miolo}>
        <PedirTeste />
      </div>
    </section>
  );
}
