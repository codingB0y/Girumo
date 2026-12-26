import { COMPARACAO, TAMANHOS } from "./conteudo";
import s from "./pagina.module.css";

function Celula({ valor }: { valor: boolean | string }) {
  if (valor === true) {
    return (
      <td>
        <svg
          className={s.ok}
          viewBox="0 0 24 24"
          fill="none"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          role="img"
          aria-label="Incluído"
        >
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </td>
    );
  }
  if (valor === false) {
    return (
      <td className={s.naoVem}>
        <span className={s.soLeitor}>Não vem</span>–
      </td>
    );
  }
  return <td>{valor}</td>;
}

export function Comparacao() {
  return (
    <div className={s.compara}>
      <h3>O que muda de um para o outro</h3>
      <table>
        <colgroup>
          <col />
          {TAMANHOS.map(({ letra }) => (
            <col key={letra} className={s.colTam} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <td />
            {TAMANHOS.map(({ letra, preco }) => (
              <th key={letra} scope="col">
                {letra.toUpperCase()}
                <small>R$ {preco}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {COMPARACAO.map(({ item, p, m, g }) => (
            <tr key={item}>
              <th scope="row">{item}</th>
              <Celula valor={p} />
              <Celula valor={m} />
              <Celula valor={g} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
