import { somarDias } from "@/lib/resultados/periodo-anuncios";

/**
 * A venda que entrou pela busca de graça, repartida entre as palavras. O Google não diz a palavra de cada pessoa: cada
 * venda é dividida pelos cliques de cada uma naquela página nos 28 dias antes dela. É estimativa, e sai marcada. Puro.
 */

export const OUTRAS_PALAVRAS = "outras palavras";
export const NAO_INFORMADA = "não informada";
const JANELA = 28;

export type VendaDaPagina = { pagina: string; dia: string; /** Em reais. */ valor: number };
export type CliquesDaConsulta = { pagina: string; dia: string; consulta: string; cliques: number };
/** `vendas` é a fração de vendas: meia venda é 0,5. */
export type ParteDaPalavra = { pagina: string; palavra: string; valor: number; vendas: number; estimado: true };

const ordem = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function dividirPorPalavra(vendas: readonly VendaDaPagina[], consultas: readonly CliquesDaConsulta[]): ParteDaPalavra[] {
  const porPagina = new Map<string, CliquesDaConsulta[]>();
  for (const c of consultas) {
    if (c.cliques <= 0) continue;
    const lista = porPagina.get(c.pagina);
    if (lista) lista.push(c);
    else porPagina.set(c.pagina, [c]);
  }

  const partes = new Map<string, { pagina: string; palavra: string; centavos: number; vendas: number }>();
  const somar = (pagina: string, palavra: string, centavos: number, fracao: number) => {
    const chave = JSON.stringify([pagina, palavra]);
    const p = partes.get(chave) ?? { pagina, palavra, centavos: 0, vendas: 0 };
    p.centavos += centavos;
    p.vendas += fracao;
    partes.set(chave, p);
  };

  for (const v of vendas) {
    const de = somarDias(v.dia, -JANELA);
    const cliques = new Map<string, number>();
    for (const c of porPagina.get(v.pagina) ?? []) {
      if (c.dia < de || c.dia >= v.dia) continue;
      const palavra = c.consulta || OUTRAS_PALAVRAS;
      cliques.set(palavra, (cliques.get(palavra) ?? 0) + c.cliques);
    }
    const centavos = Math.round(v.valor * 100);
    // A maior primeiro: é dela a sobra do arredondamento.
    const lista = [...cliques].sort(([a, x], [b, y]) => y - x || ordem(a, b));
    if (lista.length === 0) {
      somar(v.pagina, NAO_INFORMADA, centavos, 1);
      continue;
    }
    const total = lista.reduce((s, [, n]) => s + n, 0);
    const dadas = lista.map(([, n]) => Math.floor((centavos * n) / total));
    const sobra = centavos - dadas.reduce((s, n) => s + n, 0);
    lista.forEach(([palavra, n], i) => somar(v.pagina, palavra, dadas[i] + (i === 0 ? sobra : 0), n / total));
  }

  return [...partes.values()]
    .sort((a, b) => ordem(a.pagina, b.pagina) || b.centavos - a.centavos || ordem(a.palavra, b.palavra))
    .map((p) => ({ pagina: p.pagina, palavra: p.palavra, valor: p.centavos / 100, vendas: p.vendas, estimado: true }));
}
