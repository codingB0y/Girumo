import React from "react";

import type { Campo } from "@/lib/modelos/tipos";

import type { Formulario } from "./formulario";
import { Moldura } from "./moldura-do-campo";

type Props = { campo: Extract<Campo, { tipo: "video" }>; caminho: string; valor: string; form: Formulario };

/** Só mostra o link. A troca do vídeo (M5a) entra aqui. */
export function CampoVideo({ campo, caminho, valor, form }: Props) {
  return (
    <Moldura campo={campo} caminho={caminho} erro={form.erros.get(caminho)} rotulaControle={false}>
      <p className="break-all text-13 text-slate-600">{valor || "Sem vídeo"}</p>
    </Moldura>
  );
}
