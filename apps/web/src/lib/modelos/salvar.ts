/**
 * Salvamento do editor quando o pedido não volta como esperado: resposta perdida e saída da tela com mudança por
 * gravar. Puro, como `editor.ts`.
 */
import { escondidasDoModelo, esquemaDoModelo } from "./campos";
import { errosDoRascunho, type Rascunho, type SituacaoDoSalvar } from "./editor";
import type { CorpoDoPatchSite } from "./painel-api";
import type { Modelo } from "./tipos";

/** O PATCH pode ter gravado sem o navegador saber: sem resposta (`null`), 5xx, ou 2xx que não se deixa ler. */
export function resultadoDesconhecido(status: number | null, deuCerto: boolean): boolean {
  return status === null || status >= 500 || (status >= 200 && status < 300 && !deuCerto);
}

/** JSON com as chaves em ordem: o banco não devolve na ordem em que recebeu. */
const emOrdem = (v: unknown): string =>
  JSON.stringify(v, (_, x: unknown) =>
    typeof x === "object" && x !== null && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  );

/** O rascunho como o PATCH o grava. */
function comoGravado(modelo: Modelo, conteudo: unknown, escondidas: readonly string[]): string | null {
  const lido = esquemaDoModelo(modelo).safeParse(conteudo);
  return lido.success ? emOrdem([lido.data, escondidasDoModelo(modelo, escondidas)]) : null;
}

/**
 * Depois de um 409 que veio após resposta desconhecida: se o banco está uma versão à frente da enviada e guarda
 * exatamente um dos envios sem resposta, quem salvou fomos nós. Devolve esse envio; `null` = conflito de verdade.
 */
export function gravacaoPerdida(
  modelo: Modelo,
  perdidos: readonly Rascunho[],
  revEnviado: number,
  pagina: { rev: number; rascunho: unknown; escondidas: readonly string[] },
): Rascunho | null {
  if (pagina.rev !== revEnviado + 1) return null;
  const gravado = comoGravado(modelo, pagina.rascunho, pagina.escondidas);
  if (gravado === null) return null;
  return perdidos.find((p) => comoGravado(modelo, p.conteudo, p.escondidas) === gravado) ?? null;
}

export type EstadoAoSair = {
  modelo: Modelo | null;
  atual: Rascunho | null;
  salvo: Rascunho | null;
  situacao: SituacaoDoSalvar;
  emVoo: boolean;
  /** "Sair sem salvar" ou página excluída. */
  descartado: boolean;
  rev: number;
};

/** Acima disto o navegador recusa `keepalive`. */
const MAXIMO_DO_KEEPALIVE = 60_000;

/** O último PATCH de quem sai da tela sem passar pela pergunta (Voltar do navegador). `null` = não mandar. */
export function envioAoSair(e: EstadoAoSair): { corpo: string; keepalive: boolean } | null {
  const { modelo, atual, salvo } = e;
  if (!modelo || !atual || atual === salvo || e.emVoo || e.descartado || e.situacao === "conflito") return null;
  if (errosDoRascunho(modelo, atual.conteudo).length) return null;
  const pedido: CorpoDoPatchSite = { rev: e.rev, rascunho: atual.conteudo, escondidas: atual.escondidas };
  const corpo = JSON.stringify(pedido);
  return { corpo, keepalive: new TextEncoder().encode(corpo).length < MAXIMO_DO_KEEPALIVE };
}
