/**
 * As prateleiras da Loja e o `id` de cada uma na página. A Loja desenha por aqui, e o Início lê por aqui para listar as
 * mesmas prateleiras e apontar para a altura de cada uma. Puro.
 */
import { valorDe } from "../campos";
import { textoCru } from "../partes";
import type { Conteudo, ItemDeLista } from "../tipos";

export const PRATELEIRAS_MAX = 4;
export const ID_DA_PRINCIPAL = "destaque";

export type PrateleiraDaLoja = { id: string; nome: string; skus: readonly string[] };

/** As prateleiras escritas abaixo da principal. O número do `id` é a posição na lista, com ou sem produto. */
export function prateleirasEscritas(conteudo: Conteudo): { id: string; de: ItemDeLista }[] {
  const lista = valorDe(conteudo, "prateleiras");
  const itens = Array.isArray(lista) ? (lista as ItemDeLista[]).filter((i) => typeof i === "object" && i !== null) : [];
  return itens.slice(0, PRATELEIRAS_MAX).map((de, i) => ({ id: `p-${i + 1}`, de }));
}

const skusDe = (c: Conteudo | ItemDeLista, campo: string): string[] => {
  const v = valorDe(c, campo);
  return Array.isArray(v) ? (v as unknown[]).filter((s): s is string => typeof s === "string") : [];
};

/** A principal e as demais, sem a parte escondida e sem a que não tem nome. Quem chama confere o estoque. */
export function prateleirasDaLoja(conteudo: Conteudo, escondidas: readonly string[]): PrateleiraDaLoja[] {
  const principal = {
    id: ID_DA_PRINCIPAL,
    nome: textoCru(conteudo, "destaque_bolha") || textoCru(conteudo, "destaque_menu") || textoCru(conteudo, "destaque_titulo"),
    skus: skusDe(conteudo, "destaque_produtos"),
  };
  const demais = prateleirasEscritas(conteudo).map(({ id, de }) => ({
    id,
    nome: textoCru(de, "bolha_nome") || textoCru(de, "menu") || textoCru(de, "titulo"),
    skus: skusDe(de, "produtos"),
  }));
  return [
    ...(escondidas.includes("destaque") ? [] : [principal]),
    ...(escondidas.includes("prateleiras") ? [] : demais),
  ].filter((p) => p.nome && p.skus.length);
}
