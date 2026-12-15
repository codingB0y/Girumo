// apps/web/src/lib/chat/instalar.ts
import { getPublicSiteUrl } from "@/lib/brand";
import { normalizarDominio } from "@/lib/chat/dominios";
import { MAX_DOMINIOS } from "@/lib/chat/painel";
import type { Ajustes } from "@/lib/chat/tipos";
import { normalizeWhatsappBR } from "@/lib/pages/phone";
import { conferidoHa } from "@/lib/painel/grupos";

/**
 * Regras puras da aba Instalar do chat (PR 9) e o formato da `GET /api/chat-do-site/[id]/instalacao`.
 * Roda no navegador e nos testes: sem zod e sem `server-only`.
 */

/** Um site autorizado e a última conversa recebida dali (`chat_sessions.embed_origin`); `null` = nenhuma. */
export type SiteDaInstalacao = { dominio: string; ultimaConversa: string | null };
/** Campanha da loja com pixel e token da API de Conversões: pode emprestar os dois ao Lead do servidor. */
export type CampanhaComPixel = { id: string; nome: string };
/** Link mestre de uma campanha (o `/r/<slug>`): o destino `grupo` guarda o `id`. */
export type LinkDeCampanha = { id: string; campanhaId: string; nome: string; mandaLeadNoLink: boolean };
/** `contaDeServico`: o e-mail que a loja adiciona no Google Ads; `null` = esta instalação não tem a credencial. Nunca a chave. */
export type GoogleAdsDaInstalacao = { contaDeServico: string | null };
export type RespostaDaInstalacao = {
  sites: SiteDaInstalacao[];
  campanhasComPixel: CampanhaComPixel[];
  links: LinkDeCampanha[];
  googleAds: GoogleAdsDaInstalacao;
};

export const TEXTO_DA_INSTALACAO = {
  siteInvalido: "Endereço de site inválido. Use só o domínio, como loja-exemplo.com.br.",
  siteRepetido: "Esse site já está na lista.",
  sitesDemais: `No máximo ${MAX_DOMINIOS} sites.`,
  numeroInvalido: "Número inválido. Use DDD e número, como (11) 90000-0000.",
  semNumero: "Coloque o número que recebe: sem ele o chat não publica.",
  semLink: "Escolha o grupo: sem ele o chat não publica.",
  semLinksNaLoja: "Nenhuma campanha da loja tem link rastreado ainda. Crie a campanha antes.",
  leadEmDobro:
    "A campanha deste grupo já manda o Lead quando a pessoa toca no link. Com o pixel do chat ligado, o Meta conta a mesma pessoa duas vezes. Desligue “Disparar o evento no clique do link” nas integrações da campanha, ou desligue o pixel aqui.",
  semCampanhaComPixel:
    "Nenhuma campanha da loja tem pixel e token da API de Conversões. Configure nas integrações de uma campanha para mandar o Lead pelo servidor.",
  escolhaACampanha: "Escolha a campanha do pixel: sem ela o Lead não vai pelo servidor.",
  campanhaSemPixel: "A campanha escolhida não tem mais pixel e token. Escolha outra.",
  siteFaltaSalvar: "Falta salvar",
  siteNovoPorSalvar: "O chat só abre no site novo depois de salvar.",
  siteRemovidoPorSalvar: "O site removido continua valendo até você salvar.",
  googleAdsPelaMetade: "Preencha os dois campos para o envio funcionar.",
  semConversaNoTeste: "Cole a linha no site e responda o chat por lá: a conversa aparece aqui.",
} as const;

/** O que o lojista cola antes do `</body>` (decisão 1 do índice: sempre o `www`). */
export function linhaDeInstalacao(publicId: string, site: string = getPublicSiteUrl()): string {
  return `<script async src="${site}/chat/w.js" data-girumo-chat="${publicId}"></script>`;
}

/** O bloco do chat encaixado na página (PR 6; altura por `data-altura`, de 320 a 2000, padrão 640). */
export const CODIGO_DO_ENCAIXE = "<div data-girumo-chat-inline></div>";
/** Um botão da loja que abre a conversa; `data-girumo-chat-contexto` vai junto como "Interesse". */
export const CODIGO_DO_BOTAO = '<button type="button" data-girumo-chat-abrir data-girumo-chat-contexto="Kit Verão">Fale com a gente</button>';

/** O texto pronto de "Mandar para quem cuida do site". */
export function textoParaQuemCuidaDoSite(linha: string, dominios: readonly string[]): string {
  const sites =
    dominios.length > 0
      ? `O chat só abre nestes endereços: ${dominios.join(", ")}.`
      : "Me avise o endereço do site: o chat só abre nos endereços que eu cadastrar.";
  return [
    "Oi! Preciso colocar o chat da loja no site.",
    "É só colar esta linha antes de </body>, em todas as páginas onde o chat pode aparecer:",
    "",
    linha,
    "",
    sites,
    "Para o chat ficar dentro de uma página, coloque <div data-girumo-chat-inline></div> onde ele deve aparecer.",
  ].join("\n");
}

/** WhatsApp sem número (a pessoa escolhe o contato) e e-mail sem destinatário, os dois com o texto. */
export function linksParaMandar(texto: string): { whatsapp: string; email: string } {
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(texto)}`,
    email: `mailto:?subject=${encodeURIComponent("Chat da loja no site")}&body=${encodeURIComponent(texto)}`,
  };
}

/** O site digitado em "Adicionar site", normalizado como o `PATCH` vai gravar (`normalizarDominio`). */
export function lerSiteNovo(bruto: string, atuais: readonly string[]): { ok: true; dominio: string } | { ok: false; erro: string } {
  const dominio = normalizarDominio(bruto);
  if (!dominio) return { ok: false, erro: TEXTO_DA_INSTALACAO.siteInvalido };
  if (atuais.includes(dominio)) return { ok: false, erro: TEXTO_DA_INSTALACAO.siteRepetido };
  if (atuais.length >= MAX_DOMINIOS) return { ok: false, erro: TEXTO_DA_INSTALACAO.sitesDemais };
  return { ok: true, dominio };
}

/** Sites que a edição acrescentou (`novos`, na ordem da edição) ou tirou (`removidos`) em relação ao salvo, por domínio normalizado. */
export function sitesPorSalvar(salvos: readonly string[], edicao: readonly string[]): { novos: string[]; removidos: string[] } {
  const norm = (d: string) => normalizarDominio(d) ?? d;
  const nosSalvos = new Set(salvos.map(norm));
  const naEdicao = new Set(edicao.map(norm));
  return {
    novos: edicao.map(norm).filter((d) => !nosSalvos.has(d)),
    removidos: salvos.map(norm).filter((d) => !naEdicao.has(d)),
  };
}

/**
 * "Número que recebe": vazio vale (o rascunho aceita, o publicar do PR 8 cobra); preenchido passa por
 * `normalizeWhatsappBR` e vai como dígitos com o 55 (`ajustesSchema`: 10 a 15 dígitos).
 */
export function numeroDaVendedora(bruto: string): { ok: true; numero: string } | { ok: false; erro: string } {
  if (bruto.trim() === "") return { ok: true, numero: "" };
  const e164 = normalizeWhatsappBR(bruto);
  return e164 ? { ok: true, numero: e164.slice(1) } : { ok: false, erro: TEXTO_DA_INSTALACAO.numeroInvalido };
}

/** Os dígitos guardados na tela: "5511900000000" → "(11) 90000-0000". O que não é número do Brasil fica como está. */
export function numeroNaTela(digitos: string): string {
  const d = digitos.indexOf("55") === 0 && (digitos.length === 12 || digitos.length === 13) ? digitos.slice(2) : "";
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return digitos;
}

/** A linha de situação de cada site autorizado. */
export function situacaoDoSite(ultimaConversa: string | null, agora: Date): string {
  const ha = conferidoHa(ultimaConversa, agora);
  return ha ? `Conversa recebida · ${ha}` : "Sem conversa ainda";
}

/**
 * Os sites da edição (inclusive os que ainda não foram salvos) com a última conversa que a rota achou.
 * Site novo, ou que a rota não conhece, sai sem conversa.
 */
export function sitesComConversa(dominios: readonly string[], lidos: readonly SiteDaInstalacao[]): SiteDaInstalacao[] {
  return dominios.map((dominio) => ({ dominio, ultimaConversa: lidos.find((s) => s.dominio === dominio)?.ultimaConversa ?? null }));
}

/** O cartão "Testar": a conversa mais recente entre todos os sites. */
export function situacaoDoTeste(
  sites: readonly SiteDaInstalacao[],
  agora: Date,
): { instalado: true; titulo: "Instalado"; texto: string } | { instalado: false; titulo: "Ainda sem conversa"; texto: string } {
  let ultimo: SiteDaInstalacao | null = null;
  for (const s of sites) {
    if (s.ultimaConversa && (!ultimo || s.ultimaConversa > (ultimo.ultimaConversa as string))) ultimo = s;
  }
  const ha = ultimo ? conferidoHa(ultimo.ultimaConversa, agora) : "";
  if (!ultimo || !ha) return { instalado: false, titulo: "Ainda sem conversa", texto: TEXTO_DA_INSTALACAO.semConversaNoTeste };
  return { instalado: true, titulo: "Instalado", texto: `Última conversa ${ha}, em ${ultimo.dominio}.` };
}

/** O que falta no destino escolhido (o PR 8 barra a publicação; aqui só avisa). */
export function avisoDoDestino(ajustes: Ajustes, links: readonly LinkDeCampanha[]): string | null {
  const d = ajustes.destino;
  if (d.tipo === "whatsapp" && d.numero === "") return TEXTO_DA_INSTALACAO.semNumero;
  if (d.tipo === "grupo" && links.length === 0) return TEXTO_DA_INSTALACAO.semLinksNaLoja;
  if (d.tipo === "grupo" && d.trackedLinkId === "") return TEXTO_DA_INSTALACAO.semLink;
  return null;
}

/**
 * Lead em dobro: destino `grupo` cuja campanha já dispara o Lead no clique do `/r/`, com o pixel do chat
 * ligado (no navegador ou no servidor). A mesma pessoa contaria duas vezes, com `event_id` diferente.
 */
export function avisoDeLeadEmDobro(ajustes: Ajustes, links: readonly LinkDeCampanha[]): string | null {
  const d = ajustes.destino;
  if (d.tipo !== "grupo" || (!ajustes.pixel.navegador && !ajustes.pixel.servidor)) return null;
  return links.some((l) => l.id === d.trackedLinkId && l.mandaLeadNoLink) ? TEXTO_DA_INSTALACAO.leadEmDobro : null;
}

/** "Enviar o Lead também pelo servidor" sem campanha que empreste pixel e token. */
export function avisoDoPixelDoServidor(
  ajustes: Ajustes,
  campaignId: string | null,
  campanhas: readonly CampanhaComPixel[],
): string | null {
  if (!ajustes.pixel.servidor) return null;
  if (campanhas.length === 0) return TEXTO_DA_INSTALACAO.semCampanhaComPixel;
  if (campaignId === null) return TEXTO_DA_INSTALACAO.escolhaACampanha;
  return campanhas.some((c) => c.id === campaignId) ? null : TEXTO_DA_INSTALACAO.campanhaSemPixel;
}

/**
 * Conta do Google Ads digitada: aceita os traços (`123-456-7890`) e guarda só os 10 dígitos.
 * Vazio = `null`; outra coisa = `"invalida"`.
 */
export function lerContaDoGoogle(bruto: string): string | null | "invalida" {
  const limpo = bruto.trim();
  if (limpo === "") return null;
  const digitos = limpo.replace(/[\s-]/g, "");
  return /^\d{10}$/.test(digitos) ? digitos : "invalida";
}

/** A conta guardada como o Google mostra: `123-456-7890`. */
export function contaDoGoogleNaTela(conta: string | null): string {
  return conta && /^\d{10}$/.test(conta) ? `${conta.slice(0, 3)}-${conta.slice(3, 6)}-${conta.slice(6)}` : (conta ?? "");
}

/** ID da ação de conversão digitado: só dígitos (até 20). Vazio = `null`; outra coisa = `"invalida"`. */
export function lerConversaDoGoogle(bruto: string): string | null | "invalida" {
  const limpo = bruto.trim();
  if (limpo === "") return null;
  return /^\d{1,20}$/.test(limpo) ? limpo : "invalida";
}

/** Um dos dois campos do Google Ads preenchido e o outro vazio: o envio não funciona. */
export function avisoDoGoogleAds(ajustes: Ajustes): string | null {
  const { conta, conversao } = ajustes.googleAds;
  return (conta === null) !== (conversao === null) ? TEXTO_DA_INSTALACAO.googleAdsPelaMetade : null;
}
