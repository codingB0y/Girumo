// apps/web/src/lib/chat/aparencia-painel.ts
import { getPublicSiteUrl } from "@/lib/brand";
import type { Aparencia, OrigemDaVisita } from "@/lib/chat/tipos";
import { lerDaConversa, type DoCarregador } from "@/lib/chat/widget/mensagens";
import { contrastRatio, parseHex } from "@/lib/pages/palette";

/**
 * Regras puras da aba Aparência do chat (PR 9). Roda no navegador e nos testes: sem zod e sem
 * `server-only`.
 */

/** O iframe da prévia: o `PAINEL` do PR 5 (372 × 560, vão de 12 e botão de 60) com a borda de 16 px. */
export const TAMANHO_DA_PREVIA = { largura: 404, altura: 664 } as const;

/** "Abrir o chat sozinho depois de 20 segundos na página" (mockup): o valor ao ligar a caixa. */
export const ABRIR_SOZINHO_PADRAO = 20;

/** O texto em cima da cor tem de chegar a isto com pelo menos uma das duas cores de texto da conversa. */
export const CONTRASTE_MINIMO = 4.5;

/** As duas cores de texto que a conversa escolhe por contraste (`textoSobre`, PR 5). */
export const TEXTOS_SOBRE_A_COR = ["#FFFFFF", "#142A44"] as const;

export const AVISO_DE_CONTRASTE = "O texto em cima desta cor fica difícil de ler. Escolha um tom mais escuro ou mais claro.";

export const ROTULO_DA_LETRA: Readonly<Record<Aparencia["letra"], string>> = {
  sistema: "Padrão do aparelho",
  lexend: "Lexend",
  manrope: "Manrope",
  jost: "Jost",
};

/** Aviso quando nem o branco nem o escuro da conversa ficam legíveis em cima da cor; `null` se está bom. */
export function avisoDeContraste(cor: string): string | null {
  const fundo = parseHex(cor);
  if (!fundo) return null;
  const melhor = Math.max(...TEXTOS_SOBRE_A_COR.map((t) => contrastRatio(parseHex(t)!, fundo)));
  return melhor < CONTRASTE_MINIMO ? AVISO_DE_CONTRASTE : null;
}

/** As iniciais que o chat mostra sem foto: a primeira letra das duas primeiras palavras (a mesma regra da conversa). */
export function iniciais(nome: string): string {
  return nome
    .trim()
    .split(/\s+/)
    .filter((p) => p !== "")
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
}

/**
 * O endereço guardado em `aparencia.foto`: a mídia pública da bio (`kind` `lp-logo`) servida no `www`.
 * Para o documento do chat (no `www`) é `img-src 'self'`.
 */
export function urlDaFoto(idDaMidia: string, site: string = getPublicSiteUrl()): string {
  return `${site}/api/p/media/${encodeURIComponent(idDaMidia)}`;
}

/**
 * O `src` da miniatura no painel. A foto do `www` vira o caminho relativo (o `/api/p/media` responde
 * também em `app.`, e a CSP do painel só deixa imagem da própria origem e do Supabase).
 */
export function fotoNoPainel(foto: string | null, site: string = getPublicSiteUrl()): string | null {
  if (!foto) return null;
  const prefixo = `${site}/api/p/media/`;
  return foto.indexOf(prefixo) === 0 ? `/api/p/media/${foto.slice(prefixo.length)}` : foto;
}

/** O rótulo da caixa acompanha o número: "Abrir o chat sozinho depois de 20 segundos na página". */
export function textoDoAbrirSozinho(segundos: number | null): string {
  return `Abrir o chat sozinho depois de ${segundos ?? ABRIR_SOZINHO_PADRAO} segundos na página`;
}

/** A prévia não vem de anúncio nenhum. */
export const ORIGEM_VAZIA: OrigemDaVisita = {
  pagina: null,
  entrada: null,
  referrer: null,
  utm: { source: null, medium: null, campaign: null, content: null, term: null },
  fbclid: null,
  gclid: null,
  fbc: null,
  fbp: null,
};

/** A origem do documento da prévia, para conferir quem fala e para onde mandar. `null` se a URL não serve. */
export function origemDaPrevia(url: string, base: string): string | null {
  try {
    const u = new URL(url, base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** A conversa avisou que carregou (a única mensagem que ela manda com `"*"`). */
export function ehPronto(dado: unknown): boolean {
  return lerDaConversa(dado)?.tipo === "pronto";
}

export function mensagemDeAparencia(aparencia: Aparencia): DoCarregador {
  return { girumoChat: 1, tipo: "aparencia", aparencia };
}

/**
 * Depois do `pronto`, o painel faz o papel do carregador: `ola` (computador, sem anúncio, na largura da
 * prévia), `abrir` (a prévia mostra o chat aberto, com o balão embaixo) e a aparência da edição.
 */
export function mensagensDoInicio(aparencia: Aparencia): DoCarregador[] {
  return [
    { girumoChat: 1, tipo: "ola", origem: ORIGEM_VAZIA, celular: false, inline: false, largura: TAMANHO_DA_PREVIA.largura },
    { girumoChat: 1, tipo: "abrir", contexto: null },
    mensagemDeAparencia(aparencia),
  ];
}
