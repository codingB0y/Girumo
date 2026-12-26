"use client";

import { useEffect, useRef, type CSSProperties, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { BotaoZap } from "./botoes";
import { Celular } from "./celular";
import { deVerdade, plural, textoDoResultado } from "./contas";
import { k } from "./css";
import { agoraEmSegundos, comoRolar, parado, pequena, useEstado } from "./estado";
import { Fluxo } from "./fluxo";

/** O topo: a visitante escreve o nome, escolhe quantos grupos tem e vê o post sair. Nada é postado. */
export function Topo() {
  const { estado, faz, visto, numeros } = useEstado();
  const { fase, feitos, grupos, loja, minutos } = estado;
  const [menor, maior] = numeros.limites.grupos;
  const fone = useRef<HTMLDivElement>(null);
  const resultado = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const saiu = fase === "saiu";
  const texto = textoDoResultado(grupos, minutos);

  const rolaParaOCelular = () => {
    if (!fone.current) return;
    window.scrollTo({ top: window.scrollY + fone.current.getBoundingClientRect().top - 58, behavior: comoRolar() });
  };

  useEffect(() => {
    if (!saiu) return;
    if (pequena() && visto) resultado.current?.scrollIntoView({ behavior: comoRolar(), block: "center" });
    resultado.current?.focus({ preventScroll: true });
    // Só no instante em que a simulação termina.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saiu]);

  function postar(evento: FormEvent) {
    evento.preventDefault();
    if (fase === "postando") return;
    if (pequena()) rolaParaOCelular();
    faz({ tipo: "postar", agora: agoraEmSegundos(), parado: parado() });
  }

  function deNovo() {
    flushSync(() => faz({ tipo: "escrever", agora: agoraEmSegundos() }));
    if (pequena()) rolaParaOCelular();
    botao.current?.focus({ preventScroll: true });
  }

  return (
    <section className={k("topo")} id="topo" aria-labelledby="topo-t" data-secao="topo">
      <div className={k("cx topo-g")}>
        <div className={k("topo-t")}>
          <h1 id="topo-t">
            Escreva um post. <br />
            Veja ele sair em todos <br />
            os seus grupos.
          </h1>
          <p className={k("sub")}>
            A Girumo posta pelo seu número, nos seus grupos de WhatsApp.<span data-so-js=""> Teste com o nome da sua loja.</span>
          </p>
        </div>
        <div className={k("fundo")} aria-hidden="true" data-so-js="">
          <Fluxo />
        </div>

        <div className={k("topo-f")}>
          <Celular ref={fone} />
        </div>

        <form className={k("topo-c")} onSubmit={postar} noValidate>
          <div className={k("campo-loja")} data-so-js="">
            <label htmlFor="loja">Nome da sua loja</label>
            <input
              id="loja"
              type="text"
              maxLength={32}
              autoComplete="off"
              spellCheck={false}
              placeholder="Escreva aqui"
              value={loja}
              onChange={(e) => faz({ tipo: "loja", valor: e.target.value, agora: agoraEmSegundos() })}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                e.currentTarget.blur();
              }}
            />
          </div>
          <div className={k("qtd")} hidden={saiu} data-qtd="">
            <label htmlFor="grupos">
              <b className={k("num")}>{grupos}</b> <span>grupos</span>
            </label>
            <input
              className={k("puxa")}
              id="grupos"
              type="range"
              min={menor}
              max={maior}
              value={grupos}
              aria-label="Quantos grupos você tem"
              aria-valuetext={`${grupos} grupos`}
              style={{ "--v": (grupos - menor) / (maior - menor) } as CSSProperties}
              onChange={(e) => faz({ tipo: "grupos", valor: Number(e.target.value), agora: agoraEmSegundos() })}
              data-so-js=""
            />
          </div>
          <div className={k("res")} ref={resultado} tabIndex={-1} hidden={!saiu}>
            <p className={k("res-n")}>
              <b className={k("num")}>{deVerdade(grupos)}</b> <span>minutos, de verdade</span>
            </p>
            <p className={k("res-t")}>
              <b>{texto.destaque}</b>
              {texto.resto}
            </p>
            <div className={k("res-b")}>
              <BotaoZap onde="resultado" classe="bt lima">
                Falar com a Girumo no WhatsApp
              </BotaoZap>
              <button className={k("bt linha")} type="button" onClick={deNovo}>
                Simular de novo
              </button>
            </div>
          </div>
          <div className={k("acao")} data-acao="">
            <p className={k("jura")}>
              <b>É simulação: nada é postado de verdade.</b> <span>Nada do que você escreve é guardado.</span>
            </p>
            <button
              className={k("bt lima postar", fase === "postando" && "indo")}
              ref={botao}
              type="submit"
              style={{ "--v": feitos / grupos } as CSSProperties}
              data-so-js=""
            >
              <span>{fase === "postando" ? `Simulando ${feitos} de ${grupos}` : `Simular nos meus ${grupos} grupos`}</span>
              <i />
            </button>
            <BotaoZap onde="topo" classe="bt linha" />
          </div>
          <p className={k("leitor")} role="status">
            {fase === "postando" && `Simulando em ${plural(grupos, "grupo", "grupos")}.`}
            {saiu && texto.destaque + texto.resto}
          </p>
        </form>
      </div>
    </section>
  );
}
