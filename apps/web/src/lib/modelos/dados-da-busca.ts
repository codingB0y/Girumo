/**
 * O dado estruturado (schema.org) que mais de um modelo escreve: o que o buscador lê além do HTML. Puro.
 *
 * Imagem sai sempre por `/_next/image`: o `robots.txt` barra `/api`, e o buscador não veria a foto.
 */
import { urlDaImagem } from "@/lib/bio/render/partes";

import { textoPuro } from "./rico/marcas";
import type { ContextoDaPagina, ValorDeFoto } from "./tipos";

export const ESQUEMA = "https://schema.org";

/** O caminho vira o endereço inteiro, no host desta página; null sem `url`. */
export const absoluto = (c: ContextoDaPagina, src: string | null | undefined): string | null =>
  src && c.url ? new URL(src, c.url).href : null;

/** O endereço inteiro de outra página da loja; null se ela não está no ar. */
export function enderecoNoAr(c: ContextoDaPagina, caminho: string): string | null {
  const no = c.url ? c.noAr(caminho) : null;
  return no === null ? null : absoluto(c, c.endereco(no));
}

/** Com 1200 px a foto pode sair grande no resultado; a da tela é menor. */
export const imagemDaBusca = (c: ContextoDaPagina, foto: ValorDeFoto | null | undefined): string | null =>
  absoluto(c, foto && "midia" in foto ? urlDaImagem(foto.midia, 1200) : null);

export const logoDaBusca = (c: ContextoDaPagina): string | null =>
  absoluto(c, c.marca.logo ? urlDaImagem(c.marca.logo, 384) : null);

/** O `@id` diz ao buscador que a loja da página inicial e a que assina os artigos são uma só; idem com o blog e cada artigo. */
export const idDaLoja = (inicio: string): string => `${inicio}#loja`;
export const idDoBlog = (url: string): string => `${url}#blog`;
export const idDoArtigo = (url: string): string => `${url}#artigo`;

export const instagramDaLoja = (c: ContextoDaPagina): string[] =>
  c.marca.instagram ? [`https://www.instagram.com/${c.marca.instagram}/`] : [];

/** A loja como quem publica. */
export function lojaQuePublica(c: ContextoDaPagina, nome: string) {
  const inicio = enderecoNoAr(c, "/");
  const logo = logoDaBusca(c);
  const redes = instagramDaLoja(c);
  return {
    "@type": "Organization",
    ...(inicio ? { "@id": idDaLoja(inicio), url: inicio } : {}),
    name: nome,
    ...(logo ? { logo: { "@type": "ImageObject", url: logo } } : {}),
    ...(redes.length ? { sameAs: redes } : {}),
  };
}

/** Onde a página fica no site; passo sem endereço entra só com o nome. */
export const trilha = (passos: readonly (readonly [nome: string, url: string | null])[]): object => ({
  "@context": ESQUEMA,
  "@type": "BreadcrumbList",
  itemListElement: passos.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, ...(item ? { item } : {}) })),
});

/** As perguntas da página, sem as marcas do texto; [] se nenhuma está completa. */
export function perguntasFrequentes(perguntas: readonly { pergunta: string; resposta: string }[]): object[] {
  const inteiras = perguntas
    .map((p) => ({ name: textoPuro(p.pergunta).trim(), text: textoPuro(p.resposta).trim() }))
    .filter((p) => p.name && p.text);
  if (!inteiras.length) return [];
  return [{
    "@context": ESQUEMA,
    "@type": "FAQPage",
    mainEntity: inteiras.map(({ name, text }) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })),
  }];
}
