/** O que a tela Páginas sabe das páginas prontas (`GET /api/site`). Puro. */
import { FUNIS_PRONTOS } from "@/lib/jornada/funis";
import type { FunilPronto } from "@/lib/jornada/tipos";
import { lerMarca } from "@/lib/modelos/marca";
import type { ModeloDaGaleria, PaginaDaLista, RespostaDoSite } from "@/lib/modelos/painel-api";
import type { Marca } from "@/lib/modelos/tipos";

export type Prontas =
  | {
      tipo: "ok";
      modelos: ModeloDaGaleria[];
      paginas: PaginaDaLista[];
      /** Os dados da loja, para as miniaturas. */
      marca: Marca;
      /** O modelo que está sendo criado agora. */
      criando: string | null;
      erro: string | null;
      aoUsar: (modelo: string) => void;
    }
  | { tipo: "falhou"; aoTentarDeNovo: () => void };

export type LidaDoSite = ({ tipo: "ok" } & RespostaDoSite) | { tipo: "falhou" } | null;

/** `null` = a loja não tem as páginas prontas (ou não dá para saber): a tela fica como sempre foi. */
export function lerRespostaDoSite(status: number, corpo: unknown): LidaDoSite {
  const c = (typeof corpo === "object" && corpo !== null ? corpo : {}) as Partial<RespostaDoSite> & { ligado?: unknown };
  if (status === 200) {
    return Array.isArray(c.modelos) && Array.isArray(c.paginas) ? { tipo: "ok", modelos: c.modelos, paginas: c.paginas, marca: lerMarca(c.marca) } : null;
  }
  return c.ligado === true ? { tipo: "falhou" } : null;
}

export const nomeDoFunil = (funil: FunilPronto): string => FUNIS_PRONTOS.find((f) => f.chave === funil)?.nome ?? funil;

/** Os funis dos modelos, sem repetir, na ordem em que aparecem. */
export const grupoDosFunis = (modelos: readonly ModeloDaGaleria[]): FunilPronto[] => [...new Set(modelos.map((m) => m.funil))];

/** As páginas da loja como a tela mostra: o Início e o resto pelo endereço; os artigos à parte, na ordem da API. */
export function organizarPaginas(lidas: readonly PaginaDaLista[]): { paginas: PaginaDaLista[]; artigos: PaginaDaLista[] } {
  const paginas = lidas
    .filter((p) => p.modelo !== "artigo")
    .sort((a, b) => Number(b.caminho === "/") - Number(a.caminho === "/") || a.caminho.localeCompare(b.caminho, "pt-BR"));
  return { paginas, artigos: lidas.filter((p) => p.modelo === "artigo") };
}

export function resumoDosArtigos(artigos: readonly PaginaDaLista[]): string {
  const noAr = artigos.filter((p) => p.situacao === "no_ar").length;
  return `${artigos.length} ${artigos.length === 1 ? "artigo" : "artigos"}, ${noAr || "nenhum"} no ar`;
}
