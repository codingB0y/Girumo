import { proximaTentativa } from "@/lib/bling/sincronizar-execucao";
import type { ViaDaLigacao } from "@/lib/jornada/tipos";

/**
 * As regras do detalhe do pedido do Bling: quando ler, o que contar e quando o número da loja vale. Puro. O estado mora em
 * `journey_sources.state` (fonte `detalhe`), que a loja lê: só números.
 */

const DIA_MS = 24 * 3_600_000;
const DIAS_AO_NASCER = 90;
const DIAS_DE_RELEITURA = 7;
const IGUAIS_PARA_VALER = 20;
/** Os tetos somados cabem nos 20.000 bytes de `state`. */
const MAX_CANAIS = 30;
const MAX_VISTOS = 500;
const MAX_COMPARADOS = 300;
export const MAX_FALHAS = 150;

/**
 * Quem vende pode colar o código na observação depois de criar o pedido: lê quando a venda nasce e, a cada mudança na
 * primeira semana, até achar a visita ou o código de um anúncio. `conhecida` = a linha que a Jornada já tem com este pedido do Bling.
 */
export function precisaDoDetalhe(conhecida: { viaDoVisitante: ViaDaLigacao | null; temAnuncio?: boolean } | undefined, em: Date, agora: Date): boolean {
  const dias = (agora.getTime() - em.getTime()) / DIA_MS;
  return conhecida ? dias <= DIAS_DE_RELEITURA && conhecida.viaDoVisitante !== "codigo" && !conhecida.temAnuncio : dias <= DIAS_AO_NASCER;
}

const CONTADORES = ["lidos", "com_itens", "com_observacao", "com_codigo", "com_numero", "iguais", "diferentes", "apagados"] as const;
type Contagem = Record<(typeof CONTADORES)[number], number>;
export type EstadoDoDetalhe = Contagem & {
  /** Pedidos já contados, do mais antigo para o mais novo. */
  vistos: number[];
  /** À parte: o par na Yampi pode se formar depois da primeira leitura. */
  comparados: number[];
  /** Pedido → quantas falhas seguidas e a partir de quando tentar (minutos desde 1970). */
  falhas: Map<number, [vezes: number, desde: number]>;
  /** Canal de venda do Bling (0 = sem canal) → iguais seguidos, até o teto que faz valer. O usado há menos tempo por último. */
  canais: Map<number, number>;
};

/**
 * O número da loja no pedido do Bling é o do pedido da Yampi? Dois números diferentes nunca casam no banco: mandar um que
 * não é criaria venda em dobro. Cada canal responde por si (o da Shopee tem o número da Shopee), e só vale com 20 iguais
 * seguidos. Um diferente recomeça a conta: pode ser um par errado, e aí ela se refaz com os próximos.
 */
export function numeroDaLojaServe({ canais }: Pick<EstadoDoDetalhe, "canais">, canal: number | null): boolean {
  return (canais.get(canal ?? 0) ?? 0) >= IGUAIS_PARA_VALER;
}

const inteiro = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function lerEstado(bruto: Record<string, unknown>): EstadoDoDetalhe {
  const contagem = Object.fromEntries(CONTADORES.map((c) => [c, inteiro(bruto[c]) ? bruto[c] : 0])) as Contagem;
  const falhas = lista(bruto.falhas).filter((f): f is [number, number, number] => Array.isArray(f) && f.length === 3 && f.every(inteiro));
  const canais = lista(bruto.canais).filter((c): c is [number, number] => Array.isArray(c) && c.length === 2 && c.every(inteiro));
  return {
    ...contagem,
    vistos: lista(bruto.vistos).filter(inteiro),
    comparados: lista(bruto.comparados).filter(inteiro),
    falhas: new Map(falhas.map(([id, vezes, desde]) => [id, [vezes, desde]])),
    canais: new Map(canais),
  };
}

export function guardarEstado(e: EstadoDoDetalhe): Record<string, unknown> {
  return { ...e, falhas: [...e.falhas].map(([id, f]) => [id, ...f]), canais: [...e.canais] };
}

export type Leitura = {
  temItens: boolean;
  temObservacao: boolean;
  achouVisita: boolean;
  /** A venda já tinha a visita do código: foi contada quando achou. */
  jaTinhaCodigo?: boolean;
  canal: number | null;
  numeroDaLoja: string | null;
  /** Só do par feito por telefone, valor e data: o par feito pelo próprio número não prova nada. */
  numeroDaYampi: string | null;
};

/** O estado com este pedido contado; o recebido não muda, para a gravação que falhar não contar. */
export function contar(antes: EstadoDoDetalhe, pedido: number, l: Leitura): EstadoDoDetalhe {
  const e = { ...antes };
  if (!e.vistos.includes(pedido)) {
    e.vistos = [...e.vistos, pedido].slice(-MAX_VISTOS);
    e.lidos += 1;
    if (l.temItens) e.com_itens += 1;
    if (l.temObservacao) e.com_observacao += 1;
    if (l.numeroDaLoja !== null) e.com_numero += 1;
  }
  if (l.achouVisita && !l.jaTinhaCodigo) e.com_codigo += 1;
  if (l.numeroDaLoja !== null && l.numeroDaYampi !== null && !e.comparados.includes(pedido)) {
    e.comparados = [...e.comparados, pedido].slice(-MAX_COMPARADOS);
    const igual = l.numeroDaLoja.trim() === l.numeroDaYampi.trim();
    if (igual) e.iguais += 1;
    else e.diferentes += 1;
    const canal = l.canal ?? 0;
    const seguidos = igual ? Math.min((antes.canais.get(canal) ?? 0) + 1, IGUAIS_PARA_VALER) : 0;
    e.canais = new Map([...[...antes.canais].filter(([c]) => c !== canal), [canal, seguidos] as const].slice(-MAX_CANAIS));
  }
  return e;
}

export function emEspera(e: EstadoDoDetalhe, pedido: number, agora: number): boolean {
  const f = e.falhas.get(pedido);
  return f !== undefined && f[1] * 60_000 > agora;
}

/** Espera crescente, a mesma da fila do Bling: pedido que sempre dá erro não ocupa a vez dos outros, e na sexta sai. */
export function anotarFalha(e: EstadoDoDetalhe, pedido: number, agora: number): "de_novo" | "desistir" {
  const vezes = (e.falhas.get(pedido)?.[0] ?? 0) + 1;
  const proxima = proximaTentativa(vezes, agora);
  e.falhas.delete(pedido);
  if (!proxima) return "desistir";
  e.falhas.set(pedido, [vezes, Math.ceil(proxima.getTime() / 60_000)]);
  if (e.falhas.size > MAX_FALHAS) e.falhas.delete(e.falhas.keys().next().value as number);
  return "de_novo";
}
