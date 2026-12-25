import React from "react";

import { avisoDoCampo } from "@/lib/modelos/avisos";
import { idDoCampo, mudarCampo } from "@/lib/modelos/editor";
import type { Campo, ValorDeLink } from "@/lib/modelos/tipos";

import { ENTRADA, type Formulario } from "./formulario";
import { Moldura } from "./moldura-do-campo";

type Props = { campo: Extract<Campo, { tipo: "link" }>; caminho: string; valor: ValorDeLink | null | undefined; form: Formulario };

/** O `link` que só aponta para artigo: a loja escolhe pelo título, entre os que estão no ar. */
export function CampoArtigo({ campo, caminho, valor, form }: Props) {
  const id = idDoCampo(caminho);
  const artigos = form.artigos ?? [];
  const gravado = valor?.tipo === "pagina" ? valor.caminho : "";
  // Artigo que mudou de endereço continua escolhido.
  const mudou = !artigos.some((a) => a.caminho === gravado) && Object.hasOwn(form.avisos.redirecionamentos, gravado);
  const atual = mudou ? form.avisos.redirecionamentos[gravado]! : gravado;
  const erro = form.erros.get(caminho);
  const aviso = avisoDoCampo(campo, valor, form.avisos);
  if (!artigos.length && !atual) {
    return (
      <Moldura campo={campo} caminho={caminho} rotulaControle={false}>
        <p className="text-13 text-slate-600">A loja ainda não tem artigo no ar.</p>
      </Moldura>
    );
  }
  return (
    <Moldura campo={campo} caminho={caminho} erro={erro} aviso={aviso}>
      <select
        id={id}
        className={ENTRADA}
        value={atual}
        aria-invalid={erro ? true : undefined}
        aria-describedby={[aviso && `${id}-aviso`, erro && `${id}-erro`].filter(Boolean).join(" ") || undefined}
        onChange={(e) => form.aplicar((c) => mudarCampo(c, caminho, e.target.value ? { tipo: "pagina", caminho: e.target.value } : null), null)}
      >
        <option value="">Nenhum</option>
        {artigos.map((a) => <option key={a.caminho} value={a.caminho}>{a.titulo}</option>)}
        {atual && !artigos.some((a) => a.caminho === atual) && <option value={atual}>{`Fora do ar (${atual})`}</option>}
      </select>
    </Moldura>
  );
}
