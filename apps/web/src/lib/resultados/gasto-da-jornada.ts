/**
 * A aba Anúncios na loja com a Jornada: o gasto passa a ser o do funil (`journey_spend`: o automático das plataformas e,
 * nos dias sem leitura, o lançado à mão). Puro.
 */
import { emCentavos } from "@/lib/jornada/palavras";

import type { LinhaRelatorio, RelatorioAnuncios } from "./relatorio-anuncios";

export type GastoDaCampanha = { campaign: string; cost: number };
export type ConversasDaCampanha = { campaign: string; conversations: number };

/** `journey_campaign_key` do banco: minúsculas, sem espaço nas pontas e com um só no meio. */
export const chaveDaCampanha = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

const semNinguem = (l: LinhaRelatorio) => l.nivel === "campanha" && l.cadastros === 0;

/**
 * `casadas`: o nome que a plataforma dá a cada texto de campanha do relatório (`journey_rel_match`). Dois textos da mesma
 * campanha não dividem o gasto no chute: ele fica na linha com mais cadastros, e a outra leva zero. Nulo é só a campanha de que
 * não se sabe o gasto: é o que `contaDoGasto` separa. Gasto sem cadastro ganha a própria linha, como o lançado à mão já ganhava.
 * O total é a soma de tudo, a mesma do funil.
 *
 * As conversas seguem o gasto: mesma chave, mesma linha. Só aparecem quando alguma campanha tem, para a loja sem elas
 * receber o mesmo relatório de sempre. A sobra da campanha pode vir negativa: soma por chave, com piso em zero.
 */
export function comGastoDaJornada(
  r: RelatorioAnuncios,
  gastos: readonly GastoDaCampanha[],
  casadas: ReadonlyMap<string, string>,
  conversas: readonly ConversasDaCampanha[] = [],
): RelatorioAnuncios {
  const somas = new Map<string, { nome: string; custo: number }>();
  for (const g of gastos) {
    const chave = chaveDaCampanha(g.campaign);
    const s = somas.get(chave) ?? { nome: g.campaign, custo: 0 };
    s.custo += g.cost;
    somas.set(chave, s);
  }
  const chaves = [...somas.keys()];
  const centavos = emCentavos(chaves.map((c) => somas.get(c)!.custo));
  const gastoDe = new Map(chaves.map((c, i) => [c, centavos[i] / 100]));

  const conversasPor = new Map<string, { nome: string; quantas: number }>();
  for (const c of conversas) {
    const chave = chaveDaCampanha(c.campaign);
    const s = conversasPor.get(chave) ?? { nome: c.campaign, quantas: 0 };
    s.quantas += c.conversations;
    conversasPor.set(chave, s);
  }
  const conversasDe = new Map([...conversasPor].flatMap(([c, s]) => (s.quantas > 0 ? [[c, s.quantas] as const] : [])));
  const temConversa = conversasDe.size > 0;

  const linhas = r.linhas.filter((l) => !semNinguem(l));
  const dona = new Map<string, LinhaRelatorio>();
  const conhecidas = new Set<LinhaRelatorio>();
  for (const l of linhas) {
    if (l.nivel !== "campanha" || l.campanha === null) continue;
    const chave = chaveDaCampanha(casadas.get(l.campanha) ?? l.campanha);
    if (casadas.has(l.campanha) || gastoDe.has(chave)) conhecidas.add(l);
    const atual = dona.get(chave);
    if (!atual || l.cadastros > atual.cadastros || (l.cadastros === atual.cadastros && l.vendido > atual.vendido)) dona.set(chave, l);
  }
  const chaveDaDona = new Map([...dona].map(([chave, l]) => [l, chave]));
  const comValores = (l: LinhaRelatorio, chave: string | undefined): LinhaRelatorio => ({
    ...l,
    gasto: (chave === undefined ? undefined : gastoDe.get(chave)) ?? (conhecidas.has(l) ? 0 : null),
    ...(temConversa && { conversas: chave === undefined ? 0 : (conversasDe.get(chave) ?? 0) }),
  });
  const sozinhas = [...new Set([...chaves.filter((c) => gastoDe.get(c)! > 0), ...conversasDe.keys()])]
    .filter((c) => !dona.has(c))
    .map((c) => comValores({
      nivel: "campanha", campanha: (somas.get(c) ?? conversasPor.get(c)!).nome, conjunto: null, anuncio: null,
      cadastros: 0, foram: 0, entraram: 0, ja_membros: 0, compradores: 0, pedidos: 0, pedidos_por_email: 0, vendido: 0,
      gasto: null,
    }, c));

  return {
    ...r,
    total: {
      ...r.total,
      gasto: centavos.reduce((s, v) => s + v, 0) / 100,
      ...(temConversa && { conversas: [...conversasDe.values()].reduce((s, v) => s + v, 0) }),
    },
    linhas: [...linhas.map((l) => (l.nivel === "campanha" ? comValores(l, chaveDaDona.get(l)) : l)), ...sozinhas],
  };
}
