/* eslint-disable @next/next/no-img-element -- capa pública do YouTube, já no tamanho */
import React, { useState } from "react";

import { idDoCampo, mudarCampo } from "@/lib/modelos/editor";
import type { Campo } from "@/lib/modelos/tipos";

import { ENTRADA, type Formulario } from "./formulario";
import { capaDoVideo, linkDoVideo } from "./midia";
import { Moldura } from "./moldura-do-campo";

type Props = { campo: Extract<Campo, { tipo: "video" }>; caminho: string; valor: string; form: Pick<Formulario, "aplicar" | "erros"> };

/** Vídeo é sempre por link. Link recusado fica só na caixa: não vai para o rascunho nem trava o resto. */
export function CampoVideo({ campo, caminho, valor, form }: Props) {
  const id = idDoCampo(caminho);
  const [texto, setTexto] = useState(valor);
  const [visto, setVisto] = useState(valor);
  // Mudou por fora (desfazer, reordenar): a caixa acompanha. O que veio do próprio texto não a reescreve.
  if (valor !== visto) {
    setVisto(valor);
    if (linkDoVideo(texto, campo.so) !== valor) setTexto(valor);
  }
  const recusado = linkDoVideo(texto, campo.so) === null;
  const erro = form.erros.get(caminho);
  const capa = recusado ? null : capaDoVideo(valor);

  function digitar(novo: string) {
    setTexto(novo);
    const link = linkDoVideo(novo, campo.so);
    if (link !== null) form.aplicar((c) => mudarCampo(c, caminho, link), caminho);
  }

  return (
    <Moldura campo={campo} caminho={caminho} erro={erro}>
      <input
        id={id}
        type="url"
        inputMode="url"
        className={ENTRADA}
        value={texto}
        aria-invalid={recusado || erro ? true : undefined}
        aria-describedby={[`${id}-dica`, recusado && `${id}-recusado`, erro && `${id}-erro`].filter(Boolean).join(" ")}
        onChange={(e) => digitar(e.target.value)}
      />
      {recusado && (
        <p id={`${id}-recusado`} role="alert" className="break-words text-13 font-medium text-danger-700">
          {campo.so
            ? "Este link não serve. Use o de um arquivo .mp4 ou .webm já hospedado no site da loja."
            : "Este link não serve. Use um do YouTube, do Vimeo ou de um arquivo .mp4 ou .webm já hospedado no site da loja. Exemplo: https://www.youtube.com/watch?v=XXXXXXXXXXX"}
        </p>
      )}
      <p id={`${id}-dica`} className="text-13 text-slate-600">
        Cole o link: o Girumo não recebe arquivo de vídeo.
      </p>
      {capa?.tipo === "youtube" && (
        <img src={capa.src} alt="Capa do vídeo" className="aspect-video w-full max-w-60 rounded-lg border border-line-200 object-cover" />
      )}
      {capa?.tipo === "caixa" && (
        <p className="grid aspect-video w-full max-w-60 place-items-center rounded-lg border border-line-200 bg-canvas-100 text-13 text-slate-600">
          {capa.nome}
        </p>
      )}
    </Moldura>
  );
}
