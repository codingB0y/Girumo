import React from "react";

import { idDoCampo, mudarCampo } from "@/lib/modelos/editor";
import type { BlocoRico, Campo } from "@/lib/modelos/tipos";

import { BotoesDeOrdem } from "./botoes-de-ordem";
import { ENTRADA, focarDepois, SECUNDARIO, type Formulario } from "./formulario";
import { Moldura } from "./moldura-do-campo";

type Props = { campo: Extract<Campo, { tipo: "rico" }>; caminho: string; valor: BlocoRico[]; form: Formulario };

type TipoDeTexto = "paragrafo" | "subtitulo" | "citacao" | "lista";

/** Os blocos que esta tela escreve. Os outros aparecem só com o nome, e ficam como estão. */
const BLOCOS: readonly [TipoDeTexto, string][] = [
  ["paragrafo", "Parágrafo"],
  ["subtitulo", "Subtítulo"],
  ["citacao", "Citação"],
  ["lista", "Lista"],
];
const NOMES: Record<BlocoRico["tipo"], string> = {
  ...(Object.fromEntries(BLOCOS) as Record<TipoDeTexto, string>),
  foto: "Foto",
  tabela: "Tabela",
  produto: "Produto",
  caixa: "Caixa",
  chamada: "Chamada",
  pergunta: "Pergunta",
};

/** Os tetos do servidor para um bloco (`rico/blocos.ts`). */
const BLOCO_MAX = 5000;
const SUBTITULO_MAX = 200;
const ITEM_MAX = 2000;
const LINHAS_MAX = 50;

/** O que foi digitado num bloco de lista, um item por linha, dentro dos tetos. */
export const itensDoBloco = (texto: string): string[] =>
  texto.split("\n", LINHAS_MAX).map((linha) => linha.slice(0, ITEM_MAX));

const ehTexto = (b: BlocoRico): b is Extract<BlocoRico, { tipo: TipoDeTexto }> =>
  BLOCOS.some(([tipo]) => tipo === b.tipo);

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
              {ehTexto(bloco) ? (
                <label htmlFor={`${id}-${i}`} className="text-13 text-slate-600">
                  {bloco.tipo === "lista" ? "Lista (um item por linha)" : NOMES[bloco.tipo]}
                </label>
              ) : (
                <span className="text-13 text-slate-600">{NOMES[bloco.tipo]}</span>
              )}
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
            {ehTexto(bloco) && (
              <textarea
                id={`${id}-${i}`}
                rows={3}
                maxLength={bloco.tipo === "lista" ? undefined : bloco.tipo === "subtitulo" ? SUBTITULO_MAX : BLOCO_MAX}
                className={ENTRADA}
                value={bloco.tipo === "lista" ? bloco.itens.join("\n") : bloco.texto}
                onChange={(e) =>
                  trocar(i, bloco.tipo === "lista" ? { ...bloco, itens: itensDoBloco(e.target.value) } : { ...bloco, texto: e.target.value })}
              />
            )}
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
