/**
 * A aba Anúncios na loja com a Jornada: o gasto passa a ser o do funil (`journey_spend`: o automático das plataformas e,
 * nos dias sem leitura, o lançado à mão). Puro.
 */
import { numerosDoLink } from "@/lib/jornada/entrada";
import { emCentavos } from "@/lib/jornada/palavras";

import type { LinhaRelatorio, RelatorioAnuncios } from "./relatorio-anuncios";

export type GastoDaCampanha = { campaign: string; cost: number };
export type ConversasDaCampanha = { campaign: string; conversations: number };
/** O que o link do anúncio traz: os números (`numerosDoLink`) e o texto da campanha. */
export type ParDoLink = { numeros: string; texto: string };
/** `campanha`: o nome que a plataforma dá. Nulo quando a conta não conhece nem os números nem o texto. */
export type ParLido = ParDoLink & { campanha: string | null };

/** `journey_campaign_key` do banco: minúsculas, sem espaço nas pontas e com um só no meio. */
export const chaveDaCampanha = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

const semNinguem = (l: LinhaRelatorio) => l.nivel === "campanha" && l.cadastros === 0;
const parDaLinha = (l: LinhaRelatorio): ParDoLink => ({ numeros: numerosDoLink(l.anuncio, l.conjunto), texto: l.campanha ?? "" });
const chaveDoPar = (p: ParDoLink) => JSON.stringify([p.numeros, p.texto]);
const somar = (valores: Iterable<number>) => [...valores].reduce((s, v) => s + v, 0);

/** O que perguntar a `journey_rel_match`: cada par dos anúncios com campanha no link, uma vez só. */
export function paresDoRelatorio(linhas: readonly LinhaRelatorio[]): ParDoLink[] {
  const anuncios = linhas.filter((l) => l.nivel === "anuncio" && l.campanha !== null).map(parDaLinha);
  return [...new Map(anuncios.map((p) => [chaveDoPar(p), p])).values()];
}

/**
 * De cada texto de campanha, quantos cadastros vieram de cada campanha da conta. A que tem o mesmo nome do texto leva os que o
 * banco não ligou (o gasto lançado à mão com o nome do link, em conta fora da soma) e entra mesmo sem nenhum: senão o gasto dela
 * sairia numa segunda linha com o mesmo nome.
 */
function deQualCampanha(
  linhas: readonly LinhaRelatorio[],
  pares: readonly ParLido[],
  temNumero: (chave: string) => boolean,
): Map<string, Map<string, number>> {
  const ligadas = new Map(pares.flatMap((p) => (p.campanha ? [[chaveDoPar(p), chaveDaCampanha(p.campanha)] as const] : [])));
  const porTexto = new Map<string, Map<string, number>>();
  for (const l of linhas) {
    if (l.nivel !== "anuncio" || l.campanha === null) continue;
    const doTexto = chaveDaCampanha(l.campanha);
    const mesmoNome = temNumero(doTexto) ? doTexto : undefined;
    const de = porTexto.get(l.campanha) ?? new Map<string, number>(mesmoNome === undefined ? [] : [[mesmoNome, 0]]);
    const chave = ligadas.get(chaveDoPar(parDaLinha(l))) ?? mesmoNome;
    if (chave !== undefined) de.set(chave, (de.get(chave) ?? 0) + l.cadastros);
    porTexto.set(l.campanha, de);
  }
  return porTexto;
}

/**
 * A linha da tabela é o texto do link, e o gasto é da campanha da conta. Quem liga os dois é o número do anúncio ou do conjunto
 * de cada cadastro e, sem número conhecido, o texto (`pares`, de `journey_rel_match`).
 *
 * O gasto de uma campanha da conta não se divide no chute: fica na linha que trouxe mais cadastros dela. Uma linha pode levar o
 * de várias, e a que não leva nenhum sai com zero. Nulo é só a campanha de que não se sabe o gasto, e é o que `contaDoGasto`
 * separa: a conta não conhece nem metade dos cadastros dela. Gasto sem cadastro ganha a própria linha, como o lançado à mão já
 * ganhava. O total é a soma de tudo, a mesma do funil.
 *
 * As conversas seguem o gasto: mesma chave, mesma linha. Só aparecem quando alguma campanha tem, para a loja sem elas
 * receber o mesmo relatório de sempre. A sobra da campanha pode vir negativa: soma por chave, com piso em zero.
 */
export function comGastoDaJornada(
  r: RelatorioAnuncios,
  gastos: readonly GastoDaCampanha[],
  pares: readonly ParLido[],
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
  const centavosDe = new Map(chaves.map((c, i) => [c, centavos[i]]));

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
  const vindos = deQualCampanha(linhas, pares, (chave) => centavosDe.has(chave) || conversasDe.has(chave));
  const conhecidas = new Set<LinhaRelatorio>();
  const donas = new Map<string, { linha: LinhaRelatorio; n: number }>();
  for (const l of linhas) {
    const de = l.nivel === "campanha" && l.campanha !== null ? vindos.get(l.campanha) : undefined;
    if (!de || 2 * somar(de.values()) < l.cadastros) continue;
    conhecidas.add(l);
    for (const [chave, n] of de) {
      const atual = donas.get(chave);
      if (!atual || n > atual.n || (n === atual.n && l.vendido > atual.linha.vendido)) donas.set(chave, { linha: l, n });
    }
  }
  const levadas = new Map<LinhaRelatorio, string[]>();
  for (const [chave, { linha }] of donas) levadas.set(linha, [...(levadas.get(linha) ?? []), chave]);

  const comValores = (l: LinhaRelatorio, campanhas: readonly string[]): LinhaRelatorio => ({
    ...l,
    gasto: conhecidas.has(l) || campanhas.some((c) => centavosDe.has(c)) ? somar(campanhas.map((c) => centavosDe.get(c) ?? 0)) / 100 : null,
    ...(temConversa && { conversas: somar(campanhas.map((c) => conversasDe.get(c) ?? 0)) }),
  });
  const sozinhas = [...new Set([...chaves.filter((c) => centavosDe.get(c)! > 0), ...conversasDe.keys()])]
    .filter((c) => !donas.has(c))
    .map((c) => comValores({
      nivel: "campanha", campanha: (somas.get(c) ?? conversasPor.get(c)!).nome, conjunto: null, anuncio: null,
      cadastros: 0, foram: 0, entraram: 0, ja_membros: 0, compradores: 0, pedidos: 0, pedidos_por_email: 0, vendido: 0,
      gasto: null,
    }, [c]));

  return {
    ...r,
    total: {
      ...r.total,
      gasto: somar(centavos) / 100,
      ...(temConversa && { conversas: somar(conversasDe.values()) }),
    },
    linhas: [...linhas.map((l) => (l.nivel === "campanha" ? comValores(l, levadas.get(l) ?? []) : l)), ...sozinhas],
  };
}
