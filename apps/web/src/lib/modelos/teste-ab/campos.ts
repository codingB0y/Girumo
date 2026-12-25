/**
 * O que um teste pode trocar: título ou texto de botão, curto e de uma linha. Puro: a tela e a rota usam o mesmo.
 * Promessa fica de fora porque pede a confirmação da loja; endereço, preço, foto e lista também.
 */
import { escondidasDoModelo } from "../campos";
import type { Modelo } from "../tipos";

export type CampoDoTeste = { campo: string; nome: string; parte: string; nomeDaParte: string; max: number };
export type CamposDoTeste = { ok: true; campos: CampoDoTeste[] } | { ok: false; motivo: string };
export type Variacoes = { ok: true; opcoes: string[] } | { ok: false; aviso: string };

export const VARIACOES_MAX = 2;

/**
 * Modelo que pede o contato no meio da própria página: só estas partes são vistas antes dele. Depois, quem lê já
 * converteu, e o teste não mediria nada.
 */
const ANTES_DO_CONTATO: Readonly<Record<string, readonly string[]>> = {
  quiz: ["abertura", "captura"],
  inicio: ["avisos", "topo", "chamada", "categorias", "vendidos", "videos", "prova", "confere"],
};

const TITULO_OU_BOTAO = /t[ií]tulo|bot[aã]o/i;
/** Mensagem pronta, endereço e preço ficam fora mesmo quando o nome do campo diz "título". */
const FORA_DO_TESTE = /mensagem|endere[cç]o|pre[cç]o/i;
/** Quebra de linha e qualquer outro caractere de controle. */
const DE_CONTROLE = /[\p{Cc}\u2028\u2029]/u;

export function camposDoTeste(m: Modelo, escondidas: readonly string[]): CamposDoTeste {
  if (m.filhos) {
    return { ok: false, motivo: "Essa página abre outras páginas embaixo dela, e por isso ainda não dá para testar." };
  }
  // Política e termos: uma variação poderia citar um dado vazio, e o texto de uma política não se sorteia.
  if (m.faltasDoTexto) return { ok: false, motivo: "Página de texto não entra em teste." };
  const fora = escondidasDoModelo(m, escondidas);
  const campos = m.partes
    .filter((p) => !fora.includes(p.id) && (!Object.hasOwn(ANTES_DO_CONTATO, m.id) || ANTES_DO_CONTATO[m.id].includes(p.id)))
    .flatMap((p) =>
      p.campos.flatMap((c) => {
        if (c.tipo !== "texto" || c.promessa || c.linhas) return [];
        const serve = (TITULO_OU_BOTAO.test(c.id) || TITULO_OU_BOTAO.test(c.nome)) && !FORA_DO_TESTE.test(c.id) && !FORA_DO_TESTE.test(c.nome);
        return serve ? [{ campo: c.id, nome: c.nome, parte: p.id, nomeDaParte: p.nome, max: c.max }] : [];
      }),
    );
  return campos.length ? { ok: true, campos } : { ok: false, motivo: "Essa página não tem título nem botão para testar." };
}

/** `opcoes[0]` é a publicada, do jeito que está; o resto são as variações, aparadas. */
export function lerVariacoes(publicada: string, pedidas: unknown, max: number): Variacoes {
  const aviso = (texto: string): Variacoes => ({ ok: false, aviso: texto });
  if (!publicada.trim()) return aviso("Esse campo está vazio na página publicada.");
  if (!Array.isArray(pedidas) || pedidas.length < 1 || pedidas.length > VARIACOES_MAX) {
    return aviso("Escreva uma ou duas opções.");
  }
  const opcoes = [publicada];
  const vistas = new Set([publicada.trim()]);
  for (const bruta of pedidas) {
    const texto = typeof bruta === "string" ? bruta.trim() : "";
    if (!texto) return aviso("Escreva o texto da opção.");
    if (DE_CONTROLE.test(texto)) return aviso("Use uma linha só.");
    if (texto.length > max) return aviso(`Use até ${max} caracteres.`);
    if (vistas.has(texto)) return aviso("As opções precisam ser diferentes entre si e da que está no ar.");
    vistas.add(texto);
    opcoes.push(texto);
  }
  return { ok: true, opcoes };
}
