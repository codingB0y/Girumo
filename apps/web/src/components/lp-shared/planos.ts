import { TAMANHOS, zap, type Letra } from "@/components/home/conteudo";
import { planBySize, planShortLabel } from "@/lib/billing/plan-catalog";

/**
 * Os cartões das páginas de anúncio. Nome, preço e o que vem em cada tamanho são os da página principal
 * (`components/home/conteudo.ts`, que lê o catálogo): aqui nada é digitado.
 */
export interface PlanoDeAnuncio {
  letra: Letra;
  nome: string;
  preco: number;
  resumo: string;
  soma?: string;
  itens: readonly string[];
  recomendado: boolean;
  /** `false` = fechado com a gente: não tem teste de 7 dias nem assinatura sozinha. */
  temTeste: boolean;
}

export const PLANOS_DE_ANUNCIO: readonly PlanoDeAnuncio[] = TAMANHOS.map(({ letra, nome, preco, resumo, soma, itens }) => ({
  letra,
  nome,
  preco,
  resumo,
  soma,
  itens,
  recomendado: letra === "m",
  temTeste: planBySize(letra)?.sale === "trial",
}));

export function linkDoPlano({ letra }: Pick<PlanoDeAnuncio, "letra">): string {
  return zap(`Olá! Quero saber do ${planShortLabel({ size: letra })} da Girumo.`);
}
