import React from "react";

import { urlDaImagem } from "@/lib/bio/render/partes";
import type { Campo, ValorDeFoto } from "@/lib/modelos/tipos";

import type { Formulario } from "./formulario";
import { Moldura } from "./moldura-do-campo";

type Props = {
  campo: Extract<Campo, { tipo: "foto" }>;
  caminho: string;
  valor: ValorDeFoto | null | undefined;
  form: Formulario;
};

/** Só mostra a foto e a descrição. O envio (M5a) entra aqui. */
export function CampoFoto({ campo, caminho, valor, form }: Props) {
  const src = !valor ? null : "midia" in valor ? urlDaImagem(valor.midia, 384) : `/modelos/${form.modeloId}/${valor.exemplo}`;
  return (
    <Moldura campo={campo} caminho={caminho} erro={form.erros.get(caminho)} rotulaControle={false}>
      {src ? (
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- miniatura já vem pronta do otimizador ou de public/ */}
          <img src={src} alt="" className="h-20 w-20 flex-none rounded-lg border border-line-200 object-cover" />
          <div className="grid min-w-0 justify-items-start gap-1">
            {valor && "exemplo" in valor && <span className="pn-chip">exemplo</span>}
            <p className="text-13 text-slate-600">{valor?.alt ? `Descrição: ${valor.alt}` : "Sem descrição"}</p>
          </div>
        </div>
      ) : (
        <p className="text-13 text-slate-600">Sem foto</p>
      )}
    </Moldura>
  );
}
