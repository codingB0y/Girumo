/** O que o editor do texto em blocos calcula: bloco novo, marcas na seleção, tabela em texto e o que se colou. Puro. */
import type { BlocoRico } from "../tipos";
import { blocoVazio } from "./blocos";
import type { Colado } from "./colar";
import { lerMarcas } from "./marcas";

export type TipoDeBloco = BlocoRico["tipo"];

export const TIPOS_DE_BLOCO: readonly { tipo: TipoDeBloco; nome: string }[] = [
  { tipo: "paragrafo", nome: "Parágrafo" },
  { tipo: "subtitulo", nome: "Subtítulo" },
  { tipo: "citacao", nome: "Citação" },
  { tipo: "lista", nome: "Lista" },
  { tipo: "foto", nome: "Foto" },
  { tipo: "video", nome: "Vídeo" },
  { tipo: "tabela", nome: "Tabela" },
  { tipo: "produto", nome: "Produto" },
  { tipo: "caixa", nome: "Caixa" },
  { tipo: "chamada", nome: "Chamada" },
  { tipo: "pergunta", nome: "Pergunta" },
];

export function blocoNovo(tipo: TipoDeBloco): BlocoRico {
  switch (tipo) {
    case "paragrafo":
    case "subtitulo":
    case "citacao":
      return { tipo, texto: "" };
    case "lista":
      return { tipo, itens: [""] };
    case "foto":
      return { tipo, foto: null };
    case "video":
      return { tipo, video: "", capa: null, titulo: "" };
    case "tabela":
      return { tipo, cabecalho: [], linhas: [] };
    case "produto":
      return { tipo, sku: "" };
    case "caixa":
      return { tipo, estilo: "nota", titulo: "", itens: [] };
    case "chamada":
      return { tipo };
    case "pergunta":
      return { tipo, pergunta: "", resposta: "" };
  }
}

export type Marcacao = "**" | "*" | { link: string };
export type Marcado = { texto: string; inicio: number; fim: number };

/** Põe a marca em volta da seleção; `inicio` e `fim` devolvidos são a seleção depois. */
export function envolver(texto: string, inicio: number, fim: number, marca: Marcacao): Marcado {
  const antes = typeof marca === "string" ? marca : "[";
  // O destino de um link acaba no primeiro `)`.
  const depois = typeof marca === "string" ? marca : `](${marca.link.replaceAll(")", "%29")})`;
  const trecho = texto.slice(inicio, fim);
  if (!trecho.trim()) {
    const novo = `${texto.slice(0, inicio)}${antes}texto${depois}${texto.slice(fim)}`;
    return { texto: novo, inicio: inicio + antes.length, fim: inicio + antes.length + 5 };
  }
  // Uma marca não atravessa linhas (cada item de lista é um texto) nem encosta em espaço por dentro.
  const linhas = trecho.split("\n").map((linha) => {
    const [, esquerda, meio, direita] = /^(\s*)([\s\S]*?)(\s*)$/.exec(linha)!;
    return meio ? `${esquerda}${antes}${meio}${depois}${direita}` : linha;
  });
  const marcado = linhas.join("\n");
  const sobraEsquerda = trecho.length - trecho.trimStart().length;
  const sobraDireita = trecho.length - trecho.trimEnd().length;
  return {
    texto: texto.slice(0, inicio) + marcado + texto.slice(fim),
    inicio: inicio + sobraEsquerda + antes.length,
    fim: inicio + marcado.length - sobraDireita - depois.length,
  };
}

// ------------------------------------------------------------------- tabela

export type Tabela = { cabecalho: string[]; linhas: string[][] };

const COLUNAS_MAX = 8;
const LINHAS_DA_TABELA_MAX = 60;
const CABECALHO_MAX = 120;
const CELULA_MAX = 500;

const celulas = (linha: string): string[] => linha.split(/(?<!\\)\||\t/).map((c) => c.replaceAll("\\|", "|").trim());

/** Uma linha por linha, colunas separadas por `|` (ou tabulação, de planilha). A primeira é o cabeçalho. Não corta. */
export function linhasDaTabela(texto: string): Tabela {
  const [primeira, ...resto] = texto.split("\n").filter((l) => l.trim());
  return { cabecalho: primeira === undefined ? [] : celulas(primeira), linhas: resto.map(celulas) };
}

/** Por que o texto não cabe numa tabela; null = cabe. Quem digita é avisado: nada é cortado. */
export function recusaDaTabela(texto: string): string | null {
  const { cabecalho, linhas } = linhasDaTabela(texto);
  if ([cabecalho, ...linhas].some((l) => l.length > COLUNAS_MAX)) return `Não cabe: a tabela vai até ${COLUNAS_MAX} colunas.`;
  if (linhas.length > LINHAS_DA_TABELA_MAX) return `Não cabe: a tabela vai até ${LINHAS_DA_TABELA_MAX} linhas além do cabeçalho.`;
  if (cabecalho.some((c) => c.length > CABECALHO_MAX)) return `Não cabe: cada título de coluna vai até ${CABECALHO_MAX} caracteres.`;
  if (linhas.some((l) => l.some((c) => c.length > CELULA_MAX))) return `Não cabe: cada célula vai até ${CELULA_MAX} caracteres.`;
  return null;
}

/** O mesmo para um texto de um item por linha. */
export function recusaDasLinhas(texto: string, max: number, tamanho: number): string | null {
  const linhas = texto.split("\n");
  if (linhas.length > max) return `Não cabe: este bloco vai até ${max} linhas.`;
  return linhas.some((l) => l.length > tamanho) ? `Não cabe: cada linha vai até ${tamanho} caracteres.` : null;
}

export function textoDaTabela({ cabecalho, linhas }: Tabela): string {
  // Uma linha só de células vazias some ao reler; com a barra ela fica.
  return (cabecalho.length || linhas.length ? [cabecalho, ...linhas] : [])
    .map((l) => l.map((c) => c.replaceAll("|", "\\|")).join(" | ") || "|")
    .join("\n");
}

// ------------------------------------------------------------------- colar

/** O campo onde se cola: o texto dele, a seleção e o teto. */
export type OndeSeCola = { valor: string; inicio: number; fim: number; max: number };

/** Texto sem HTML que deve virar blocos: tem parágrafos separados por linha em branco, ou não cabe no campo. */
export function pedeBlocos(plano: string, { valor, inicio, fim, max }: OndeSeCola): boolean {
  const texto = plano.replace(/\r\n?/g, "\n");
  return /\n[^\S\n]*\n/.test(texto.trim()) || valor.length - (fim - inicio) + texto.length > max;
}

/** O colado tem mais do que um texto corrido: vale virar bloco em vez de colar como texto. */
export function temFormato({ blocos }: Colado): boolean {
  if (blocos.length !== 1) return blocos.length > 1;
  const [b] = blocos;
  return b.tipo !== "paragrafo" || lerMarcas(b.texto).some((n) => n.tipo !== "texto");
}

/**
 * `posicao` = o bloco onde se colou (vazio, dá o lugar; cheio, o novo entra depois); `null` = no fim. No teto, sobra do
 * que chegou.
 */
export function juntarColados(
  blocos: readonly BlocoRico[],
  posicao: number | null,
  novos: readonly BlocoRico[],
  max: number,
): { blocos: BlocoRico[]; entraram: number; cortados: number } {
  if (!novos.length) return { blocos: [...blocos], entraram: 0, cortados: 0 };
  let antes: readonly BlocoRico[];
  let depois: readonly BlocoRico[] = [];
  if (posicao === null) antes = blocos.every(blocoVazio) ? [] : blocos;
  else {
    antes = blocos.slice(0, blocoVazio(blocos[posicao]) ? posicao : posicao + 1);
    depois = blocos.slice(posicao + 1);
  }
  const cabem = novos.slice(0, Math.max(0, max - antes.length - depois.length));
  if (!cabem.length) return { blocos: [...blocos], entraram: 0, cortados: novos.length };
  return { blocos: [...antes, ...cabem, ...depois], entraram: cabem.length, cortados: novos.length - cabem.length };
}

export function avisoDoColado(entraram: number, fotosFora: number, cortados: number, semFoto = false): string {
  const frases = [
    entraram === 0 ? "Não veio texto para colar." : entraram === 1 ? "1 bloco entrou no texto." : `${entraram} blocos entraram no texto.`,
  ];
  if (fotosFora) {
    frases.push(`${fotosFora === 1 ? "1 foto ficou" : `${fotosFora} fotos ficaram`} de fora: ${semFoto ? "este texto não aceita foto" : "envie pelo bloco Foto"}.`);
  }
  if (cortados) frases.push("Parte do texto foi cortada por passar do limite. Confira o fim e as tabelas.");
  return frases.join(" ");
}
