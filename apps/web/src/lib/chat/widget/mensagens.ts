/**
 * Mensagens entre o carregador (`/chat/w.js`, na página do cliente) e a conversa (`/chat/c.js`, dentro
 * do iframe). Puro e sem import de valor: entra nos dois pacotes.
 *
 * Os dois validadores devolvem um objeto NOVO, só com as chaves do contrato, ou `null`. Quem recebe
 * confere antes a janela e a origem (`event.source`, `event.origin`); aqui só a forma. Texto de origem e
 * de contexto vem da página do cliente e é cortado no teto; id, etiqueta e endereço fora do teto
 * derrubam a mensagem. O carregador navega a página do cliente com `https` e `deep`: por isso só
 * passam `https://…` e `whatsapp://send?…`.
 */
import type { Aparencia, OrigemDaVisita } from "../tipos";

/** Chave do visitante e da visita (`lib/jornada/codigo.ts`). `c: 2` = "só medir"; sem ele, sem resposta. */
export type JornadaDaVisita = { g: string; s: string; c?: 2 };

export type DoCarregador =
  | { girumoChat: 1; tipo: "ola"; origem: OrigemDaVisita; celular: boolean; inline: boolean; largura: number;
      /** A visita da Jornada, quando a loja a tem ligada. */
      jornada?: JornadaDaVisita }
  | { girumoChat: 1; tipo: "abrir"; contexto: string | null }
  | { girumoChat: 1; tipo: "fechar" }
  | { girumoChat: 1; tipo: "pixel"; lead: boolean } // o fbq existia e foi chamado
  // Só do painel, só no documento de teste (prévia da aba Aparência, PR 9).
  | { girumoChat: 1; tipo: "aparencia"; aparencia: Aparencia };

export type DaConversa =
  | { girumoChat: 1; tipo: "pronto" }
  | { girumoChat: 1; tipo: "tamanho"; modo: "oculto" | "balao" | "painel" | "tela" | "inline";
      largura: number; altura: number; lado: "direita" | "esquerda" }
  | { girumoChat: 1; tipo: "qualificado"; evento: string; etiqueta: string | null; codigo: string | null; pixel: boolean }
  | { girumoChat: 1; tipo: "whatsapp"; https: string; deep: string | null; sozinho: boolean }
  /** A conversa terminou num final de quem para. Só o id do fim: nenhum dado da visita. */
  | { girumoChat: 1; tipo: "parou"; fim: string };

/** O `ID_PUBLICO_RE` de `lib/chat/schema.ts`, repetido aqui porque o schema traz o zod (o teste trava os dois iguais). */
export const ID_DO_CHAT_RE = /^gw_[a-z0-9]{16}$/;

/** O `ID_DO_ROTEIRO_RE` de `lib/chat/schema.ts` (id de nó), repetido aqui pelo mesmo motivo (o teste trava os dois iguais). */
export const ID_DO_NO_RE = /^[a-z0-9_]{1,24}$/;

/** Tetos de cada texto. Os de origem cabem, somados, no corpo de 8 KB das rotas do chat (PR 3). */
export const LIMITES_DA_MENSAGEM = {
  url: 1000,
  utm: 200,
  clique: 300,
  contexto: 120,
  evento: 64,
  etiqueta: 24,
  codigo: 12,
  endereco: 4096,
  lado: 10_000,
} as const;

/**
 * Tetos da aparência que a prévia manda. São os `LIMITES_DA_APARENCIA` de `lib/chat/schema.ts`,
 * repetidos porque o schema traz o zod (o teste trava os dois iguais).
 */
export const TETOS_DA_APARENCIA = {
  nome: 60,
  linha: 60,
  textoDoBalao: 40,
  url: 500,
  abrirSozinhoMin: 3,
  abrirSozinhoMax: 120,
} as const;

/**
 * De onde a prévia do painel fala com o documento de teste: `https://${APP_HOST}` de
 * `lib/domain-redirects.ts`, repetido aqui porque o pacote não importa de fora de `lib/chat`
 * (o teste trava os dois iguais).
 */
export const ORIGEM_DO_PAINEL = "https://app.girumo.com.br";

/** A origem da mensagem é o painel? Em dev e nos previews o painel e o chat moram na mesma origem. */
export function origemDoPainel(origem: string, propria: string): boolean {
  return origem === ORIGEM_DO_PAINEL || (origem !== "null" && origem === propria);
}

const L = LIMITES_DA_MENSAGEM;
const T = TETOS_DA_APARENCIA;
const LETRAS = ["sistema", "lexend", "manrope", "jost"] as const;
const COR_RE = /^#[0-9a-fA-F]{6}$/;
const MODOS = ["oculto", "balao", "painel", "tela", "inline"] as const;
const LADOS = ["direita", "esquerda"] as const;

type Solto = Record<string, unknown>;

function objeto(v: unknown): Solto | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Solto) : null;
}

/** Texto cortado no teto. Vazio e o que não é texto viram `null`. */
function cortado(v: unknown, max: number): string | null {
  return typeof v === "string" && v !== "" ? v.slice(0, max) : null;
}

/** Texto inteiro dentro do teto, ou `undefined` (derruba a mensagem). */
function exato(v: unknown, max: number): string | undefined {
  return typeof v === "string" && v !== "" && v.length <= max ? v : undefined;
}

/** `null`, ou texto inteiro dentro do teto; qualquer outra coisa é `undefined`. */
function exatoOuNulo(v: unknown, max: number): string | null | undefined {
  return v === null ? null : exato(v, max);
}

function inteiro(v: unknown): number | undefined {
  return typeof v === "number" && isFinite(v) && v >= 0 && v <= L.lado ? Math.round(v) : undefined;
}

function umDe<T extends string>(v: unknown, lista: readonly T[]): T | undefined {
  return lista.indexOf(v as T) >= 0 ? (v as T) : undefined;
}

/** A origem da visita com todas as chaves, cada texto no seu teto. Entrada torta vira `null` no campo. */
export function origemLimpa(bruto: unknown): OrigemDaVisita {
  const o = objeto(bruto) || {};
  const utm = objeto(o.utm) || {};
  return {
    pagina: cortado(o.pagina, L.url),
    entrada: cortado(o.entrada, L.url),
    referrer: cortado(o.referrer, L.url),
    utm: {
      source: cortado(utm.source, L.utm),
      medium: cortado(utm.medium, L.utm),
      campaign: cortado(utm.campaign, L.utm),
      content: cortado(utm.content, L.utm),
      term: cortado(utm.term, L.utm),
    },
    fbclid: cortado(o.fbclid, L.clique),
    gclid: cortado(o.gclid, L.clique),
    fbc: cortado(o.fbc, L.clique),
    fbp: cortado(o.fbp, L.clique),
  };
}

/** Texto inteiro (vazio vale) dentro do teto, ou `undefined`. */
function textoAte(v: unknown, max: number): string | undefined {
  return typeof v === "string" && v.length <= max ? v : undefined;
}

/**
 * A aparência que a prévia do painel manda, conferida campo a campo como o `aparenciaSchema` do
 * PR 2, sem padrão: qualquer campo torto derruba a mensagem inteira (`null`). Objeto novo.
 */
export function aparenciaLimpa(bruto: unknown): Aparencia | null {
  const a = objeto(bruto);
  const c = a && objeto(a.cores);
  const b = a && objeto(a.balao);
  if (!a || !c || !b) return null;
  const nome = textoAte(a.nome, T.nome);
  const linha = textoAte(a.linha, T.linha);
  const foto = a.foto === null ? null : textoAte(a.foto, T.url);
  const texto = textoAte(b.texto, T.textoDoBalao);
  const letra = umDe(a.letra, LETRAS);
  const lado = umDe(b.lado, LADOS);
  const seg = b.abrirSozinhoSeg;
  const segundos =
    seg === null || (typeof seg === "number" && seg % 1 === 0 && seg >= T.abrirSozinhoMin && seg <= T.abrirSozinhoMax);
  const cores = [c.topo, c.botoes, c.respostas];
  if (nome === undefined || linha === undefined || foto === undefined || texto === undefined || !letra || !lado) return null;
  if (!segundos || typeof b.ligado !== "boolean" || typeof b.telaCheiaNoCelular !== "boolean") return null;
  if (!cores.every((cor) => typeof cor === "string" && COR_RE.test(cor))) return null;
  // A foto vira `src` de imagem na conversa: só https.
  if (foto !== null && foto.indexOf("https://") !== 0) return null;
  return {
    nome,
    linha,
    foto,
    cores: { topo: c.topo as string, botoes: c.botoes as string, respostas: c.respostas as string },
    letra,
    balao: { ligado: b.ligado, texto, lado, abrirSozinhoSeg: seg as number | null, telaCheiaNoCelular: b.telaCheiaNoCelular },
  };
}

/** `<visitante>.<visita>`, com `.2` no fim para "só medir", separado, ou `null`. As duas chaves no formato de `lib/jornada/codigo.ts` (o teste trava). */
export function jornadaDaVisita(visita: string): JornadaDaVisita | null {
  const m = /^([0-9a-hjkmnp-tv-z]{26})\.([0-9a-hjkmnp-tv-z]{26})(\.2)?$/.exec(visita);
  if (!m) return null;
  return m[3] ? { g: m[1], s: m[2], c: 2 } : { g: m[1], s: m[2] };
}

/** O que a conversa aceita do carregador. */
export function lerDoCarregador(dado: unknown): DoCarregador | null {
  const m = objeto(dado);
  if (!m || m.girumoChat !== 1) return null;
  if (m.tipo === "ola") {
    const largura = inteiro(m.largura);
    if (typeof m.celular !== "boolean" || typeof m.inline !== "boolean" || largura === undefined) return null;
    const ola: DoCarregador = { girumoChat: 1, tipo: "ola", origem: origemLimpa(m.origem), celular: m.celular, inline: m.inline, largura };
    // Campo que chegou torto não derruba a conversa: ela segue sem a visita.
    const j = objeto(m.jornada);
    const jornada = j && jornadaDaVisita(`${j.g}.${j.s}${j.c === undefined ? "" : `.${j.c}`}`);
    if (jornada) ola.jornada = jornada;
    return ola;
  }
  if (m.tipo === "abrir") return { girumoChat: 1, tipo: "abrir", contexto: cortado(m.contexto, L.contexto) };
  if (m.tipo === "fechar") return { girumoChat: 1, tipo: "fechar" };
  if (m.tipo === "pixel") return typeof m.lead === "boolean" ? { girumoChat: 1, tipo: "pixel", lead: m.lead } : null;
  if (m.tipo === "aparencia") {
    const aparencia = aparenciaLimpa(m.aparencia);
    return aparencia ? { girumoChat: 1, tipo: "aparencia", aparencia } : null;
  }
  return null;
}

/** O que o carregador aceita da conversa. */
export function lerDaConversa(dado: unknown): DaConversa | null {
  const m = objeto(dado);
  if (!m || m.girumoChat !== 1) return null;
  if (m.tipo === "pronto") return { girumoChat: 1, tipo: "pronto" };
  if (m.tipo === "tamanho") {
    const modo = umDe(m.modo, MODOS);
    const lado = umDe(m.lado, LADOS);
    const largura = inteiro(m.largura);
    const altura = inteiro(m.altura);
    if (!modo || !lado || largura === undefined || altura === undefined) return null;
    return { girumoChat: 1, tipo: "tamanho", modo, largura, altura, lado };
  }
  if (m.tipo === "qualificado") {
    const evento = exato(m.evento, L.evento);
    const etiqueta = exatoOuNulo(m.etiqueta, L.etiqueta);
    const codigo = exatoOuNulo(m.codigo, L.codigo);
    if (!evento || etiqueta === undefined || codigo === undefined || typeof m.pixel !== "boolean") return null;
    return { girumoChat: 1, tipo: "qualificado", evento, etiqueta, codigo, pixel: m.pixel };
  }
  if (m.tipo === "whatsapp") {
    const https = exato(m.https, L.endereco);
    const deep = exatoOuNulo(m.deep, L.endereco);
    if (!https || deep === undefined || typeof m.sozinho !== "boolean") return null;
    // O carregador põe estes dois no `location` da página do cliente: esquema fechado.
    if (https.indexOf("https://") !== 0 || (deep !== null && deep.indexOf("whatsapp://send?") !== 0)) return null;
    return { girumoChat: 1, tipo: "whatsapp", https, deep, sozinho: m.sozinho };
  }
  if (m.tipo === "parou") {
    return typeof m.fim === "string" && ID_DO_NO_RE.test(m.fim) ? { girumoChat: 1, tipo: "parou", fim: m.fim } : null;
  }
  return null;
}
