/**
 * Os filtros do PostgREST sobre listas em memória, para o teste que precisa ver a loja errada ficar de fora: `eq`, `ilike`, `neq`,
 * `gt(e)`, `lt(e)`, `in`, `cs`, `is`, `not`, `or`, ordem, `offset`/`limit` e o teto de 1.000 linhas, que corta sem erro.
 */
export type Linha = Record<string, unknown>;

const TETO = 1000;
const SEM_FILTRO = new Set(["select", "order", "limit", "offset", "columns", "on_conflict"]);

const texto = (v: unknown): string => (Array.isArray(v) ? `{${v.join(",")}}` : String(v));

function comparar(a: unknown, b: string): number {
  const x = Date.parse(String(a));
  const y = Date.parse(b);
  if (Number.isFinite(x) && Number.isFinite(y) && /^\d{4}-/.test(b)) return x - y;
  return String(a).localeCompare(b);
}

function passa(linha: Linha, coluna: string, expressao: string): boolean {
  if (coluna === "or") {
    const partes = expressao.slice(1, -1).split(",");
    return partes.some((p) => {
      const [c, ...resto] = p.split(".");
      return passa(linha, c, resto.join("."));
    });
  }
  const ponto = expressao.indexOf(".");
  const op = expressao.slice(0, ponto);
  const valor = expressao.slice(ponto + 1);
  if (op === "not") return !passa(linha, coluna, valor);
  const atual = linha[coluna] ?? null;
  if (op === "is") return valor === "null" ? atual === null : texto(atual) === valor;
  // Como no SQL: nulo não passa em comparação nenhuma.
  if (atual === null) return false;
  if (op === "eq") return texto(atual) === valor;
  // Sem curinga, que é como o código daqui usa: igual, sem ligar para maiúscula.
  if (op === "ilike") return texto(atual).toLowerCase() === valor.toLowerCase();
  if (op === "neq") return texto(atual) !== valor;
  // Contém: só o primeiro nível do jsonb, que é o que as queries daqui usam.
  if (op === "cs") return Object.entries(JSON.parse(valor) as Linha).every(([k, v]) => (atual as Linha)[k] === v);
  if (op === "in") return valor.slice(1, -1).split(",").map((v) => v.replace(/^"|"$/g, "")).includes(texto(atual));
  const diferenca = comparar(atual, valor);
  if (op === "gte") return diferenca >= 0;
  if (op === "gt") return diferenca > 0;
  if (op === "lte") return diferenca <= 0;
  if (op === "lt") return diferenca < 0;
  throw new Error(`filtro que o falso não conhece: ${op}`);
}

export function filtrar(linhas: readonly Linha[], url: URL): Linha[] {
  let saida = linhas.filter((l) => [...url.searchParams].every(([c, e]) => SEM_FILTRO.has(c) || passa(l, c, e)));
  const ordem = url.searchParams.get("order")?.split(",") ?? [];
  if (ordem.length > 0) {
    saida = [...saida].sort((a, b) => {
      for (const parte of ordem) {
        const [coluna, direcao] = parte.split(".");
        const d = comparar(a[coluna], String(b[coluna]));
        if (d !== 0) return direcao === "desc" ? -d : d;
      }
      return 0;
    });
  }
  const inicio = Number(url.searchParams.get("offset") ?? 0);
  const limite = Math.min(Number(url.searchParams.get("limit") ?? TETO), TETO);
  return saida.slice(inicio, inicio + limite);
}

/** Só as colunas que a consulta pediu, como o banco: a que ela esqueceu não chega. Com `*`, relação ou apelido, a linha inteira. */
export function soAsPedidas(linhas: readonly Linha[], url: URL): Linha[] {
  const pedido = url.searchParams.get("select") ?? "*";
  if (/[*(:>]/.test(pedido)) return [...linhas];
  const colunas = pedido.split(",");
  return linhas.map((l) => Object.fromEntries(colunas.map((c) => [c, l[c] ?? null])));
}
