/**
 * O brinde da Yampi (`GET /pricing/freebies`). Nunca prometer mais do que a Yampi dá: regra, data, tipo ou restrição
 * que este arquivo não reconhece conta como "sem brinde". Puro: banco, Yampi e relógio chegam em `DepsDoBrinde`.
 */
import type { BrindeNaPagina } from "@/lib/modelos/tipos";

import type { ConexaoYampi } from "./tipos";

/** O que `store_product_sync.gift` guarda. `conta` = o alias de onde veio: trocou a conta, não vale mais. */
export type BrindeGuardado = BrindeNaPagina & { ate: string | null; conta: string };

export type CandidatoABrinde = { tipo: "product" | "sku"; id: number; minimo: number | null; ate: string | null };

/**
 * Regra ligada na Yampi que a página não mostra, com o nome e a forma dos campos dela, nunca o valor: é o que se lê por
 * SQL em `store_product_sync.gift` para saber o que falta reconhecer. Sem `sku`, a página lê como "sem brinde".
 */
export type BrindeRecusado = { motivo: MotivoIgnorado; campos: string[] };

/** Primeiro os que a loja conserta: é a ordem em que aparecem para ela. */
const MOTIVOS = ["desativado", "prazo", "produto", "regra", "quantidade", "tipo", "valor", "restricao"] as const;
/** `produto` = a regra vale, mas o que ela dá está esgotado ou fora do catálogo. */
export type MotivoIgnorado = (typeof MOTIVOS)[number];

/** O que `store_product_sync.gift` guarda quando há regra na Yampi e nenhum brinde. */
export type SemBrinde = { recusados: BrindeRecusado[]; conta: string };

export const LIMITE_DE_BRINDES = 50;
/** O cron passa a cada 5 min; a loja é relida no máximo neste intervalo. */
export const RELER_BRINDE_A_CADA_MS = 10 * 60_000;
/** Brinde lido há mais que isto não aparece: a loja pode ter desligado na Yampi. */
export const BRINDE_VALE_MS = 60 * 60_000;
const ORCAMENTO_DOS_BRINDES_MS = 40_000;

/** O que a doc e os exemplos trazem. Qualquer outro campo PREENCHIDO é tratado como restrição. */
const CAMPOS_CONHECIDOS = new Set([
  "id", "active", "store_id", "merchant_id", "name", "start_at", "end_at", "expires_at", "rule",
  "min_quantity", "min_amount", "resource_type", "resource_id", "created_at", "updated_at",
]);

/** Brasília é UTC−3 o ano todo (sem horário de verão desde 2019). */
const FUSO_MS = 3 * 3_600_000;
const diaDeBrasilia = (ms: number): string => new Date(ms - FUSO_MS).toISOString().slice(0, 10);

const DATA_RE = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const FUSOS: Readonly<Record<string, string>> = { "America/Sao_Paulo": "-03:00", "-03:00": "-03:00", UTC: "Z", "+00:00": "Z" };

/** `min_amount_formated` é o texto de `min_amount`: não é restrição. */
const conhecido = (campo: string): boolean => CAMPOS_CONHECIDOS.has(campo.replace(/^formated_|_formated$/, ""));

const vazio = (v: unknown): boolean =>
  v === null || v === undefined || v === "" || v === false || v === 0 || v === "0" ||
  (typeof v === "object" && Object.values(v as object).every(vazio));

/**
 * O instante de `start_at`/`expires_at`: texto ou `{ date, timezone }`. `undefined` = não veio; `null` = veio e não se
 * lê. Data sem hora no fim vale o dia inteiro.
 */
function instante(v: unknown, fim: boolean): number | null | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  let texto: unknown = v;
  let fuso = "-03:00";
  if (typeof v === "object") {
    const o = v as { date?: unknown; timezone?: unknown };
    texto = o.date;
    if (o.timezone !== undefined) {
      if (typeof o.timezone !== "string" || !Object.hasOwn(FUSOS, o.timezone)) return null;
      fuso = FUSOS[o.timezone];
    }
  }
  const partes = typeof texto === "string" ? DATA_RE.exec(texto) : null;
  if (!partes) return null;
  const [, dia, hora, doTexto] = partes;
  const ms = Date.parse(`${dia}T${hora ?? (fim ? "23:59:59.999" : "00:00")}${doTexto ?? fuso}`);
  return Number.isNaN(ms) ? null : ms;
}

function numero(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "number" || typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** `rule:products_amount`, `start_at:{date,timezone}`, `expires_at:99/99/9999`, `max_quantity:numero`. */
function formaDe(v: unknown): string {
  if (typeof v === "number") return "numero";
  if (typeof v === "string") return /^[a-z]+(_[a-z]+)+$|^(always|promocode|product|sku)$/.test(v) ? v : v.replace(/\d/g, "9").replace(/\p{L}/gu, "a");
  if (Array.isArray(v)) return "lista";
  return typeof v === "object" && v ? `{${Object.keys(v).join(",")}}` : String(v);
}

const camposDe = (bruto: unknown): string[] =>
  typeof bruto === "object" && bruto
    ? Object.entries(bruto).filter(([campo, v]) => campo !== "name" && !vazio(v)).slice(0, 40).map(([campo, v]) => `${campo}:${formaDe(v)}`.slice(0, 80))
    : [];

function lerUm(bruto: unknown, agora: number): CandidatoABrinde | MotivoIgnorado {
  if (typeof bruto !== "object" || bruto === null) return "restricao";
  const b = bruto as Record<string, unknown>;
  if (b.active !== true && b.active !== 1 && b.active !== "1") return "desativado";
  if (Object.entries(b).some(([campo, v]) => !conhecido(campo) && !vazio(v))) return "restricao";

  const inicio = instante(b.start_at, false);
  const fins = [instante(b.expires_at, true), instante(b.end_at, true)];
  if (inicio === null || fins.includes(null) || (inicio !== undefined && inicio > agora)) return "prazo";
  const datas = fins.filter((f): f is number => typeof f === "number");
  const fim = datas.length ? Math.min(...datas) : null;
  // O último dia INTEIRO: quem acaba no meio do dia já não é prometido nele (um minuto de folga para "23:59").
  const ate = fim === null ? null : diaDeBrasilia(fim + 60_000 - 86_400_000);
  if (ate !== null && ate < diaDeBrasilia(agora)) return "prazo";

  if (b.rule !== "always" && b.rule !== "products_amount" && b.rule !== "products_quantity") return "regra";
  const quantidade = numero(b.min_quantity);
  if (quantidade === null || quantidade > 1 || (b.rule === "products_quantity" && quantidade !== 1)) return "quantidade";
  const valor = numero(b.min_amount);
  if (valor === null || (b.rule === "products_amount" && valor === 0)) return "valor";
  if (b.resource_type !== "product" && b.resource_type !== "sku") return "tipo";
  const id = Number(b.resource_id);
  if (!Number.isSafeInteger(id) || id <= 0) return "tipo";
  return { tipo: b.resource_type, id, minimo: valor > 0 ? Math.round(valor * 100) / 100 : null, ate };
}

/** Os brindes que valem agora, o de menor mínimo primeiro. Formato estranho lança: é falha, não "sem brinde". */
export function lerCandidatos(json: unknown, agora: number): { candidatos: CandidatoABrinde[]; recusados: BrindeRecusado[] } {
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) throw new Error("Yampi: brindes em formato inesperado");
  const candidatos: CandidatoABrinde[] = [];
  const recusados: BrindeRecusado[] = [];
  for (const bruto of data) {
    const lido = lerUm(bruto, agora);
    if (typeof lido === "string") recusados.push({ motivo: lido, campos: camposDe(bruto) });
    else candidatos.push(lido);
  }
  candidatos.sort((a, b) => (a.minimo ?? 0) - (b.minimo ?? 0));
  return { candidatos, recusados };
}

/** Leitura velha demais: a loja pode ter mudado na Yampi, e nada do que está gravado vale. */
const leituraValendo = (lidoEm: string | null, agora: number): boolean => !!lidoEm && agora - Date.parse(lidoEm) <= BRINDE_VALE_MS;

/** Por que não há brinde, para o editor avisar a loja: um motivo só, nunca os campos. null = nada a dizer. */
export function motivoSemBrinde(
  linha: { gift: unknown; lidoEm: string | null; conta: string | null },
  agora: number,
): MotivoIgnorado | null {
  const g = linha.gift as Partial<SemBrinde> | null;
  if (!g || !Array.isArray(g.recusados) || g.conta !== linha.conta || !leituraValendo(linha.lidoEm, agora)) return null;
  return MOTIVOS.find((motivo) => g.recusados!.some((r) => r.motivo === motivo)) ?? null;
}

/** O que a página pode mostrar agora, do que está gravado. O estoque é conferido por quem lê. */
export function brindeValendo(
  linha: { gift: unknown; lidoEm: string | null; conta: string | null },
  agora: number,
): BrindeNaPagina | null {
  const g = linha.gift as Partial<BrindeGuardado> | null;
  if (!g || typeof g.sku !== "string" || typeof g.nome !== "string" || g.conta !== linha.conta) return null;
  if (!leituraValendo(linha.lidoEm, agora)) return null;
  if (g.ate && g.ate < diaDeBrasilia(agora)) return null;
  return { sku: g.sku, nome: g.nome, minimo: typeof g.minimo === "number" ? g.minimo : null, foto: g.foto ?? null };
}

export type DepsDoBrinde = {
  agora: () => number;
  conexao: (tenantId: string) => Promise<ConexaoYampi | null>;
  /** false = a loja foi lida há menos de `RELER_BRINDE_A_CADA_MS`, ou outra execução está lendo. */
  pegarVez: (tenantId: string, intervaloMs: number) => Promise<boolean>;
  buscar: (conexao: ConexaoYampi) => Promise<unknown>;
  /** null = fora do catálogo ou esgotado. */
  produto: (tenantId: string, tipo: "product" | "sku", id: number) => Promise<Pick<BrindeNaPagina, "sku" | "nome" | "foto"> | null>;
  gravar: (tenantId: string, brinde: BrindeGuardado | SemBrinde | null) => Promise<void>;
};

export type ResumoDosBrindes = { lidos: number; comBrinde: number; falhas: number; ignorados: Partial<Record<MotivoIgnorado, number>> };

/**
 * Os brindes de cada loja com o site ligado. Falha conta à parte: não derruba o cron nem marca erro no catálogo, e o
 * brinde já lido vence sozinho (`BRINDE_VALE_MS`).
 * ponytail: na ordem recebida e com orçamento; loja que não couber fica para a volta seguinte.
 */
export async function executarCronBrindes(
  deps: DepsDoBrinde, lojas: readonly string[], prazo = Number.POSITIVE_INFINITY,
): Promise<ResumoDosBrindes> {
  const resumo: ResumoDosBrindes = { lidos: 0, comBrinde: 0, falhas: 0, ignorados: {} };
  const fim = Math.min(prazo, deps.agora() + ORCAMENTO_DOS_BRINDES_MS);
  for (const tenantId of lojas) {
    if (deps.agora() > fim) break;
    try {
      const conexao = await deps.conexao(tenantId);
      if (!conexao || !(await deps.pegarVez(tenantId, RELER_BRINDE_A_CADA_MS))) continue;
      const { candidatos, recusados } = lerCandidatos(await deps.buscar(conexao), deps.agora());
      let brinde: BrindeGuardado | null = null;
      for (const c of candidatos) {
        const produto = await deps.produto(tenantId, c.tipo, c.id);
        if (!produto) {
          recusados.push({ motivo: "produto", campos: [c.tipo] });
          continue;
        }
        brinde = { sku: produto.sku, nome: produto.nome, foto: produto.foto, minimo: c.minimo, ate: c.ate, conta: conexao.alias };
        break;
      }
      // Só 5 ficam gravados: os que a loja conserta primeiro, para não sobrarem de fora.
      recusados.sort((a, b) => MOTIVOS.indexOf(a.motivo) - MOTIVOS.indexOf(b.motivo));
      await deps.gravar(tenantId, brinde ?? (recusados.length ? { recusados: recusados.slice(0, 5), conta: conexao.alias } : null));
      resumo.lidos += 1;
      if (brinde) resumo.comBrinde += 1;
      for (const { motivo } of recusados) resumo.ignorados[motivo] = (resumo.ignorados[motivo] ?? 0) + 1;
    } catch (e) {
      resumo.falhas += 1;
      console.error(`[brinde] loja ${tenantId}: ${e instanceof Error ? e.name : "erro"}`);
    }
  }
  return resumo;
}
