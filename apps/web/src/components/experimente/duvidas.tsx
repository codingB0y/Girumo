import { k } from "./css";
import { DUVIDAS_DA_PAGINA } from "./textos";

export function Duvidas() {
  return (
    <section className={k("duv")} id="duvidas" aria-labelledby="duv-t" data-secao="duvidas">
      <div className={k("cx")}>
        <h2 id="duv-t">Dúvidas</h2>
        <div className={k("g")}>
          {DUVIDAS_DA_PAGINA.map((coluna, c) => (
            <div key={c}>
              {coluna.map(({ chave, pergunta, resposta }, i) => (
                <details key={chave} data-duvida={chave} open={c === 0 && i === 0}>
                  <summary>{pergunta}</summary>
                  <p>{resposta}</p>
                </details>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
