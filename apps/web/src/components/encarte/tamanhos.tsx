import type { Letra } from "@/components/home/conteudo";
import { cn } from "@/lib/utils";
import { Cartaz, Linha } from "./cartaz";
import s from "./encarte.module.css";
import { BotaoTeste, BotaoZap, Preco } from "./pecas";
import { PRECO, RECADO, SACOLAS, TAMANHOS_AVISO } from "./textos";

const PLANO: Readonly<Record<Letra, string>> = { p: s.planoP, m: s.planoM, g: s.planoG };
/** A letra na sacola, em % da largura da frente dela. */
const ALTURA_DA_LETRA = 62;

function Sacola({ letra }: { letra: Letra }) {
  return (
    <div className={s.sacola}>
      <svg viewBox="0 0 300 486" aria-hidden="true">
        <path d="M121 96V56c0-60 92-60 92 0v40" fill="none" stroke="var(--volt)" strokeWidth="8" opacity=".45" />
        <path fill="var(--cor)" d="M0 90h300v396H0z" />
        <path fill="var(--volt)" opacity=".17" d="M254 90h46v396h-46z" />
        <path fill="var(--volt)" opacity=".15" d="m254 486 23-46 23 46z" />
        <path fill="#fff" opacity=".24" d="M0 90h254v22H0z" />
        <path d="M81 128V70c0-62 92-62 92 0v58" fill="none" stroke="var(--volt)" strokeWidth="8" />
        <circle cx="81" cy="129" r="8" fill="var(--volt)" />
        <circle cx="173" cy="129" r="8" fill="var(--volt)" />
      </svg>
      <div className={s.rosto}>
        <Linha texto={letra.toUpperCase()} altura={ALTURA_DA_LETRA} />
        <p>
          <Preco plano={letra} />
        </p>
        <p className={s.porMes}>por mês</p>
      </div>
    </div>
  );
}

/** `data-secao="planos"` é o nome que o relatório de visitas conta como "chegou ao preço". */
export function Tamanhos() {
  return (
    <section id="tamanhos" data-secao="planos">
      <div className={s.topoDosTamanhos}>
        <Cartaz nome="tamanhos" />
        <p>{TAMANHOS_AVISO}</p>
      </div>
      <ol className={s.planos}>
        {SACOLAS.map(({ letra, nome, soma, itens }) => (
          <li key={letra} className={cn(s.plano, PLANO[letra])}>
            <Sacola letra={letra} />
            <div className={s.chao}>
              <h3>
                <i aria-hidden="true">{letra.toUpperCase()}</i>
                {nome} <span>R$&nbsp;{PRECO[letra]} por mês</span>
              </h3>
              <ul>
                {soma && <li className={s.soma}>{soma}</li>}
                {itens.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              {letra === "g" ? (
                <BotaoZap className={s.lima} onde="tamanho-g" plano="g" mensagem={RECADO.g} />
              ) : (
                <BotaoTeste className={s.lima} onde={`tamanho-${letra}`} plano={letra} />
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
