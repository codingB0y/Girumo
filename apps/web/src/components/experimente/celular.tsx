/* eslint-disable @next/next/no-img-element -- a foto pode ser a do aparelho da visitante (blob:), que o otimizador não lê */
"use client";

import { useEffect, useLayoutEffect, useRef, type ChangeEvent, type CSSProperties, type Ref } from "react";
import { flushSync } from "react-dom";
import { hhmm, nomeDaLoja, plural, quando } from "./contas";
import { k } from "./css";
import { agoraEmSegundos, useEstado } from "./estado";
import { Ic, MarcaG, Vv } from "./icones";
import { FOTOS, IMAGENS } from "./imagens";

/** O painel no celular, em que a visitante troca o nome da loja, a foto e o texto do post. */
export function Celular({ ref }: { ref: Ref<HTMLDivElement> }) {
  const { estado, faz } = useEstado();
  const { fase, feitos, grupos, loja, texto, fotoSrc, fotoAlt, escolhendo, novo, inicio, agora } = estado;
  const troca = useRef<HTMLButtonElement>(null);
  const primeira = useRef<HTMLButtonElement>(null);
  const caixa = useRef<HTMLTextAreaElement>(null);

  const espera = fase === "escrevendo";
  const indo = fase === "exemplo" || fase === "postando";
  const vez = espera ? 1 : Math.max(1, Math.min(grupos, indo ? feitos + 1 : feitos));
  const titulo = espera ? "Seu post" : feitos >= grupos ? "Saiu em todos" : "Postando agora";
  const progresso = { "--v": feitos / grupos } as CSSProperties;

  // A caixa do texto tem a altura do que está escrito.
  const cresce = () => {
    const t = caixa.current;
    if (!t) return;
    t.rows = 1;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
  };
  useLayoutEffect(cresce, [texto]);
  useEffect(() => {
    let largura = window.innerWidth;
    const aoMudar = () => {
      if (window.innerWidth === largura) return;
      largura = window.innerWidth;
      cresce();
    };
    window.addEventListener("resize", aoMudar);
    void document.fonts?.ready.then(cresce);
    return () => window.removeEventListener("resize", aoMudar);
  }, []);

  const volta = () => {
    flushSync(() => faz({ tipo: "escolher", aberto: false }));
    troca.current?.focus({ preventScroll: true });
  };

  function abre() {
    if (fase === "postando") return;
    flushSync(() => {
      faz({ tipo: "escrever", agora: agoraEmSegundos() });
      faz({ tipo: "escolher", aberto: true });
    });
    primeira.current?.focus({ preventScroll: true });
  }

  function usa(foto: string, src: string, alt: string) {
    flushSync(() => faz({ tipo: "foto", foto, src, alt }));
    troca.current?.focus({ preventScroll: true });
  }

  function minha(evento: ChangeEvent<HTMLInputElement>) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!arquivo || !arquivo.type.startsWith("image/")) return;
    usa("minha", URL.createObjectURL(arquivo), "A foto que você escolheu");
  }

  const campoDaLoja = (valor: string) => faz({ tipo: "loja", valor, agora: agoraEmSegundos() });

  return (
    <div className={k("fone")} ref={ref}>
      <div className={k("tela")}>
        <div className={k("tp escuro")}>
          <MarcaG />
          <div className={k("tp-loja")} data-so-js="">
            <label className={k("leitor")} htmlFor="loja-cel">
              Nome da sua loja
            </label>
            <input
              id="loja-cel"
              type="text"
              maxLength={32}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              placeholder="Nome da sua loja"
              value={loja}
              onChange={(e) => campoDaLoja(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            <Ic i="lapis" />
          </div>
          <b className={k("tp-nome")} data-sem-js="">
            {nomeDaLoja(loja)}
          </b>
          <i className={k("luz")} />
          <Ic i="sino" />
        </div>
        <div className={k("cartao")}>
          <div className={k("c-tit")}>
            <h2>{titulo}</h2>
            <em className={k("selo")}>{fase === "exemplo" ? "exemplo" : "simulação"}</em>
            <span>{espera ? `pronto para ${plural(grupos, "grupo", "grupos")}` : `${feitos} de ${grupos} grupos`}</span>
          </div>
          <div className={k("trilho")} style={progresso}>
            <i />
          </div>
          <ol className={k("mapa")} aria-hidden="true">
            {Array.from({ length: grupos }, (_, i) => (
              <li key={i} className={k(i < feitos ? (novo && i === feitos - 1 ? "foi novo" : "foi") : indo && i === feitos && "vai")}>
                {i + 1}
              </li>
            ))}
          </ol>
        </div>
        <div className={k("chat")}>
          <p className={k("chat-g")}>
            <span>{nomeDaLoja(loja)}</span> <b>VIP {vez}</b>
          </p>
          <div className={k("bolha")}>
            <div className={k("foto")}>
              <img src={fotoSrc} width={IMAGENS.arara.width} height={IMAGENS.arara.height} alt={fotoAlt} />
              <button
                className={k("troca")}
                ref={troca}
                type="button"
                aria-expanded={escolhendo}
                aria-controls="escolhe"
                hidden={escolhendo}
                onClick={abre}
                data-so-js=""
              >
                <Ic i="foto" />
                Trocar a foto
              </button>
              <div
                className={k("escolhe")}
                id="escolhe"
                hidden={!escolhendo}
                onKeyDown={(e) => {
                  if (e.key === "Escape") volta();
                }}
              >
                {FOTOS.map((f, i) => (
                  <button
                    key={f.chave}
                    ref={i === 0 ? primeira : undefined}
                    type="button"
                    aria-label={`Usar a foto: ${f.alt}`}
                    onClick={() => usa(f.chave, f.src, f.alt)}
                  >
                    {escolhendo && <img src={f.src} alt="" />}
                  </button>
                ))}
                <label>
                  <Ic i="album" />
                  Uma foto minha
                  <input type="file" accept="image/*" aria-label="Escolher uma foto minha" onChange={minha} />
                </label>
              </div>
            </div>
            <label className={k("leitor")} htmlFor="texto">
              Texto do post
            </label>
            <div className={k("escrito")}>
              <textarea
                id="texto"
                ref={caixa}
                rows={5}
                maxLength={180}
                spellCheck={false}
                autoComplete="off"
                value={texto}
                onChange={(e) => faz({ tipo: "texto", valor: e.target.value, agora: agoraEmSegundos() })}
                onFocus={() => faz({ tipo: "escrever", agora: agoraEmSegundos() })}
                onBlur={() => faz({ tipo: "texto-vazio" })}
                data-previa=""
              />
              <Ic i="lapis" classe="ic lapis" />
            </div>
            <span className={k("hora")}>
              <span>{espera ? hhmm(agora) : quando(inicio, vez)}</span>
              <Vv />
            </span>
          </div>
          <p className={k("dica")} data-so-js="">
            Toque na foto ou no texto e troque pelos seus. Nada do que você escreve é guardado.
          </p>
        </div>
        <div className={k("abas")} aria-hidden="true">
          <span className={k("aqui")}>
            <Ic i="sol" />
            Início
          </span>
          <span>
            <Ic i="gente" />
            Grupos
          </span>
          <b className={k("tag")} style={progresso}>
            <span>
              <span>
                {feitos}/{grupos}
              </span>
              <i />
            </span>
          </b>
          <span>
            <Ic i="contato" />
            Contatos
          </span>
          <span>
            <Ic i="lista" />
            Mais
          </span>
        </div>
      </div>
    </div>
  );
}
