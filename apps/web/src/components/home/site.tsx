import type { NomeDaImagem } from "./imagens";
import s from "./pagina.module.css";
import { Imagem, Tela } from "./tela";

const MODELOS: readonly { nome: string; imagem: NomeDaImagem }[] = [
  { nome: "Atendimento", imagem: "modeloAtendimento" },
  { nome: "Produto", imagem: "modeloProduto" },
  { nome: "Página inicial", imagem: "modeloInicio" },
  { nome: "Oferta", imagem: "modeloOferta" },
  { nome: "Quiz", imagem: "modeloQuiz" },
];

export function Site() {
  return (
    <section className={s.site} id="site" data-secao="site">
      <div className={s.miolo}>
        <div className={s.par}>
          <div>
            <h2>O chat separa quem quer revender de quem quer uma peça</h2>
            <p className={s.txt}>
              Quem toca no WhatsApp da página inicial ou do atendimento responde antes: tem loja? Que idade vende? Quanto separou
              para o primeiro pedido? A vendedora já recebe tudo respondido. As perguntas são suas.
            </p>
            <p className={s.txt}>
              No painel você vê quantas foram para a vendedora, quantas não eram para ela e quantas largaram no meio.
            </p>
            <p className={s.plano}>No M e no G.</p>
          </div>
          <Tela>
            <Imagem
              nome="chat"
              alt="Chat do site da Loja Exemplo perguntando que idade vende, quanto separou para o primeiro pedido e quem decide a compra"
            />
          </Tela>
        </div>
        <div className={s.arara}>
          <h3>E o site já vem pronto, em 11 modelos</h3>
          <p>
            Loja, produto, catálogo, quiz, oferta com o pagamento da sua Yampi, grupo VIP. Troque foto, cor e texto e publique.
          </p>
          <ul className={s.paginas} tabIndex={0} aria-label="Cinco dos onze modelos">
            {MODELOS.map(({ nome, imagem }) => (
              <li key={imagem}>
                <Imagem nome={imagem} alt={`Modelo de página: ${nome}`} />
                {nome}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
