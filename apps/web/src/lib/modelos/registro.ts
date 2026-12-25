/**
 * Os modelos que uma loja pode usar. Entrar aqui é o que põe um modelo no ar; `registro.test.ts` confere cada um.
 *
 * Para cadastrar: `lib/modelos/<id>/` com o `Modelo`, as fotos de exemplo em `public/modelos/<id>/` e uma linha abaixo.
 */
import { modeloAtendimento } from "./atendimento";
import { modeloArtigo } from "./blog/artigo";
import { modeloBlog } from "./blog/lista";
import { modeloCatalogo } from "./catalogo";
import { modeloGrupoVip } from "./grupo-vip";
import { modeloInicio } from "./inicio";
import { modeloLoja } from "./loja";
import { modeloOferta } from "./oferta";
import { modeloProduto } from "./produto";
import { modeloQuiz } from "./quiz";
import { modeloTexto } from "./texto";
import type { IdDoModelo, Modelo } from "./tipos";

type Bruto = Record<string, unknown>;
export type ModeloPronto = {
  modelo: Modelo;
  /** `passagens[n]` leva o conteúdo da versão `n` para a `n + 1`. Obrigatória quando campo sai ou muda de nome. */
  passagens?: Readonly<Record<number, (conteudo: Bruto) => Bruto>>;
};

export const MODELOS_PRONTOS: Readonly<Partial<Record<IdDoModelo, ModeloPronto>>> = {
  "grupo-vip": { modelo: modeloGrupoVip },
  atendimento: { modelo: modeloAtendimento },
  quiz: { modelo: modeloQuiz },
  catalogo: { modelo: modeloCatalogo },
  oferta: { modelo: modeloOferta },
  loja: { modelo: modeloLoja },
  produto: { modelo: modeloProduto },
  inicio: { modelo: modeloInicio },
  blog: { modelo: modeloBlog },
  artigo: { modelo: modeloArtigo },
  texto: { modelo: modeloTexto },
};

export function modeloPronto(id: string): ModeloPronto | null {
  return Object.hasOwn(MODELOS_PRONTOS, id) ? (MODELOS_PRONTOS[id as IdDoModelo] ?? null) : null;
}

/** O conteúdo gravado na `versao`, trazido para a de hoje. null = falta uma passagem. */
export function conteudoNaVersao(p: ModeloPronto, conteudo: Bruto, versao: number): Bruto | null {
  let c = conteudo;
  for (let v = versao; v < p.modelo.versao; v++) {
    const passa = p.passagens?.[v];
    if (!passa) return null;
    c = passa(c);
  }
  return c;
}
