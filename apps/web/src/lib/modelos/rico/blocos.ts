/**
 * O esquema dos blocos de um campo `rico` e o que se calcula deles. Puro: roda no navegador e no servidor.
 *
 * Todo objeto é estrito: tipo de bloco ou chave que não está aqui é recusado.
 */
import { z } from "zod";

import { lerVideo } from "@/lib/bio/video";

import type { BlocoRico } from "../tipos";
import { linkSeguro, linksDoTexto, textoComEspacoNasMarcas, textoPuro } from "./marcas";

/** O id é o caminho no Storage em base64url: passa de 100 caracteres. */
export const ID_DE_MIDIA_RE = /^[A-Za-z0-9_-]{1,200}$/;
export const EXEMPLO_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:webp|avif|jpg|png|svg)$/;
export const SKU_RE = /^[A-Za-z0-9._-]{1,64}$/;
/** O que vem depois do `#` no link de um trecho. */
export const ANCORA_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A de um print transcreve a conversa e a de um infográfico, os números dele: precisa caber inteira. */
export const ALT_MAX = 500;

export const LINK_RECUSADO = "Esse link não é aceito. Use https://, um endereço da sua loja, e-mail ou WhatsApp.";
export const linksAceitos = (texto: string): boolean => linksDoTexto(texto).every((d) => linkSeguro(d) !== null);

/** Texto que aceita marcas: link que `linkSeguro` recusa não é gravado. */
const marcado = (max: number) => z.string().max(max).refine(linksAceitos, LINK_RECUSADO);

const FOCO = z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).nullable().optional();
const FOTO = z.union([
  z.strictObject({ midia: z.string().regex(ID_DE_MIDIA_RE), foco: FOCO, alt: z.string().max(ALT_MAX) }),
  z.strictObject({ exemplo: z.string().regex(EXEMPLO_RE), foco: FOCO, alt: z.string().max(ALT_MAX).optional() }),
]);

/** "" = rascunho; o resto só o que a página toca, guardado como `lerVideo` escreve. */
const VIDEO = z.string().transform((v, ctx) => {
  const lido = v.trim() ? lerVideo(v)?.href : "";
  if (lido === undefined) ctx.addIssue({ code: "custom", message: "Use um link do YouTube, do Vimeo ou de um arquivo .mp4 ou .webm." });
  return lido ?? "";
});

export const BLOCO = z.discriminatedUnion("tipo", [
  z.strictObject({ tipo: z.literal("paragrafo"), texto: marcado(5000) }),
  z.strictObject({
    tipo: z.literal("subtitulo"), texto: marcado(200), nivel: z.union([z.literal(2), z.literal(3)]).optional(),
    ancora: z.string().max(80).regex(ANCORA_RE).optional(),
  }),
  z.strictObject({ tipo: z.literal("citacao"), texto: marcado(5000), autor: marcado(120).optional() }),
  z.strictObject({ tipo: z.literal("lista"), itens: z.array(marcado(2000)).max(50), ordenada: z.literal(true).optional() }),
  z.strictObject({
    tipo: z.literal("foto"), foto: FOTO.nullable(), legenda: marcado(500).optional(), meia: z.literal(true).optional(),
    ampliar: z.literal(true).optional(),
  }),
  z.strictObject({ tipo: z.literal("video"), video: VIDEO, capa: FOTO.nullable(), titulo: z.string().max(60), texto: z.string().max(80).optional() }),
  z.strictObject({
    tipo: z.literal("tabela"),
    cabecalho: z.array(marcado(120)).max(8),
    linhas: z.array(z.array(marcado(500)).max(8)).max(60),
  }),
  z.strictObject({
    tipo: z.literal("produto"), sku: z.union([z.literal(""), z.string().regex(SKU_RE)]), pecas: z.string().max(12).optional(),
    foto: FOTO.nullable().optional(), texto: marcado(500).optional(), compacto: z.literal(true).optional(), quantidade: z.string().max(60).optional(),
  }),
  z.strictObject({ tipo: z.literal("caixa"), estilo: z.enum(["nota", "etiqueta", "azul"]), titulo: marcado(120), itens: z.array(marcado(1000)).max(20) }),
  z.strictObject({ tipo: z.literal("chamada") }),
  z.strictObject({ tipo: z.literal("pergunta"), pergunta: marcado(300), resposta: marcado(2000) }),
]);

/** Os textos que o leitor vê, na ordem. Da foto, do vídeo, do produto e da chamada, só o que a loja escreveu neles. */
export function textosDoBloco(b: BlocoRico): string[] {
  switch (b.tipo) {
    case "paragrafo":
    case "subtitulo":
      return [b.texto];
    case "citacao":
      return [b.texto, b.autor ?? ""];
    case "lista":
      return b.itens;
    case "foto":
      return [b.legenda ?? ""];
    case "video":
      return [b.titulo, b.texto ?? ""];
    case "tabela":
      return [...b.cabecalho, ...b.linhas.flat()];
    case "caixa":
      return [b.titulo, ...b.itens];
    case "pergunta":
      return [b.pergunta, b.resposta];
    case "produto":
      return [b.quantidade ?? "", b.texto ?? ""];
    case "chamada":
      return [];
  }
}

/** Bloco de texto sem nada escrito. Foto, vídeo, produto e chamada contam como conteúdo. */
export function blocoVazio(b: BlocoRico): boolean {
  if (b.tipo === "foto" || b.tipo === "video" || b.tipo === "produto" || b.tipo === "chamada") return false;
  return textosDoBloco(b).every((t) => !t.trim());
}

/**
 * Conta como o blog de onde as lojas vêm: tudo o que fica entre espaços, e cada marca vale um. A `|` sozinha separa as
 * linhas da etiqueta e não aparece. `chamada` são os textos do convite, que moram fora do bloco.
 */
export function contarPalavras(blocos: readonly BlocoRico[], chamada: readonly string[] = []): number {
  return blocos
    .flatMap((b) => (b.tipo === "chamada" ? chamada : textosDoBloco(b)))
    .reduce((n, t) => n + textoComEspacoNasMarcas(t).split(/\s+/).filter((p) => p && p !== "|").length, 0);
}

export const minutosDeLeitura = (palavras: number): number => Math.max(1, Math.round(palavras / 200));

/** Posição do bloco → id da âncora, único no texto. O nome que o subtítulo guarda passa na frente dos tirados do título. */
export function ancorasDosSubtitulos(blocos: readonly BlocoRico[]): Map<number, string> {
  const ancoras = new Map<number, string>();
  const usadas = new Set<string>();
  blocos.forEach((b, i) => {
    if (b.tipo !== "subtitulo" || !b.ancora || usadas.has(b.ancora)) return;
    usadas.add(b.ancora);
    ancoras.set(i, b.ancora);
  });
  blocos.forEach((b, i) => {
    if (b.tipo !== "subtitulo" || ancoras.has(i)) return;
    const base = textoPuro(b.texto).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "secao";
    let id = base;
    for (let n = 2; usadas.has(id); n++) id = `${base}-${n}`;
    usadas.add(id);
    ancoras.set(i, id);
  });
  return ancoras;
}
