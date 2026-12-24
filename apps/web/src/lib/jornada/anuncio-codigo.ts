/**
 * O código fixo do anúncio que abre o WhatsApp direto: os nomes que a tela e o servidor repartem. Puro: a tela importa
 * daqui.
 */
import { comCodigo } from "./codigo";
import type { AnuncioDoPedido } from "./credito";

export const PLATAFORMAS = ["meta", "google", "tiktok", "outra"] as const;
export type Plataforma = (typeof PLATAFORMAS)[number];
/** Os nomes que `classificarEntrada` já dá ao canal. */
export const CANAL_DA_PLATAFORMA: Record<Plataforma, string> = { meta: "Meta", google: "Google", tiktok: "TikTok", outra: "Outro" };

export const LIMITE_DO_NOME = 200;
export const LIMITE_DA_MENSAGEM = 300;
/** Códigos por loja, contando os arquivados: nenhum se apaga. */
export const CODIGOS_POR_LOJA = 200;
export const MENSAGEM_SUGERIDA = "Oi! Vi o anúncio e quero saber mais.";

/** O da visita de anúncio no WhatsApp (`journey_talk_link`): só letras, que `novaChave` nunca sorteia. Não acha ninguém. */
export const CODIGO_DE_NINGUEM = "ZZZZZ";

/** A linha de `journey_ad_codes`, sem a loja. */
export type CodigoDeAnuncio = {
  code: string;
  platform: Plataforma;
  campaign: string;
  adset: string | null;
  ad: string | null;
  ad_id: string | null;
  message: string | null;
  created_at: string;
  archived_at: string | null;
};

/** O que o crédito guarda deste código. */
export function anuncioDoCodigo(c: CodigoDeAnuncio): AnuncioDoPedido {
  return { canal: CANAL_DA_PLATAFORMA[c.platform], campanha: c.campaign, conjunto: c.adset, anuncio: c.ad, anuncioId: c.ad_id };
}

/** A mensagem pronta que vai para o anúncio, com o código no fim. */
export function mensagemComCodigo(mensagem: string | null, codigo: string): string {
  return comCodigo(mensagem ?? "", codigo);
}

// ── Contrato das rotas `/api/jornada/codigos-de-anuncio` ──────────────────

/** Vendas pagas em que quem vende colou o código. */
export type VendasDoCodigo = { vendas30: number; valor30: number; vendas90: number; valor90: number };
export type CodigoComVendas = CodigoDeAnuncio & VendasDoCodigo;
/** Um anúncio já lido da plataforma, para escolher. */
export type AnuncioLido = { plataforma: Plataforma; campanha: string; conjunto: string | null; anuncio: string; anuncioId: string };
/** `GET`. */
export type ListaDeCodigos = { codigos: CodigoComVendas[]; anuncios: AnuncioLido[] };
/** `POST`; no `PATCH …/[codigo]` cada parte é opcional, e `arquivado` entra. */
export type CorpoDoCodigo = {
  plataforma: Plataforma;
  campanha: string;
  conjunto?: string | null;
  anuncio?: string | null;
  anuncioId?: string | null;
  mensagem?: string | null;
};
