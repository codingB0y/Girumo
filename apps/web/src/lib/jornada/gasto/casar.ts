/**
 * O gasto que o Google manda em três consultas vira as linhas de `ad_spend_daily`: uma por anúncio e uma por campanha,
 * esta com o que falta para o total dela (campanha sem anúncio, arredondamento). A conta é em centavos inteiros, para a
 * soma das linhas bater com o total. Puro.
 */

export type Entidade = { id: string; nome: string | null; situacao: string | null };

type Numeros = { impressoes: number; cliques: number };
/** Conversas iniciadas, só da Meta: ausente no Google, nulo quando não deu para saber. */
type Conversas = { conversas?: number | null };
/** `custoMicros`: milionésimos da moeda, inteiro, como o Google manda. */
export type TotalDaCampanha = Numeros & Conversas & { dia: string; campanha: Entidade; custoMicros: number };
export type LinhaDeAnuncio = TotalDaCampanha & { conjunto: Entidade; anuncio: Entidade };
/** `parte`: de 0 a 1. */
export type PerdidoPorVerba = { dia: string; campanha: Entidade; parte: number };

export type LinhaDeGasto = Numeros & Conversas & {
  dia: string;
  campanha: Entidade;
  /** Nulos na linha da campanha. */
  conjunto: Entidade | null;
  anuncio: Entidade | null;
  /** Na moeda da conta. Na linha da campanha pode ser negativo em centavos. */
  custo: number;
  /** Porcento das buscas, de 0 a 100. Só na linha da campanha. */
  perdidoPorVerba: number | null;
};

const MICROS_POR_CENTAVO = 10_000;

function somar(a: number | null | undefined, b: number | null | undefined): Conversas {
  if (a === undefined && b === undefined) return {};
  return { conversas: a === null || b === null ? null : (a ?? 0) + (b ?? 0) };
}

/** Um por chave: chave repetida derruba o upsert do banco. O nome que faltou numa linha vem da outra. */
function agrupar<T extends TotalDaCampanha>(linhas: readonly T[], chaveDe: (l: T) => string): Map<string, T> {
  const grupos = new Map<string, T>();
  for (const l of linhas) {
    const chave = chaveDe(l);
    const g = grupos.get(chave);
    grupos.set(chave, !g ? l : {
      ...(nomeado(g) ? g : l),
      custoMicros: g.custoMicros + l.custoMicros,
      impressoes: g.impressoes + l.impressoes,
      cliques: g.cliques + l.cliques,
      ...somar(g.conversas, l.conversas),
    });
  }
  return grupos;
}
const nomeado = (l: TotalDaCampanha & { anuncio?: Entidade }) => (l.anuncio ?? l.campanha).nome !== null;
const chaveDaCampanha = (l: { dia: string; campanha: Entidade }) => `${l.dia}|${l.campanha.id}`;

export function linhasDoGasto(
  anuncios: readonly LinhaDeAnuncio[],
  totais: readonly TotalDaCampanha[],
  perdidos: readonly PerdidoPorVerba[],
): LinhaDeGasto[] {
  const linhas: LinhaDeGasto[] = [];
  /** `conversas`: só as conhecidas. */
  type Soma = Numeros & { centavos: number; conversas: number };
  const nada: Soma = { centavos: 0, impressoes: 0, cliques: 0, conversas: 0 };
  const nosAnuncios = new Map<string, Soma>();
  for (const a of agrupar(anuncios, (l) => `${chaveDaCampanha(l)}|${l.conjunto.id}|${l.anuncio.id}`).values()) {
    const { dia, campanha, conjunto, anuncio, impressoes, cliques, conversas } = a;
    const centavos = Math.round(a.custoMicros / MICROS_POR_CENTAVO);
    linhas.push({ dia, campanha, conjunto, anuncio, custo: centavos / 100, impressoes, cliques, perdidoPorVerba: null,
      ...(conversas === undefined ? {} : { conversas }) });
    const s = nosAnuncios.get(chaveDaCampanha(a)) ?? nada;
    nosAnuncios.set(chaveDaCampanha(a), {
      centavos: s.centavos + centavos, impressoes: s.impressoes + impressoes, cliques: s.cliques + cliques,
      conversas: s.conversas + (conversas ?? 0),
    });
  }

  const campanhas = new Map<string, LinhaDeGasto>();
  for (const [chave, t] of agrupar(totais, chaveDaCampanha)) {
    const s = nosAnuncios.get(chave) ?? nada;
    campanhas.set(chave, {
      dia: t.dia, campanha: t.campanha, conjunto: null, anuncio: null,
      custo: (Math.round(t.custoMicros / MICROS_POR_CENTAVO) - s.centavos) / 100,
      impressoes: t.impressoes - s.impressoes, cliques: t.cliques - s.cliques, perdidoPorVerba: null,
      ...(t.conversas === undefined ? {} : { conversas: t.conversas === null ? null : t.conversas - s.conversas }),
    });
  }
  for (const p of perdidos) {
    const l = campanhas.get(chaveDaCampanha(p)) ?? {
      dia: p.dia, campanha: p.campanha, conjunto: null, anuncio: null, custo: 0, impressoes: 0, cliques: 0, perdidoPorVerba: null,
    };
    const parte = Math.min(Math.max(p.parte, 0), 1);
    campanhas.set(chaveDaCampanha(p), { ...l, perdidoPorVerba: Math.round(parte * 10_000) / 100 });
  }
  for (const l of campanhas.values()) {
    if (l.custo !== 0 || l.impressoes !== 0 || l.cliques !== 0 || (l.conversas ?? 0) !== 0 || l.perdidoPorVerba !== null) {
      linhas.push(l);
    }
  }
  return linhas;
}
