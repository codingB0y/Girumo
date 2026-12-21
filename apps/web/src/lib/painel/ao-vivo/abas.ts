/** As abas da Início "Ao vivo" no celular (spec 2026-10-02, PR 6). Eram três até a Oferta Relâmpago sair. */
export type Aba = "postando" | "grupos";
export const ABAS: readonly Aba[] = ["postando", "grupos"];

/** Valor de `?aba=`: só as abas que existem valem; qualquer outra coisa cai na regra da aba inicial. */
export function abaDaUrl(valor: string | null): Aba | null {
  return ABAS.find((a) => a === valor) ?? null;
}

/** Quem pede atenção primeiro: post saindo, senão o mapa. */
export function abaInicial(e: { postSaindo: boolean }): Aba {
  return e.postSaindo ? "postando" : "grupos";
}

export type ContadoresDasAbas = Record<Aba, string | null>;

export function contadoresDasAbas(e: {
  post: { entregues: number; total: number; saindo: boolean } | null;
  grupos: number;
}): ContadoresDasAbas {
  return {
    postando: e.post?.saindo ? `${e.post.entregues}/${e.post.total}` : null,
    grupos: e.grupos > 0 ? String(e.grupos) : null,
  };
}

/** Query string com `aba` trocada; as outras chaves ficam, e as sem valor (`ao-vivo`) continuam nuas, sem `=`. */
export function buscaComAba(search: string, aba: Aba): string {
  const partes = [...new URLSearchParams(search)]
    .filter(([chave]) => chave !== "aba")
    .map(([chave, valor]) => (valor ? `${encodeURIComponent(chave)}=${encodeURIComponent(valor)}` : encodeURIComponent(chave)));
  return `?${[...partes, `aba=${aba}`].join("&")}`;
}
