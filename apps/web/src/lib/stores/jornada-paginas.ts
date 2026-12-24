import "server-only";

import { PAGINAS_POR_VEZ, type CorpoDaPagina, type PaginaAchada } from "@/lib/jornada/ajustes";
import { esquecerJornada } from "@/lib/stores/jornada-sites";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * As páginas que a etiqueta achou (`journey_pages`), para a tela Rastreamento. Só lê e corrige: quem cria página é o
 * coletor. Service-role passa por cima do RLS: o `.eq("tenant_id")` é a proteção real.
 */

const TABELA = "journey_pages";
/** `offset` depois do fim da lista. */
const FORA_DA_FAIXA = "PGRST103";

const falha = (e: { code?: string }) => new Error(`${TABELA}: ${e.code || "sem código"}`);

type Linha = {
  host: string;
  path: string;
  funnel: PaginaAchada["funil"];
  source: PaginaAchada["fonte"];
  ignored: boolean;
  form: PaginaAchada["formulario"];
  last_seen_at: string;
};

/**
 * O que vai no filtro: só letra, número e `._~/-`, para o texto não virar outro filtro. `%` e `_` viram `_` (um
 * caractere qualquer no `like`), que acha os dois.
 */
function termo(q: string): string {
  return q.toLowerCase().replace(/^https?:\/\//, "").replace(/%/g, "_").replace(/[^a-z0-9._~/-]/g, "").slice(0, 100);
}

export async function listarPaginas(
  tenantId: string,
  o: { q: string; ignoradas: boolean; de: number },
): Promise<{ paginas: PaginaAchada[]; total: number }> {
  let consulta = getSupabaseAdmin()
    .from(TABELA)
    .select("host, path, funnel, source, ignored, form, last_seen_at", { count: "exact" })
    .eq("tenant_id", tenantId)
    .eq("ignored", o.ignoradas);
  const t = termo(o.q);
  if (t) consulta = consulta.or(`path.ilike.*${t}*,host.ilike.*${t}*`);
  const { data, error, count } = await consulta
    .order("last_seen_at", { ascending: false })
    .order("host")
    .order("path")
    .range(o.de, o.de + PAGINAS_POR_VEZ - 1);
  if (error) {
    if (error.code === FORA_DA_FAIXA) return { paginas: [], total: 0 };
    throw falha(error);
  }
  const paginas = ((data ?? []) as Linha[]).map((l) => ({
    host: l.host, caminho: l.path, funil: l.funnel, fonte: l.source, ignorada: l.ignored, formulario: l.form, vistaEm: l.last_seen_at,
  }));
  return { paginas, total: count ?? paginas.length };
}

/** `false` = esta loja não tem a página (ou ela não tem formulário para desligar). */
export async function mudarPagina(tenantId: string, c: CorpoDaPagina): Promise<boolean> {
  const muda: Partial<Linha> = {};
  // `manual`, senão a faxina leva a correção junto com a página velha.
  if (c.funil !== undefined) Object.assign(muda, { funnel: c.funil, source: "manual" });
  if (c.ignorada !== undefined) Object.assign(muda, { ignored: c.ignorada, source: "manual" });
  if (c.formulario !== undefined) muda.form = c.formulario;

  const atualizar = (colunas: Partial<Linha>) =>
    getSupabaseAdmin().from(TABELA).update(colunas).eq("tenant_id", tenantId).eq("host", c.host).eq("path", c.caminho);
  let consulta = atualizar(muda);
  if (c.formulario !== undefined) consulta = consulta.neq("form", "nenhum");
  const { data, error } = await consulta.select("path");
  if (error) throw falha(error);
  if ((data ?? []).length === 0) return false;
  // Página que não é da loja não continua com o formulário lido.
  if (c.ignorada) {
    const { error: erroDoForm } = await atualizar({ form: "desligado" }).eq("form", "ligado");
    if (erroDoForm) throw falha(erroDoForm);
  }
  esquecerJornada(tenantId);
  return true;
}
