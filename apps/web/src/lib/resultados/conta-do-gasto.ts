import { conversasDaLinha, type Contas } from "./anuncios-linhas";
import { contagem, dinheiro, duasCasas, inteiro } from "./anuncios-tela";
import type { RelatorioParaTela } from "./relatorio-anuncios";

/**
 * De onde saem o custo de cada degrau e o retorno do total da aba Anúncios (Jornada T8): só das campanhas com gasto. A venda de
 * quem chegou sem campanha no link, ou por campanha sem gasto, dividida pelo gasto das outras dava um retorno que não existe. Puro.
 */
export type ContaDoGasto = {
  /** A soma das campanhas com gasto. Nula: há gasto, e nenhum cadastro se liga a ele. */
  contas: Contas | null;
  /** Os números acima não são de todo mundo que está no funil. */
  parcial: boolean;
  /** Campanhas que trouxeram cadastro e não têm gasto. */
  semGasto: number;
  /** Gasto de campanha de conversa sem venda ligada: fica fora, como o retorno da linha dela. */
  deConversa: number;
};

export function contaDoGasto({ total, linhas }: Pick<RelatorioParaTela, "total" | "linhas">): ContaDoGasto {
  // Sem gasto, ou escondido de quem não tem `ads:manage`: custo e retorno já saem em travessão.
  if (!total.gasto) return { contas: total, parcial: false, semGasto: 0, deConversa: 0 };

  const campanhas = linhas.filter((l) => l.nivel === "campanha");
  const deConversa = campanhas.filter((l) => conversasDaLinha(l).semVenda);
  const comGasto = campanhas.filter((l) => l.gasto !== null && !deConversa.includes(l));
  const somar = (campo: Exclude<keyof Contas, "conversas" | "pedidos_por_email">, de = comGasto) =>
    duasCasas(de.reduce((soma, l) => soma + (l[campo] ?? 0), 0));
  const cadastros = somar("cadastros");
  const gasto = somar("gasto");
  const ligado = gasto > 0 && (cadastros > 0 || total.cadastros === 0);
  return {
    contas: ligado
      ? {
          cadastros,
          foram: somar("foram"),
          entraram: somar("entraram"),
          ja_membros: somar("ja_membros"),
          // Quem comprou por duas campanhas está nas duas linhas, e no total conta uma vez.
          compradores: Math.min(somar("compradores"), total.compradores),
          pedidos: somar("pedidos"),
          vendido: somar("vendido"),
          gasto,
        }
      : null,
    parcial: cadastros !== total.cadastros || deConversa.length > 0,
    semGasto: campanhas.filter((l) => l.campanha !== null && l.gasto === null && l.cadastros > 0).length,
    deConversa: somar("gasto", deConversa),
  };
}

/** Embaixo do funil: de quem são o custo e o retorno, quando não são de todo mundo. Só a loja com a `jornada` tem conta para conectar. */
export function notaDaConta({ contas, parcial, semGasto, deConversa }: ContaDoGasto, jornada = false): string | null {
  if (!parcial) return null;
  const frases = [
    contas
      ? `O custo de cada um e o retorno contam só as campanhas com gasto: ${contagem(contas.cadastros, "cadastro", "cadastros")} e ${
          contas.pedidos > 0 ? `${dinheiro(contas.vendido)} vendidos` : "nenhuma venda"
        }.`
      : "Sem custo nem retorno: nenhum cadastro do período veio de campanha com gasto.",
  ];
  if (semGasto > 0) {
    const uma = semGasto === 1;
    frases.push(
      `${uma ? "1 campanha trouxe cadastro e está" : `${inteiro(semGasto)} campanhas trouxeram cadastro e estão`} sem gasto. `
        + `Se ${uma ? "é" : "são"} anúncio pago, ${jornada ? "conecte a conta de anúncios ou " : ""}lance o gasto ${uma ? "dela" : "delas"}.`,
    );
  }
  if (deConversa > 0) frases.push(`Ficam de fora ${dinheiro(deConversa)} de anúncio de conversa: as vendas do WhatsApp ainda não estão ligadas a ele.`);
  return frases.join(" ");
}
