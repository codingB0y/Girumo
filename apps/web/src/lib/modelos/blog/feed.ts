/**
 * O feed do blog (Atom), em `<blog>/feed.xml` no domínio do site: é por ele que o buscador e o leitor de feeds acham o artigo
 * novo sem abrir a lista. Puro.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { trocarLojaEMes } from "../contexto";
import type { ArtigoNaLista, Marca } from "../tipos";

export type DadosDoFeed = {
  /** `https://<domínio do site>`. */
  site: string;
  /** O caminho da página do blog. */
  blog: string;
  /** O que ela diz de si na busca. */
  titulo: string;
  descricao: string;
  marca: Marca;
  /** Só os que a busca pode mostrar, na ordem da lista. */
  artigos: readonly ArtigoNaLista[];
  /** O dia do feed enquanto não há artigo. */
  publicadaEm: string | null;
};

/** Os mais novos; todos os outros estão no `sitemap.xml`. */
const ARTIGOS_MAX = 100;

/** Onde o Google lê o feed assim que a loja publica (WebSub): é por ele que o artigo novo chega sem esperar a próxima visita. */
export const HUB_DO_FEED = "https://pubsubhubbub.appspot.com/";

export const caminhoDoFeed = (blog: string): string => `${blog === "/" ? "" : blog}/feed.xml`;

/** Caractere de controle (a quebra de linha que vem do Word) não existe em XML: um só faz o arquivo inteiro ser recusado. */
const paraXml = (v: string): string => escapeHtml(v.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, " "));

export function feedDoBlog(d: DadosDoFeed): string {
  const texto = (v: string) => paraXml(trocarLojaEMes(v, d.marca));
  const pagina = d.site + d.blog;
  const artigos = d.artigos.slice(0, ARTIGOS_MAX).map((a) => ({ ...a, url: d.site + a.caminho, mudou: Date.parse(a.atualizadoEm ?? a.publicadoEm) }));
  const mudou = artigos.length ? Math.max(...artigos.map((a) => a.mudou)) : Date.parse(d.publicadaEm ?? "") || 0;
  const quando = (instante: number | string) => new Date(instante).toISOString();
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="pt-BR">',
    `<title>${texto(d.titulo)}</title>`,
    ...(d.descricao ? [`<subtitle>${texto(d.descricao)}</subtitle>`] : []),
    `<link rel="self" href="${d.site}${caminhoDoFeed(d.blog)}"/>`,
    `<link rel="hub" href="${HUB_DO_FEED}"/>`,
    `<link rel="alternate" type="text/html" href="${pagina}"/>`,
    `<id>${pagina}</id>`,
    `<updated>${quando(mudou)}</updated>`,
    `<author><name>${texto("{loja}")}</name></author>`,
    ...artigos.flatMap((a) => [
      "<entry>",
      `<title>${texto(a.titulo)}</title>`,
      `<link href="${a.url}"/>`,
      `<id>${a.url}</id>`,
      `<published>${quando(a.publicadoEm)}</published>`,
      `<updated>${quando(a.mudou)}</updated>`,
      ...(a.texto ? [`<summary>${texto(a.texto)}</summary>`] : []),
      "</entry>",
    ]),
    "</feed>",
    "",
  ].join("\n");
}
