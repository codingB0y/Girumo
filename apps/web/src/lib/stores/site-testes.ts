/**
 * O teste A/B de uma página (`site_tests`). A rota pública o lê junto com a página (`paginaNoAr`), na mesma consulta:
 * sem teste rodando, nada a mais vai ao banco.
 */

/** O que a página precisa para sortear: `options[0]` é a publicada. */
export type TesteNoAr = { id: string; field: string; options: string[] };

export const TESTE_DA_PAGINA = "site_tests(id, field, part, options, status)";

/** O banco ainda sem a tabela (o deploy chegou antes da migração): o PostgREST não conhece a ligação. */
export const semTabelaDeTeste = (codigo: string | undefined): boolean => codigo === "PGRST200";

/** `linhas` = o que veio embutido na página. Parte escondida no que está no ar, ou linha torta: sem teste. */
export function testeNoAr(linhas: unknown, escondidas: readonly string[]): TesteNoAr | null {
  const l = (Array.isArray(linhas) ? linhas[0] : null) as
    | { id?: unknown; field?: unknown; part?: unknown; options?: unknown; status?: unknown }
    | null
    | undefined;
  if (!l || l.status !== "rodando" || typeof l.id !== "string" || typeof l.field !== "string") return null;
  if (typeof l.part !== "string" || escondidas.includes(l.part)) return null;
  const options = l.options;
  if (!Array.isArray(options) || options.length < 2 || options.length > 3) return null;
  return options.every((o): o is string => typeof o === "string" && !!o) ? { id: l.id, field: l.field, options } : null;
}
