/**
 * As linhas que a Meta devolve (pela Zernio, como ela manda) viram as de `ad_spend_daily`. Os nomes dos campos vêm da
 * documentação e ainda não foram vistos numa resposta de verdade: número chega como texto ou número, e o que faltar de
 * essencial LANÇA. Linha pulada sumiria com gasto em silêncio. Puro.
 */
import { dataValida } from "@/lib/resultados/periodo-anuncios";

import { linhasDoGasto, type LinhaDeAnuncio, type LinhaDeGasto, type TotalDaCampanha } from "./casar";

/** `campos`: só os nomes do que veio, para o log. Nunca o valor. */
export class LinhaRuim extends Error {
  constructor(readonly campos: string[]) {
    super("linha da Meta em formato inesperado");
  }
}

type Crua = Record<string, unknown>;

function objeto(linha: unknown): Crua {
  if (typeof linha !== "object" || linha === null || Array.isArray(linha)) throw new LinhaRuim([]);
  return linha as Crua;
}
const nomes = (l: Crua) => Object.keys(l).sort().slice(0, 40).map((k) => k.slice(0, 40));
const ruim = (l: Crua) => new LinhaRuim(nomes(l));

function id(l: Crua, campo: string): string {
  const v = l[campo];
  const s = typeof v === "number" && Number.isSafeInteger(v) ? String(v) : v;
  if (typeof s !== "string" || !/^[\w-]{1,64}$/.test(s)) throw ruim(l);
  return s;
}

const nome = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** Nulo = não veio. */
function numero(l: Crua, campo: string, forma: RegExp): number | null {
  const v = l[campo];
  if (v === undefined || v === null || v === "") return null;
  const s = typeof v === "number" ? String(v) : v;
  if (typeof s !== "string" || !forma.test(s)) throw ruim(l);
  return Number(s);
}
const INTEIRO = /^\d{1,15}$/;
const DECIMAL = /^\d{1,10}(\.\d{1,10})?$/;

function diaEGasto(l: Crua): { dia: string; custoMicros: number; impressoes: number } {
  const dia = l.date_start;
  if (typeof dia !== "string" || !dataValida(dia)) throw ruim(l);
  const impressoes = numero(l, "impressions", INTEIRO) ?? 0;
  const gasto = numero(l, "spend", DECIMAL);
  // Sem `spend` com impressão, o nome do campo é outro: gravar zero apagaria o gasto da janela.
  if (gasto === null && impressoes > 0) throw ruim(l);
  return { dia, custoMicros: Math.round((gasto ?? 0) * 1_000_000), impressoes };
}

/** O único tipo que é "conversa iniciada"; a primeira resposta e os demais são outra medida. */
const CONVERSA = "onsite_conversion.messaging_conversation_started_7d";
const CONTAGEM = /^\d{1,9}$/;

/** Recebe os nomes dos campos da linha cujas conversas vieram em formato inesperado. */
type Estranho = (campos: string[]) => void;

/** Nulo = formato inesperado. Nunca lança: conversa não segura o gasto. */
function contarConversas(actions: unknown): number | null {
  if (actions === undefined || actions === null) return 0;
  if (!Array.isArray(actions)) return null;
  let soma = 0;
  for (const a of actions as unknown[]) {
    if (typeof a !== "object" || a === null || Array.isArray(a)) return null;
    const { action_type, value } = a as Crua;
    if (action_type !== CONVERSA) continue;
    const s = typeof value === "number" ? String(value) : value;
    if (typeof s !== "string" || !CONTAGEM.test(s)) return null;
    soma += Number(s);
  }
  // A coluna é `integer`: um estouro aqui derrubaria a gravação do gasto.
  return soma > 999_999_999 ? null : soma;
}

function daCampanha(l: Crua, estranho?: Estranho): TotalDaCampanha {
  const { dia, custoMicros, impressoes } = diaEGasto(l);
  const conversas = contarConversas(l.actions);
  if (conversas === null) estranho?.(nomes(l));
  return {
    dia,
    campanha: { id: id(l, "campaign_id"), nome: nome(l.campaign_name), situacao: null },
    custoMicros,
    impressoes,
    cliques: numero(l, "clicks", INTEIRO) ?? 0,
    conversas,
  };
}

/** O total da conta no dia: é por ele que se percebe campanha que sumiu da consulta. */
export function linhaDaConta(linha: unknown): { dia: string; custoMicros: number } {
  const { dia, custoMicros } = diaEGasto(objeto(linha));
  return { dia, custoMicros };
}

export const linhaDaCampanha = (linha: unknown, estranho?: Estranho): TotalDaCampanha => daCampanha(objeto(linha), estranho);

export function linhaDoAnuncio(linha: unknown, estranho?: Estranho): LinhaDeAnuncio {
  const l = objeto(linha);
  return {
    ...daCampanha(l, estranho),
    conjunto: { id: id(l, "adset_id"), nome: nome(l.adset_name), situacao: null },
    anuncio: { id: id(l, "ad_id"), nome: nome(l.ad_name), situacao: null },
  };
}

export const linhasDaMeta = (anuncios: readonly LinhaDeAnuncio[], campanhas: readonly TotalDaCampanha[]): LinhaDeGasto[] =>
  linhasDoGasto(anuncios, campanhas, []);
