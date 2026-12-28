import { dinheiro } from "@/lib/resultados/anuncios-tela";

import type { NumerosDaRede, RedeDeAnuncio, RelatorioDaJornada } from "./relatorio";

/**
 * O retorno dos anúncios (Jornada T6): vendido dividido pelo gasto, só nas redes que têm o gasto lido. A venda de uma rede
 * sem conta conectada, dividida pelo gasto da outra, dava um retorno que não existe. Puro: o cartão e o cone do funil, o
 * resumo da semana e o e-mail de segunda leem daqui.
 */

const REDES = ["google", "meta"] as const satisfies readonly RedeDeAnuncio[];
/** As que têm conta para conectar. */
export type Rede = (typeof REDES)[number];

export type RetornoDosAnuncios = {
  gasto: number;
  vendido: number; // só o pago
  pedidos: number; // abertos e pagos
  /** De quais redes são os três números acima; nulo = de todo anúncio da loja. */
  so: Rede[] | null;
  /** Trouxeram visita ou venda e não têm o gasto completo. `conectada`: a conta existe, e não soma ou parou de ser lida. */
  faltam: { rede: Rede; conectada: boolean }[];
  /** Há venda que pode ser destas redes sem se saber: a conta dá o mínimo que voltou. */
  minimo: boolean;
};

/** Sem pedido e abaixo disto das visitas de anúncio, é visita solta: não muda conta nenhuma. */
const PARTE_QUE_PESA = 0.05;

/** `null` para quem não tem `ads:manage`. */
export function retornoDosAnuncios(r: Pick<RelatorioDaJornada, "gasto" | "tipos" | "anuncios">): RetornoDosAnuncios | null {
  if (r.gasto === null) return null;
  const pago = r.tipos.find((t) => t.tipo === "pago");
  const tudo: RetornoDosAnuncios = {
    gasto: r.gasto, vendido: pago?.valor ?? 0, pedidos: pago?.pedidos ?? 0, so: null, faltam: [], minimo: false,
  };
  const a = r.anuncios;
  if (!a || REDES.every((rede) => a[rede].conta === null)) return tudo;

  const visitas = a.google.visitas + a.meta.visitas + a.outra.visitas;
  const pesa = (n: NumerosDaRede) => n.pedidos > 0 || (n.visitas > 0 && n.visitas >= PARTE_QUE_PESA * visitas);
  const faltam = REDES.filter((rede) => a[rede].conta !== true && pesa(a[rede]));
  const so = REDES.filter((rede) => a[rede].gasto > 0 && !faltam.includes(rede));
  // O gasto lançado à mão vale pela rede que não tem conta para conectar, e na loja em que é o único que há.
  const lancado = r.gasto - a.google.gasto - a.meta.gasto > 0.005;
  if (faltam.length === 0 ? lancado || !pesa(a.outra) : lancado && so.length === 0) return tudo;

  const somar = (campo: "gasto" | "vendido" | "pedidos") => so.reduce((soma, rede) => soma + a[rede][campo], 0);
  return {
    gasto: somar("gasto"), vendido: somar("vendido"), pedidos: somar("pedidos"), so,
    faltam: faltam.map((rede) => ({ rede, conectada: a[rede].conta !== null })),
    // Quem conta de onde veio não sabe dizer se era anúncio: `indefinido` também pode ser.
    minimo: a.outra.pedidos > 0 || r.tipos.some((t) => (t.tipo === "sem" || t.tipo === "indefinido") && t.pedidos > 0),
  };
}

const NO: Record<Rede, string> = { google: "no Google", meta: "na Meta" };
const DO: Record<Rede, string> = { google: "do Google", meta: "da Meta" };
/** Onde a loja vê a situação da conta, dentro de Resultados. */
const ONDE: Record<Rede, string> = { google: "Rastreamento", meta: "Anúncios" };
const juntar = (redes: readonly Rede[], com: Record<Rede, string>) => redes.map((rede) => com[rede]).join(" e ");
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "0,4 vez", "1,9 vez", "2,0 vezes". Abaixo de um décimo, o primeiro algarismo que não é zero: "0,02 vez". */
export function escreverVezes(n: number): string {
  const casas = n > 0 && n < 0.1 ? { maximumSignificantDigits: 1 } : { minimumFractionDigits: 1, maximumFractionDigits: 1 };
  return `${n.toLocaleString("pt-BR", casas)} ${Math.round(n * 10) < 20 ? "vez" : "vezes"}`;
}

const voltou = (r: RetornoDosAnuncios) => `voltou ${r.minimo ? "pelo menos " : ""}${escreverVezes(r.vendido / r.gasto)}`;

const oQueFalta = (r: RetornoDosAnuncios): string[] =>
  r.faltam.map(({ rede, conectada }) =>
    conectada
      ? `Falta gasto da conta ${DO[rede]}: confira em Resultados › ${ONDE[rede]}.`
      : `A conta ${DO[rede]} não está conectada.`,
  );

/** Embaixo do número, no cartão "Gasto em anúncio". */
export function notaDoGasto(r: RetornoDosAnuncios): string {
  if (!r.so) {
    if (!(r.gasto > 0)) return "Nenhum gasto lançado";
    return r.vendido > 0 ? `${maiuscula(voltou(r))} nas vendas que vieram de anúncio` : "Nenhuma venda paga ligada a anúncio";
  }
  const frases = oQueFalta(r);
  if (r.gasto > 0) {
    frases.unshift(
      r.vendido > 0 ? `${maiuscula(juntar(r.so, NO))}, ${voltou(r)}.` : `Nenhuma venda paga ligada aos anúncios ${juntar(r.so, DO)}.`,
    );
  }
  return frases.join(" ") || "Nenhum gasto lançado";
}

/** O parágrafo dos anúncios no resumo da semana. Com menos de `base` pedidos a razão não diz nada, e não sai. */
export function resumoDoGasto(r: RetornoDosAnuncios, base: number): string {
  const frases = oQueFalta(r);
  if (r.gasto > 0) {
    if (r.pedidos >= base) frases.unshift(`${maiuscula(voltou(r))}.`);
    frases.unshift(
      `Gasto em anúncio${r.so ? ` ${juntar(r.so, NO)}` : ""}: ${dinheiro(r.gasto)}.`,
      `Vendas que vieram de anúncio${r.so ? ` ${juntar(r.so, DO)}` : ""}: ${dinheiro(r.vendido)}.`,
    );
  }
  return frases.join(" ");
}

/**
 * O gasto no cone. `porPessoa` é o que se divide pelas pessoas de cada faixa: nulo quando falta gasto de alguma rede,
 * porque quem ela trouxe também está nas faixas. `pe` é o fim da linha embaixo do cone.
 */
export function gastoNoCone(
  r: Pick<RelatorioDaJornada, "gasto" | "tipos" | "anuncios" | "doFunil">,
): { porPessoa: number | null; pe: string | null } {
  const retorno = retornoDosAnuncios(r);
  if (!retorno) return { porPessoa: null, pe: null };
  const falta = retorno.faltam.length > 0 ? `sem o gasto ${juntar(retorno.faltam.map((f) => f.rede), DO)}` : null;
  const doFunil = r.doFunil.gasto ?? 0;
  const semNada = r.gasto === 0 ? (falta ?? "sem gasto em anúncio") : null;
  return {
    porPessoa: retorno.so ? null : doFunil,
    pe: doFunil > 0 ? [`${dinheiro(doFunil)} em anúncio`, falta].filter(Boolean).join(", ") : semNada,
  };
}
