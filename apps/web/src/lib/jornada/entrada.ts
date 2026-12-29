/**
 * De onde a visita veio, com os nomes que a loja reconhece. A regra de canal e de pago é a de `classificarOrigem`, que
 * telas no ar já usam; aqui mora só o que é da Jornada: fonte com sufixo, bio, grupo e o link do próprio chat.
 */
import { CANAIS_DA_META, canalDaFonte, classificarOrigem } from "../origem/classificar";
import type { EntradaDaVisita } from "./pacote";
import type { TipoDaEntrada } from "./tipos";

export type EntradaClassificada = {
  canal: string;
  tipo: TipoDaEntrada;
  campanha: string | null;
  conjunto: string | null;
  anuncio: string | null;
  anuncioId: string | null;
  palavra: string | null;
};

/** Aqui o `utm_term` é a palavra buscada; nos outros é o conjunto (é como a Meta preenche). */
const CANAIS_DE_BUSCA = ["Google", "Bing"];
const MEIOS_DE_GRUPO = ["grupo", "privado"];
/** De duas letras, só estas valem com sufixo: "an-…" e "tt-…" são começo de nome de loja. */
const CURTAS_COM_SUFIXO = ["ig", "fb", "wa"];
/** `ads-…`, `anuncio-…`: a loja marcou o link do anúncio só com a fonte. "adsense" e "bads" são outra palavra. */
const FONTE_DE_ANUNCIO_RE = /^(?:ads|an[uú]ncio)(?:$|[-_\s\d])/i;
/** "bio" ou "grupo" como palavra na fonte ou no meio: link que a loja escreveu, e número nele não faz anúncio. */
const ESCRITO_A_MAO_RE = /(?:^|[-_\s])(?:bio|grupos?|privado)(?:$|[-_\s])/i;
const POSTO_EM_GRUPO_RE = /(?:^|[-_\s])grupos?(?:$|[-_\s])/i;
const FONTE_DO_CHAT = "chat-girumo";
/** `{{ad.id}}` da Meta ou `{keyword}` do Google que chegou sem ser trocado. */
const MACRO_RE = /\{\{[^{}]*\}\}|^\{[^{}]*\}$/;
const ID_NO_NOME_RE = /^\d{10,25}$/;

/**
 * A fonte ou o meio do link diz que ele foi posto num grupo. O tipo `grupo` não basta: ele é de todo link aberto no WhatsApp,
 * e quem veio por um link sem essa marca pode tê-lo recebido numa conversa.
 */
export const postadoEmGrupo = (fonte: string | null | undefined, meio: string | null | undefined): boolean =>
  [fonte, meio].some((v) => !!v && POSTO_EM_GRUPO_RE.test(v));

function limpo(v: string | undefined): string | null {
  const t = typeof v === "string" ? v.trim() : "";
  return t && !MACRO_RE.test(t) ? t : null;
}

/**
 * "nome|120210000000000000" → nome à esquerda, id do anúncio à direita. Barra sem id depois é parte do nome. Com `soNumero`, o
 * número sozinho também é o id (`{{ad.id}}` da Meta, `{creative}` do Google).
 */
function lerAnuncio(conteudo: string | undefined, soNumero: boolean): { nome: string | null; id: string | null } {
  const t = typeof conteudo === "string" ? conteudo.trim() : "";
  if (soNumero && ID_NO_NOME_RE.test(t)) return { nome: null, id: t };
  const barra = t.lastIndexOf("|");
  if (barra >= 0) {
    const direita = t.slice(barra + 1).trim();
    const id = ID_NO_NOME_RE.test(direita) ? direita : null;
    if (id || MACRO_RE.test(direita)) return { nome: limpo(t.slice(0, barra)), id };
  }
  return { nome: limpo(t), id: null };
}

/**
 * Os números do anúncio (`utm_content`) e do conjunto (`utm_term`) que vieram no link, no formato de `journey_rel_match`:
 * "anúncio|conjunto", só com os que há. Vazio = link sem número.
 */
export function numerosDoLink(conteudo: string | null, termo: string | null): string {
  const conjunto = termo?.trim() ?? "";
  return [lerAnuncio(conteudo ?? undefined, true).id, ID_NO_NOME_RE.test(conjunto) && conjunto].filter(Boolean).join("|");
}

/**
 * Número que só a Meta preenche (`utm_id`, `utm_term` com o conjunto, o id do anúncio). Sozinho não diz nada: vale junto
 * com o `fbclid` e na família da Meta, porque no Google o número do `utm_term` é outra coisa.
 */
function temNumeroDaMeta(e: EntradaDaVisita): boolean {
  const numeros = [e.u?.i, e.u?.t, e.a, lerAnuncio(e.u?.n, true).id];
  return numeros.some((n) => ID_NO_NOME_RE.test(n?.trim() ?? ""));
}

/** A fonte que `classificarOrigem` entende: a inteira, se ele a conhece, ou o começo dela, até o primeiro "-" ou "_". */
function fonteConhecida(fonte: string): string {
  if (canalDaFonte(fonte)) return fonte;
  const comeco = fonte.split(/[-_]/, 1)[0].toLowerCase();
  if (comeco.length === 2 && !CURTAS_COM_SUFIXO.includes(comeco)) return fonte;
  return canalDaFonte(comeco) ? comeco : fonte;
}

function canalETipo(e: EntradaDaVisita): { canal: string; tipo: TipoDaEntrada } {
  const x = e.x ?? {};
  const bruta = typeof e.u?.s === "string" ? e.u.s.trim() : "";
  // `{{site_source_name}}` é macro sem trocar, mas `classificarOrigem` sabe que é da Meta.
  const fonte = canalDaFonte(bruta) ? bruta : limpo(bruta);
  if (fonte?.toLowerCase() === FONTE_DO_CHAT) return { canal: "Direto", tipo: "direto" };

  const comeco = fonte?.split(/[-_]/, 1)[0].toLowerCase();
  const daBio = comeco === "bio";
  const doTikTok = !fonte && !!x.ttclid;
  // O TikTok só põe `ttclid` em anúncio, ao contrário do `fbclid`.
  const meio = limpo(e.u?.m) ?? (x.ttclid ? "paid" : null);
  const meioDeGrupo = MEIOS_DE_GRUPO.includes(meio?.toLowerCase() ?? "");

  const sinais = {
    fonte: daBio || !fonte ? null : comeco === "grupo" ? "whatsapp" : fonteConhecida(fonte),
    meio,
    fbclid: !!x.fbclid,
    gclid: !!(x.gclid || x.gbraid || x.wbraid),
    referrer: e.r ? `https://${e.r}` : null,
    pagina: `https://${e.h}`,
  };
  if (doTikTok) sinais.fonte = "tiktok";
  if (fonte && FONTE_DE_ANUNCIO_RE.test(fonte)) {
    // A fonte só diz que é anúncio. A rede é a do clique ou, sem ele, a do referrer; sem os dois, fica o nome da fonte.
    const doClique = sinais.gclid ? null : x.ttclid ? "tiktok" : x.fbclid ? "meta" : null;
    const anuncio = classificarOrigem({ ...sinais, fonte: doClique, meio: "paid" });
    const { canal } = anuncio.canal === "Direto" ? classificarOrigem({ ...sinais, fonte, meio: "paid" }) : anuncio;
    return { canal, tipo: "pago" };
  }
  let o = classificarOrigem(sinais);

  if (daBio) {
    // Sem fonte, o canal é o do referrer; site desconhecido sai com o próprio host e não é rede.
    const rede = classificarOrigem({ ...sinais, fbclid: false, gclid: false });
    const canal = rede.site && rede.canal !== rede.site ? rede.canal : "Instagram";
    o = classificarOrigem({ ...sinais, fonte: canal });
    if (o.tipo === "indefinido") return { canal, tipo: "organico" };
  } else if (meioDeGrupo && o.canal === "Direto") {
    o = classificarOrigem({ ...sinais, fonte: "whatsapp" });
  }
  // Bio e grupo são links que a loja escreve à mão: continuam como estão.
  if (![fonte, meio].some((v) => v && ESCRITO_A_MAO_RE.test(v)) && x.fbclid && CANAIS_DA_META.has(o.canal) && temNumeroDaMeta(e)) {
    return { canal: o.canal, tipo: "pago" };
  }
  if (o.tipo !== "pago" && (o.canal === "WhatsApp" || meioDeGrupo)) return { canal: o.canal, tipo: "grupo" };
  return { canal: o.canal, tipo: o.tipo };
}

export function classificarEntrada(e: EntradaDaVisita): EntradaClassificada {
  const { canal, tipo } = canalETipo(e);
  const termo = limpo(e.u?.t);
  const busca = CANAIS_DE_BUSCA.includes(canal);
  const idDaUrl = e.a && /^\d{1,25}$/.test(e.a) ? e.a : null;
  // Com o id na URL, o número é o nome que a loja deu ao anúncio.
  const anuncio = lerAnuncio(e.u?.n, tipo === "pago" && !idDaUrl);
  return {
    canal,
    tipo,
    campanha: limpo(e.u?.c),
    conjunto: busca ? null : termo,
    anuncio: anuncio.nome,
    anuncioId: idDaUrl ?? anuncio.id,
    palavra: busca ? termo : null,
  };
}
