"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { reais } from "@/components/home/reais";
import { CLIENTES, mil, nomeDaLoja } from "./contas";
import { k } from "./css";
import { comoRolar, parado, pequena, useEstado } from "./estado";
import { Ic, MarcaG } from "./icones";

/** A vendedora anota pelo número da cliente, e a venda soma no grupo dela. */
export function Vendeu() {
  const { estado, faz } = useEstado();
  const { vendas, loja } = estado;
  const [cliente, escolhe] = useState(0);
  const [quanto, escreve] = useState(mil(4300));
  const campo = useRef<HTMLInputElement>(null);
  const quadro = useRef<HTMLDivElement>(null);
  const espera = useRef(0);
  useEffect(() => () => window.clearTimeout(espera.current), []);

  const ordem = [...vendas.grupos].sort((a, b) => b.v - a.v);
  const maior = ordem[0].v;

  function anota(evento: FormEvent) {
    evento.preventDefault();
    const valor = Number(quanto.replace(/\D/g, ""));
    if (!valor) {
      campo.current?.focus();
      return;
    }
    faz({ tipo: "comprou", cliente, valor });
    const soma = () => faz({ tipo: "soma", cliente, valor });
    if (!pequena()) return soma();
    // No celular o quadro fica embaixo: rola até ele e só então a barra sobe.
    (document.activeElement as HTMLElement | null)?.blur();
    quadro.current?.scrollIntoView({ behavior: comoRolar(), block: "start" });
    window.clearTimeout(espera.current);
    espera.current = window.setTimeout(soma, parado() ? 0 : 520);
  }

  return (
    <section className={k("vendeu")} id="vendeu" aria-labelledby="vendeu-t" data-secao="vendeu">
      <div className={k("cx vendeu-g")}>
        <div className={k("cab")}>
          <h2 id="vendeu-t">Quem vendeu mais?</h2>
          <p className={k("txt")}>
            A vendedora anota a venda pelo número da cliente. A Girumo vê de qual grupo ela é e soma lá. Vale para venda no WhatsApp e no
            balcão.
          </p>
        </div>
        <form className={k("anota")} onSubmit={anota} noValidate>
          <div className={k("tp escuro")}>
            <MarcaG />
            <b className={k("tp-nome")}>{nomeDaLoja(loja)}</b>
            <i className={k("luz")} />
            <Ic i="sino" />
          </div>
          <h3>Registrar venda</h3>
          <div className={k("quem")} role="radiogroup" aria-labelledby="quem-r" data-previa="">
            <span className={k("rot")} id="quem-r">
              Quem comprou?
            </span>
            <div>
              {CLIENTES.map(({ nome, final }, i) => (
                <label key={nome} className={k("cli")}>
                  <input
                    type="radio"
                    name="cliente"
                    value={i}
                    checked={cliente === i}
                    onChange={() => {
                      escolhe(i);
                      escreve(mil(vendas.clientes[i].v));
                    }}
                  />
                  <span>
                    <b>{nome}</b>
                    <small>WhatsApp final {final}</small>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <div className={k("valor")} data-previa="">
            <label className={k("rot")} htmlFor="quanto">
              Quanto?
            </label>
            <div className={k("rs")}>
              R$
              <input
                id="quanto"
                ref={campo}
                inputMode="numeric"
                maxLength={6}
                autoComplete="off"
                value={quanto}
                onChange={(e) => {
                  const digitos = e.target.value.replace(/\D/g, "").slice(0, 5);
                  escreve(digitos ? mil(Number(digitos)) : "");
                }}
              />
            </div>
            <button className={k("bt preto")} type="submit" data-so-js="">
              Anotar venda
            </button>
          </div>
          <div className={k("abas")} aria-hidden="true">
            <span>
              <Ic i="sol" />
              Início
            </span>
            <span>
              <Ic i="gente" />
              Grupos
            </span>
            <b className={k("tag")}>
              <span>Postar</span>
            </b>
            <span>
              <Ic i="contato" />
              Contatos
            </span>
            <span className={k("aqui")}>
              <Ic i="lista" />
              Mais
            </span>
          </div>
        </form>
        <div className={k("barras")} ref={quadro}>
          <h3>Quanto cada grupo vendeu</h3>
          <p className={k("achou", vendas.achou && "foi")} role="status" data-so-js="">
            {vendas.achou || "Anote uma venda e veja o grupo dela subir."}
          </p>
          <ol style={{ "--k": vendas.grupos.length } as CSSProperties}>
            {vendas.grupos.map((x) => (
              <li key={x.g} className={k(x.g === vendas.subiu && "foi")} style={{ "--r": ordem.indexOf(x) } as CSSProperties}>
                <div className={k("li")}>
                  <span>
                    <em>{nomeDaLoja(loja)}</em>
                    <i>VIP {x.g}</i>
                  </span>
                  <b>{reais(x.v)}</b>
                </div>
                <div className={k("tr")}>
                  <i style={{ "--v": x.v / maior } as CSSProperties} />
                </div>
              </li>
            ))}
          </ol>
          <p className={k("fora")}>
            <span>Fora dos grupos</span>
            <span>{reais(43041)}</span>
          </p>
          <p className={k("miudo")}>Valores de exemplo, de um mês. Conta também quem já estava no grupo antes da Girumo.</p>
        </div>
      </div>
    </section>
  );
}
