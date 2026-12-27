import "server-only";

import { isFirstPartyHost } from "@/lib/custom-domains/host";
import { PAGINAS_POR_VEZ, type CorpoDaPagina, type PaginaAchada } from "@/lib/jornada/ajustes";
import { caminhoLimpo } from "@/lib/jornada/caminho";
import { listaDaFrente, type LeiturasDaLista } from "@/lib/modelos/lista-da-frente";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { dominiosProprios, esquecerJornada } from "@/lib/stores/jornada-sites";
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
 * O que vai no filtro: o banco guarda o caminho codificado (`promo%C3%A7%C3%A3o`), e só passam letra, número e `._~/-`,
 * para o texto não virar outro filtro. O resto vira `_` (um caractere qualquer no `like`), que acha o original.
 */
function termo(q: string): string {
  // Metade de um par substituto faz o `encodeURI` lançar.
  const semEsquema = q.replace(/[\uD800-\uDFFF]/g, "_").replace(/^https?:\/\//i, "").slice(0, 100);
  return encodeURI(semEsquema).replace(/%25([0-9a-f]{2})/gi, "%$1").toLowerCase().replace(/[^a-z0-9._~/-]/g, "_");
}

/**
 * Quais endereços a Girumo serve: o host dela e os domínios próprios ativos da loja. A página de lá já grava o próprio
 * cadastro, e a etiqueta não lê o formulário dela. No domínio com o site da loja na frente, só o que ele busca aqui.
 */
export async function servidosPelaGirumo(
  tenantId: string,
  leituras?: LeiturasDaLista,
): Promise<(host: string, caminho: string) => boolean> {
  const proprios = await dominiosProprios(tenantId);
  const site = await getCustomDomain(tenantId, "site");
  const padroes = site?.status === "active" ? site.frontPaths : null;
  const naFrenteDe = padroes ? [site!.hostname, site!.aliasHostname] : [];
  let buscadas: Set<string> | null = null;
  if (padroes) {
    try {
      // A Jornada grava o caminho já limpo (id longo vira ":id").
      const { paginas } = await listaDaFrente(tenantId, padroes, leituras);
      buscadas = new Set(paginas.map((c) => caminhoLimpo(`https://x${c}`)?.caminho ?? c));
    } catch {
      // Sem a lista, fica como da Girumo: dizer que é da loja poderia abrir a leitura de formulário numa página nossa.
      console.error("[jornada] lista da frente não lida");
    }
  }
  return (host, caminho) =>
    buscadas && naFrenteDe.includes(host) ? buscadas.has(caminho) : isFirstPartyHost(host) || proprios.includes(host);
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
  const [{ data, error, count }, daGirumo] = await Promise.all([
    consulta
      .order("last_seen_at", { ascending: false })
      .order("host")
      .order("path")
      .range(o.de, o.de + PAGINAS_POR_VEZ - 1),
    servidosPelaGirumo(tenantId),
  ]);
  if (error) {
    if (error.code === FORA_DA_FAIXA) return { paginas: [], total: 0 };
    throw falha(error);
  }
  const paginas = ((data ?? []) as Linha[]).map((l) => ({
    host: l.host, caminho: l.path, funil: l.funnel, fonte: l.source, ignorada: l.ignored, formulario: l.form,
    daGirumo: daGirumo(l.host, l.path), vistaEm: l.last_seen_at,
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
