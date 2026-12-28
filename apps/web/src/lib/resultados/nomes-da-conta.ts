/**
 * A aba Anúncios na loja com a Jornada: o link que só traz o número do conjunto ou do anúncio aparece com o nome que está na
 * conta de anúncios. O texto do link segue sendo a chave da linha, na tabela e na gaveta "Ver quem": aqui só muda o rótulo. Puro.
 */
import { numerosDoLink } from "@/lib/jornada/entrada";

import type { LinhaRelatorio, RelatorioAnuncios } from "./relatorio-anuncios";

type Nivel = "conjunto" | "anuncio";
const NUMERO: Record<Nivel, (l: LinhaRelatorio) => string> = {
  conjunto: (l) => numerosDoLink(null, l.conjunto),
  anuncio: (l) => numerosDoLink(l.anuncio, null),
};

/** Os números de que se quer o nome, uma vez cada. */
export function numerosSemNome(linhas: readonly LinhaRelatorio[]): string[] {
  return [...new Set(linhas.flatMap((l) => [NUMERO.conjunto(l), NUMERO.anuncio(l)]))].filter((n) => n !== "");
}

/**
 * O rótulo de cada linha do nível. Campanha duplicada na conta repete o nome dos conjuntos: quando duas linhas do mesmo lugar
 * sairiam iguais na tela, a que veio por número mostra o número junto, como a campanha repetida no funil.
 */
function rotulos(linhas: readonly LinhaRelatorio[], nivel: Nivel, nomes: ReadonlyMap<string, string>) {
  const lugar = (l: LinhaRelatorio, nome: string | null) => JSON.stringify([l.campanha, nivel === "anuncio" && l.conjunto, nome]);
  const vezes = new Map<string, number>();
  for (const l of linhas) {
    if (l.nivel !== nivel) continue;
    const aqui = lugar(l, nomes.get(NUMERO[nivel](l)) ?? l[nivel]);
    vezes.set(aqui, (vezes.get(aqui) ?? 0) + 1);
  }
  return (l: LinhaRelatorio) => {
    const numero = NUMERO[nivel](l);
    const nome = nomes.get(numero);
    return nome && (vezes.get(lugar(l, nome)) ?? 0) > 1 ? `${nome} (${numero})` : nome;
  };
}

/** `nomes`: do número para o nome (`nomesDosAnuncios`). Número que a conta não conhece fica como veio. */
export function comNomesDaConta(r: RelatorioAnuncios, nomes: ReadonlyMap<string, string>): RelatorioAnuncios {
  const doConjunto = rotulos(r.linhas, "conjunto", nomes);
  const doAnuncio = rotulos(r.linhas, "anuncio", nomes);
  return {
    ...r,
    linhas: r.linhas.map((l) => {
      const conjunto = doConjunto(l);
      const anuncio = doAnuncio(l);
      return conjunto || anuncio ? { ...l, nomes: { ...(conjunto && { conjunto }), ...(anuncio && { anuncio }) } } : l;
    }),
  };
}
