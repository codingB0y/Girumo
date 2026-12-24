import React, { type ReactNode } from "react";

import { idDoCampo } from "@/lib/modelos/editor";
import type { Campo } from "@/lib/modelos/tipos";

export type PropsDaMoldura = {
  campo: Campo;
  caminho: string;
  erro?: string;
  /** Não é erro: o que vai acontecer com o campo na página. */
  aviso?: string | null;
  /** O que fica à direita do rótulo (o contador). */
  direita?: ReactNode;
  /** `false` quando o campo é um grupo de controles, sem um `<input>` só. */
  rotulaControle?: boolean;
  children: ReactNode;
};

export function Nome({ campo }: { campo: Campo }) {
  return (
    <>
      {campo.nome}
      {campo.opcional && <span className="font-normal text-slate-600"> (opcional)</span>}
    </>
  );
}

export function Erro({ caminho, erro }: { caminho: string; erro?: string }) {
  if (!erro) return null;
  return (
    <p id={`${idDoCampo(caminho)}-erro`} className="text-13 font-medium text-danger-700">
      {erro}
    </p>
  );
}

/** Rótulo, ajuda e erro de um campo. O controle leva o id `idDoCampo(caminho)`. */
export function Moldura({ campo, caminho, erro, aviso, direita, rotulaControle = true, children }: PropsDaMoldura) {
  const id = idDoCampo(caminho);
  const rotulo = "text-13 font-semibold text-volt-950";
  return (
    <div
      className="grid gap-1.5"
      {...(rotulaControle
        ? {}
        : { role: "group", "aria-labelledby": `${id}-rotulo`, "aria-describedby": aviso ? `${id}-aviso` : undefined, id, tabIndex: -1 })}
    >
      <div className="flex items-baseline justify-between gap-2">
        {rotulaControle ? (
          <label htmlFor={id} className={rotulo}>
            <Nome campo={campo} />
          </label>
        ) : (
          <span id={`${id}-rotulo`} className={rotulo}>
            <Nome campo={campo} />
          </span>
        )}
        {direita}
      </div>
      {children}
      {campo.ajuda && <p className="text-13 text-slate-600">{campo.ajuda}</p>}
      {aviso && <p id={`${id}-aviso`} className="text-13 font-medium text-warning-700 [overflow-wrap:anywhere]">{aviso}</p>}
      <Erro caminho={caminho} erro={erro} />
    </div>
  );
}
