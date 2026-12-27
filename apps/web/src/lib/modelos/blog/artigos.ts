/**
 * O que se calcula dos artigos de uma loja: a data que vale, a ordem da lista, o "continue lendo" e o endereço que sai
 * do título. Puro: roda na rota, na publicação e no editor.
 */
import { conteudoSeguro, valorDe } from "../campos";
import { blocoVazio, contarPalavras, minutosDeLeitura } from "../rico/blocos";
import { textoPuro } from "../rico/marcas";
import type { ArtigoNaLista, BlocoRico, Conteudo, DatasDoArtigo, ItemDeLista, ValorDeFoto } from "../tipos";
import { PARTES_DO_ARTIGO } from "./campos-artigo";

const FUSO = "America/Sao_Paulo";

/** `dd/mm/aaaa` ou `d/m/aaaa` (o campo `data`, de texto que veio de outro site) → meio-dia daquele dia. null = não é data. */
export function dataDoCampo(texto: string): string | null {
  const achado = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto.trim());
  if (!achado) return null;
  const [dia, mes, ano] = [achado[1].padStart(2, "0"), achado[2].padStart(2, "0"), achado[3]];
  const d = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)));
  // 31/02 vira março: não é a data que a loja escreveu.
  return d.getUTCMonth() === Number(mes) - 1 && d.getUTCDate() === Number(dia) ? `${ano}-${mes}-${dia}T12:00:00-03:00` : null;
}

const instante = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);

/** `publicado_em` é do relógio do servidor e a data da versão, do banco: a folga entre os dois. */
const FOLGA_DOS_RELOGIOS = 5 * 60_000;

/**
 * `primeira` = `site_pages.seo.publicado_em`, gravado uma vez só. `publicadaEm` = a versão no ar, que é a atualização;
 * menos na estreia: o artigo que veio de outro site não mudou só porque trocou de casa. `atualizado` = o que a loja
 * escreveu, para esse mesmo artigo.
 */
export function datasDoArtigo(
  o: { data: string; atualizado?: string; primeira: unknown; publicadaEm: string | null },
): DatasDoArtigo | null {
  const depois = instante(o.publicadaEm);
  const primeira = instante(o.primeira);
  const escrita = dataDoCampo(o.data);
  // O meio-dia de um dia que ainda não chegou na hora de publicar vira a hora de publicar: nada sai no futuro.
  const publicadoEm = (escrita && depois && Date.parse(escrita) > Date.parse(depois) ? depois : escrita)
    ?? primeira ?? depois;
  if (!publicadoEm) return null;
  const estreia = primeira && depois && Date.parse(depois) - Date.parse(primeira) < FOLGA_DOS_RELOGIOS;
  const revista = dataDoCampo(o.atualizado ?? "");
  // A mais nova das que valem; a escrita não passa da versão no ar, para nada sair no futuro.
  const atualizadoEm = [estreia ? null : depois, revista && (!depois || Date.parse(revista) <= Date.parse(depois)) ? revista : null]
    .reduce((maior: string, d) => (d && Date.parse(d) > Date.parse(maior) ? d : maior), publicadoEm);
  return { publicadoEm, atualizadoEm };
}

const POR_EXTENSO = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "numeric", month: "long", year: "numeric" });
const DO_CALENDARIO = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" });
/** `31 de outubro de 2026`. */
export const diaPorExtenso = (iso: string): string => POR_EXTENSO.format(new Date(iso));
/** `2026-10-31`, para o `<time datetime>`. */
export const diaDoCalendario = (iso: string): string => DO_CALENDARIO.format(new Date(iso));

/** Os textos do convite do meio do texto, como a página mostra: sem título ele some, sem destino some o segundo botão. */
function textosDaChamada(conteudo: Conteudo): string[] {
  const texto = (campo: string) => {
    const v = valorDe(conteudo, campo);
    return typeof v === "string" ? v : "";
  };
  if (!texto("chamada_titulo").trim()) return [];
  return [texto("chamada_titulo"), texto("chamada_texto"), texto("chamada_botao"), valorDe(conteudo, "chamada_destino2") ? texto("chamada_botao2") : ""];
}

/** As palavras do texto, com o convite do meio e sem as perguntas do fim, o título delas e o resumo: é o que conta no tempo de leitura. */
export function palavrasDoArtigo(conteudo: Conteudo): number {
  const corpo = valorDe(conteudo, "corpo");
  const blocos = Array.isArray(corpo) ? (corpo as BlocoRico[]).filter((b) => !blocoVazio(b)) : [];
  const daPergunta = (i: number) => blocos[i]?.tipo === "pergunta";
  return contarPalavras(
    blocos.filter((b, i) => !daPergunta(i) && !(b.tipo === "subtitulo" && daPergunta(i + 1))), textosDaChamada(conteudo));
}

export const minutosDoArtigo = (conteudo: Conteudo): number => minutosDeLeitura(palavrasDoArtigo(conteudo));

/**
 * O que a lista lê de um artigo no ar: só os campos do cartão, nunca o texto. Os minutos vêm prontos de
 * `busca.minutos`, contados ao publicar.
 */
export type ArtigoLido = {
  caminho: string;
  campos: Record<string, unknown>;
  publicadaEm: string | null;
  busca: Record<string, unknown>;
};

/** Os resumos, do mais novo para o mais velho: dia da publicação, depois o primeiro dia no ar, depois o endereço. */
export function resumirArtigos(lidos: readonly ArtigoLido[]): ArtigoNaLista[] {
  const linhas = lidos.map((a) => {
    const c = conteudoSeguro({ partes: PARTES_DO_ARTIGO }, a.campos);
    const linha = (campo: string) => {
      const v = valorDe(c, campo);
      return typeof v === "string" ? v.trim() : "";
    };
    const datas = datasDoArtigo({ data: linha("data"), atualizado: linha("atualizado"), primeira: a.busca.publicado_em, publicadaEm: a.publicadaEm });
    const publicadoEm = datas?.publicadoEm ?? new Date(0).toISOString();
    const minutos = a.busca.minutos;
    const autorFoto = valorDe(c, "autor_foto") as ValorDeFoto | null;
    const capa = (valorDe(c, "capa") as ValorDeFoto | null) ?? null;
    const escolhida = typeof a.busca.imagem === "string" ? a.busca.imagem.trim() : "";
    const imagemDoLink = escolhida || (capa && "midia" in capa ? capa.midia : "");
    const resumo: ArtigoNaLista = {
      caminho: a.caminho,
      titulo: linha("titulo"),
      texto: linha("texto"),
      categoria: linha("categoria"),
      autor: linha("autor"),
      ...(autorFoto ? { autorFoto } : {}),
      capa,
      ...(imagemDoLink ? { imagemDoLink } : {}),
      publicadoEm,
      ...(datas ? { atualizadoEm: datas.atualizadoEm } : {}),
      minutos: typeof minutos === "number" && Number.isInteger(minutos) && minutos > 0 ? minutos : 1,
    };
    return { resumo, dia: diaDoCalendario(publicadoEm), primeiro: Date.parse(instante(a.busca.publicado_em) ?? a.publicadaEm ?? publicadoEm) };
  });
  linhas.sort((a, b) =>
    b.dia.localeCompare(a.dia) || b.primeiro - a.primeiro || (a.resumo.caminho < b.resumo.caminho ? -1 : 1));
  return linhas.map((l) => l.resumo);
}

export const continuarLendo = (artigos: readonly ArtigoNaLista[], caminho: string): ArtigoNaLista[] =>
  artigos.filter((a) => a.caminho !== caminho).slice(0, 3);

const chaveDoAssunto = (assunto: string): string => assunto.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

/** O "continue lendo" do artigo: os do mesmo assunto na frente; dentro de cada grupo, a ordem da lista (mais novo antes). */
export function relacionadosDoArtigo(artigos: readonly ArtigoNaLista[], caminho: string, assunto: string): ArtigoNaLista[] {
  const chave = chaveDoAssunto(assunto);
  const irmao = (a: ArtigoNaLista) => Number(chave !== "" && chaveDoAssunto(a.categoria) === chave);
  return continuarLendo([...artigos].sort((a, b) => irmao(b) - irmao(a)), caminho);
}

const caminhoEscolhido = (item: unknown): string | null => {
  const link = (item as { artigo?: { tipo?: unknown; caminho?: unknown } | null } | null)?.artigo;
  return link?.tipo === "pagina" && typeof link.caminho === "string" ? link.caminho : null;
};

/** O mais novo de cada assunto que `escolhidos` ainda não traz. */
function umDeCadaAssunto(artigos: readonly ArtigoNaLista[], escolhidos: readonly ArtigoNaLista[]): ArtigoNaLista[] {
  const vistos = new Set(escolhidos.map((a) => chaveDoAssunto(a.categoria)));
  return artigos.filter((a) => {
    const chave = chaveDoAssunto(a.categoria);
    return !vistos.has(chave) && vistos.add(chave);
  });
}

/**
 * Os três do bloco do blog: os que a loja escolheu (`artigos`), na ordem dela, completados com o mais novo de cada
 * assunto e, faltando assunto, com os mais novos. `noAr` leva o endereço antigo ao de agora.
 */
export function artigosDoBloco(
  artigos: readonly ArtigoNaLista[], conteudo: Conteudo, noAr: (caminho: string) => string | null, caminho: string,
): ArtigoNaLista[] {
  const itens = valorDe(conteudo, "artigos");
  const escolhidos = (Array.isArray(itens) ? (itens as unknown[]) : []).flatMap((item) => {
    const pedido = caminhoEscolhido(item);
    const atual = pedido && noAr(pedido);
    return artigos.find((a) => a.caminho === atual) ?? [];
  });
  const outros = artigos.filter((a) => a.caminho !== caminho);
  return continuarLendo([...new Set([...escolhidos, ...umDeCadaAssunto(outros, escolhidos), ...outros])], caminho);
}

/** A prévia não tem o mapa do site: o artigo que mudou de endereço é trocado antes de montar a página. */
export function comArtigosNoEnderecoNovo(conteudo: Conteudo, redirecionamentos: Readonly<Record<string, string>> = {}): Conteudo {
  const itens = valorDe(conteudo, "artigos");
  if (!Array.isArray(itens)) return conteudo;
  return {
    ...conteudo,
    artigos: (itens as ItemDeLista[]).map((item) => {
      const pedido = caminhoEscolhido(item);
      return pedido && Object.hasOwn(redirecionamentos, pedido)
        ? { ...item, artigo: { tipo: "pagina" as const, caminho: redirecionamentos[pedido]! } }
        : item;
    }),
  };
}

/** Onde o rascunho novo nasce; o primeiro publicar troca pelo endereço do título. */
export const CAMINHO_DE_RASCUNHO = "/blog/novo-artigo";
export const ehCaminhoDeRascunho = (caminho: string): boolean => /^\/blog\/novo-artigo(-\d+)?$/.test(caminho);

/** Cabe em `/blog/<slug>-999`, com o teto de 120 de `site_pages.path`. */
const SLUG_MAX = 100;

/** O pedaço do endereço que sai do título; "" se não sobrar letra nem número. */
export function slugDoTitulo(titulo: string): string {
  return textoPuro(titulo)
    .normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, SLUG_MAX)
    .replace(/-$/, "");
}
