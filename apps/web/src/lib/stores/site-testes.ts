import { getSupabaseAdmin } from "@/lib/supabase/server";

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

// --- O painel ------------------------------------------------------------------------------------
// Service-role passa por cima do RLS: o filtro `tenant_id` é a proteção real.

const TABELA = "site_tests";
const COLUNAS = "id, page_id, field, options, addresses, status, started_at, ended_at, winner, reason";

export type LinhaDoTeste = {
  id: string;
  page_id: string;
  field: string;
  options: string[];
  addresses: string[];
  status: "rodando" | "parado";
  started_at: string;
  ended_at: string | null;
  winner: number | null;
  reason: "escolhida" | "campo_mudou" | "parte_escondida" | "pausada" | null;
};

/** O mais novo da página: só um roda por vez, e nenhum começa com outro rodando. */
export async function ultimoTesteDaPagina(tenantId: string, pageId: string): Promise<LinhaDoTeste | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .select(COLUNAS)
    .eq("tenant_id", tenantId)
    .eq("page_id", pageId)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as LinhaDoTeste | null;
}

export async function testeDaPagina(tenantId: string, pageId: string, id: string): Promise<LinhaDoTeste | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .select(COLUNAS)
    .eq("tenant_id", tenantId)
    .eq("page_id", pageId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as LinhaDoTeste | null;
}

const RECUSAS = ["pagina_nao_no_ar", "mudou", "ja_existe"] as const;
export type RecusaDoInicio = (typeof RECUSAS)[number];

/** A RPC confere, sob a trava da linha, que a página é da loja, está no ar e o campo publicado é `opcoes[0]`. */
export async function comecarTeste(o: {
  tenantId: string;
  pageId: string;
  campo: string;
  parte: string;
  opcoes: readonly string[];
  enderecos: readonly string[];
  por: string | null;
}): Promise<{ ok: true; id: string } | { ok: false; motivo: RecusaDoInicio }> {
  const { data, error } = await getSupabaseAdmin().rpc("site_test_start", {
    p_tenant: o.tenantId, p_page: o.pageId, p_field: o.campo, p_part: o.parte,
    p_options: o.opcoes, p_addresses: o.enderecos, p_por: o.por,
  });
  if (!error) return { ok: true, id: String(data) };
  const motivo = RECUSAS.find((r) => r === error.message);
  if (motivo) return { ok: false, motivo };
  throw new Error(error.message);
}

export async function resultadoDoTeste(
  tenantId: string,
  id: string,
): Promise<{ opcoes: { pessoas: number; converteram: number }[]; fora: number } | null> {
  const { data, error } = await getSupabaseAdmin().rpc("site_test_results", { p_tenant: tenantId, p_test: id });
  if (error) throw new Error(error.message);
  return data as { opcoes: { pessoas: number; converteram: number }[]; fora: number } | null;
}

export async function gravarEnderecosDoTeste(tenantId: string, id: string, enderecos: readonly string[]): Promise<void> {
  const { error } = await getSupabaseAdmin().from(TABELA).update({ addresses: enderecos }).eq("tenant_id", tenantId).eq("id", id);
  if (error) throw new Error(error.message);
}

/** Para mantendo a publicada. `false` = já não estava rodando. */
export async function encerrarTeste(tenantId: string, id: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({ status: "parado", ended_at: new Date().toISOString(), winner: 0, reason: "escolhida" })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", "rodando")
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return !!data;
}

/** Depois de publicar a escolhida: o gatilho já parou o teste (`campo_mudou`); aqui fica quem venceu. */
export async function marcarEscolha(tenantId: string, id: string, opcao: number): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({ winner: opcao, reason: "escolhida" })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", "parado");
  if (error) throw new Error(error.message);
}
