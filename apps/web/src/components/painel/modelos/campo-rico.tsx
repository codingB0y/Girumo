import React from "react";

import { idDoCampo, mudarCampo } from "@/lib/modelos/editor";
import type { BlocoRico, Campo } from "@/lib/modelos/tipos";

import { BotoesDeOrdem } from "./botoes-de-ordem";
import { ENTRADA, focarDepois, SECUNDARIO, type Formulario } from "./formulario";
import { Moldura } from "./moldura-do-campo";

type Props = { campo: Extract<Campo, { tipo: "rico" }>; caminho: string; valor: BlocoRico[]; form: Formulario };

const BLOCOS: readonly [BlocoRico["tipo"], string][] = [
  ["paragrafo", "Parágrafo"],
  ["subtitulo", "Subtítulo"],
  ["citacao", "Citação"],
  ["lista", "Lista"],
];
const NOMES = Object.fromEntries(BLOCOS) as Record<BlocoRico["tipo"], string>;

/** Os tetos do servidor para um bloco (`campos.ts`). */
const BLOCO_MAX = 5000;
const LINHAS_MAX = 50;

/** O que foi digitado num bloco de lista, um item por linha, dentro dos tetos. */
export const itensDoBloco = (texto: string): string[] =>
  texto.split("\n", LINHAS_MAX).map((linha) => linha.slice(0, BLOCO_MAX));

export function CampoRico({ campo, caminho, valor, form }: Props) {
  const id = idDoCampo(caminho);
  const gravar = (blocos: BlocoRico[], chave: string | null) => form.aplicar((c) => mudarCampo(c, caminho, blocos), chave);
  const trocar = (i: number, bloco: BlocoRico) => gravar(valor.map((b, n) => (n === i ? bloco : b)), `${caminho}.${i}`);

  function mover(i: number, passo: -1 | 1) {
    const novo = [...valor];
    [novo[i], novo[i + passo]] = [novo[i + passo], novo[i]];
    gravar(novo, null);
  }

  return (
    <Moldura campo={campo} caminho={caminho} erro={form.erros.get(caminho)} rotulaControle={false}>
      <ol className="grid gap-3">
        {valor.map((bloco, i) => (
          <li key={i} className="grid gap-2 rounded-lg border border-line-200 p-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={`${id}-${i}`} className="text-13 text-slate-600">
                {bloco.tipo === "lista" ? "Lista (um item por linha)" : NOMES[bloco.tipo]}
              </label>
              <BotoesDeOrdem
                nome={`bloco ${i + 1}`}
                base={id}
                posicao={i}
                total={valor.length}
                podeTirar
                mover={(passo) => mover(i, passo)}
                tirar={() => gravar(valor.filter((_, n) => n !== i), null)}
                depoisDeTirar={id}
              />
            </div>
            <textarea
              id={`${id}-${i}`}
              rows={3}
              maxLength={bloco.tipo === "lista" ? undefined : BLOCO_MAX}
              className={ENTRADA}
              value={bloco.tipo === "lista" ? bloco.itens.join("\n") : bloco.texto}
              onChange={(e) =>
                trocar(i, bloco.tipo === "lista" ? { tipo: "lista", itens: itensDoBloco(e.target.value) } : { tipo: bloco.tipo, texto: e.target.value })}
            />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        {BLOCOS.map(([tipo, nome]) => (
          <button
            key={tipo}
            type="button"
            className={SECUNDARIO}
            disabled={valor.length >= campo.max}
            onClick={() => {
              gravar([...valor, tipo === "lista" ? { tipo, itens: [""] } : { tipo, texto: "" }], null);
              focarDepois(`${id}-${valor.length}`);
            }}
          >
            {`Adicionar ${nome.toLowerCase()}`}
          </button>
        ))}
      </div>
    </Moldura>
  );
}
