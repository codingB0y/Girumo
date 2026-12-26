import { ROMANEIO, ROMANEIO_DE, TOTAL_DO_ROMANEIO, quantosVem } from "./conteudo";
import s from "./pagina.module.css";

/** A lista inteira do que está no ar. No celular nasce fechada (ver `RecolherNoCelular`). */
export function Romaneio() {
  return (
    <section className={s.romaneio} id="romaneio" data-secao="romaneio">
      <div className={s.miolo}>
        <details className={s.papel} open data-recolhe>
          <summary className={s.papelCab}>
            <h2>Romaneio</h2>
            <span>
              <i>
                {ROMANEIO_DE}
                <br />
              </i>
              {TOTAL_DO_ROMANEIO} itens, 3 tamanhos
            </span>
          </summary>
          <p className={s.papelTexto}>
            Tudo o que está no ar, item por item. Sem letra, vem nos três tamanhos. “Novo” entrou em dezembro. Campanha é um
            conjunto de grupos com o mesmo link.
          </p>
          <div className={s.itens}>
            {ROMANEIO.map((grupo) => (
              <details key={grupo.nome} open data-recolhe>
                <summary>
                  <span>
                    {grupo.nome}
                    <small>{quantosVem(grupo)}</small>
                  </span>
                </summary>
                <ul>
                  {grupo.itens.map(({ texto, em, novo }) => (
                    <li key={texto}>
                      <span>
                        {texto}
                        {novo && <em>novo</em>}
                      </span>
                      {em && (
                        <span className={s.soEm}>
                          {em === "instagram" ? (
                            <>
                              <i>G</i> ou à parte
                            </>
                          ) : (
                            em.map((letra) => <i key={letra}>{letra.toUpperCase()}</i>)
                          )}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </details>
      </div>
    </section>
  );
}
