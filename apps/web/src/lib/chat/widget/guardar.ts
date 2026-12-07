/**
 * O que a conversa lembra entre páginas e entre visitas. Tudo em `try/catch`: Safari dentro de iframe
 * de outro site pode negar o armazenamento, e aí a conversa só não lembra (nunca quebra).
 *
 * - `sessionStorage["gw_conversa_<chat>"]`: a conversa em andamento. Sobrevive à troca de página no
 *   mesmo site (mesma aba) e acaba com a aba. Só ids de opção e o que a visita digitou, que já está
 *   na tela dela.
 * - `localStorage["gw_passou_<chat>"]`: "já passou neste aparelho", por 30 dias, com o fim qualificado
 *   (o texto, o resumo e o link do WhatsApp), para `reconhecerRetorno` mostrar o botão direto.
 * - `sessionStorage["gw_recarga_<chat>"]`: o documento já foi recarregado por token vencido.
 *
 * A conversa de teste não chama nada daqui.
 */
import type { Respostas } from "../tipos";
import type { Final } from "./estado";

export const PASSOU_MS = 30 * 24 * 60 * 60 * 1000;

export type Guardado = {
  v: 1;
  /** Versão do roteiro: outra versão publicada → começa de novo. */
  versao: number;
  respostas: Respostas;
  sessao: string | null;
  final: Final | null;
  /** `qualificado` já foi avisado ao carregador (o pixel não sai duas vezes). */
  avisou: boolean;
  /** `pixel` já foi carimbado no servidor. */
  pixel: boolean;
  /** A visita fechou o chat: não abre mais sozinho nesta aba. */
  fechou: boolean;
  /** O painel estava aberto (computador: continua aberto na página seguinte). */
  aberto: boolean;
};

type Armazem = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const chaveDaConversa = (chat: string): string => `gw_conversa_${chat}`;
const chaveDoPassou = (chat: string): string => `gw_passou_${chat}`;
const chaveDaRecarga = (chat: string): string => `gw_recarga_${chat}`;

/** `window.sessionStorage` e `window.localStorage` lançam só de ler a propriedade quando o navegador nega. */
export function armazem(qual: "sessionStorage" | "localStorage", w: Window = window): Armazem | null {
  try {
    return w[qual];
  } catch {
    return null;
  }
}

function ler(a: Armazem | null, chave: string): unknown {
  if (!a) return null;
  try {
    const bruto = a.getItem(chave);
    return bruto ? JSON.parse(bruto) : null;
  } catch {
    return null;
  }
}

function gravar(a: Armazem | null, chave: string, valor: unknown): void {
  if (!a) return;
  try {
    a.setItem(chave, JSON.stringify(valor));
  } catch {
    // cheio ou negado: a conversa só não lembra
  }
}

function tirar(a: Armazem | null, chave: string): void {
  if (!a) return;
  try {
    a.removeItem(chave);
  } catch {
    // negado
  }
}

const ehObjeto = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function respostasValidas(v: unknown): v is Respostas {
  if (!ehObjeto(v) || !ehObjeto(v.escolhas) || !ehObjeto(v.campos)) return false;
  const textos = (o: Record<string, unknown>): boolean => Object.keys(o).every((k) => typeof o[k] === "string");
  return textos(v.escolhas) && textos(v.campos);
}

function finalValido(v: unknown): v is Final {
  return ehObjeto(v) && typeof v.evento === "string" && typeof v.texto === "string" && Array.isArray(v.resumo) && ehObjeto(v.destino);
}

/** A conversa guardada desta aba, se for da mesma versão do roteiro. */
export function lerConversa(a: Armazem | null, chat: string, versao: number): Guardado | null {
  const g = ler(a, chaveDaConversa(chat));
  if (!ehObjeto(g) || g.v !== 1 || g.versao !== versao || !respostasValidas(g.respostas)) return null;
  return {
    v: 1,
    versao,
    respostas: g.respostas,
    sessao: typeof g.sessao === "string" ? g.sessao : null,
    final: finalValido(g.final) ? g.final : null,
    avisou: g.avisou === true,
    pixel: g.pixel === true,
    fechou: g.fechou === true,
    aberto: g.aberto === true,
  };
}

export function gravarConversa(a: Armazem | null, chat: string, g: Guardado): void {
  gravar(a, chaveDaConversa(chat), g);
}

export function esquecerConversa(a: Armazem | null, chat: string): void {
  tirar(a, chaveDaConversa(chat));
}

/** O fim qualificado deste aparelho, se tiver menos de 30 dias. */
export function lerPassou(a: Armazem | null, chat: string, agora: number): Final | null {
  const p = ler(a, chaveDoPassou(chat));
  if (!ehObjeto(p) || p.v !== 1 || typeof p.em !== "number" || !finalValido(p.final)) return null;
  if (agora - p.em > PASSOU_MS || p.em > agora) {
    tirar(a, chaveDoPassou(chat));
    return null;
  }
  return p.final;
}

export function gravarPassou(a: Armazem | null, chat: string, final: Final, agora: number): void {
  gravar(a, chaveDoPassou(chat), { v: 1, em: agora, final });
}

/** `true` uma vez só por aba: a segunda chamada devolve `false` (recarregar de novo seria um laço). */
export function podeRecarregar(a: Armazem | null, chat: string): boolean {
  if (!a || ler(a, chaveDaRecarga(chat)) === 1) return false;
  gravar(a, chaveDaRecarga(chat), 1);
  return ler(a, chaveDaRecarga(chat)) === 1;
}
