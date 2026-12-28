// apps/web/src/lib/stores/jornada-relatorio.ts
import "server-only";

import { dayBR } from "@/lib/date-br";
import {
  lerFicha, lerPaginaDePessoas, type FichaDaPessoa, type PaginaDePessoas, type PedidoDePessoas,
} from "@/lib/jornada/pessoas";
import {
  faixasDoFunil, lerCortes, lerRelatorio, type Corte, type CortesDaJornada, type PedidoDoRelatorio, type RelatorioDaJornada,
} from "@/lib/jornada/relatorio";
import type { ChaveDoFunil } from "@/lib/jornada/tipos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * As funções do relatório da Jornada (migração 20261224230000_jornada_relatorio.sql), todas só de `service_role`: é o
 * `p_tenant` daqui que isola as lojas, e ele vem sempre da sessão.
 */

/** O banco recusou um parâmetro (22023): a rota já conferiu a forma, então é funil que a loja apagou. Vira 400. */
export class PedidoRecusado extends Error {}
/** Passou do `statement_timeout` do banco (57014; 8 s em produção). */
export class ConsultaDemorada extends Error {}

/** Só o código do erro: a mensagem do Postgres pode repetir o que a pessoa digitou na busca. */
export async function chamar(funcao: string, parametros: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await getSupabaseAdmin().rpc(funcao, parametros);
  if (!error) return data;
  if (error.code === "22023") throw new PedidoRecusado(funcao);
  if (error.code === "57014") throw new ConsultaDemorada(funcao);
  if (error.message === "pessoa_nao_encontrada") return null;
  throw new Error(`${funcao}: ${error.code || "sem código"}`);
}

const quandos = (funil: ChaveDoFunil) => faixasDoFunil(funil).faixas.map((f) => f.quando);

export async function relatorioDaJornada(tenantId: string, p: PedidoDoRelatorio): Promise<RelatorioDaJornada> {
  const bruto = await chamar("journey_report", {
    p_tenant: tenantId, p_de: p.periodo.de, p_ate: p.periodo.ate, p_funil: p.funil, p_faixas: quandos(p.funil),
    p_credito: p.credito, p_compras: p.compras,
  });
  return lerRelatorio(bruto, faixasDoFunil(p.funil));
}

/** O dia da primeira visita medida; `null` sem nenhuma. A montada depois (`retroativo`) não conta: ninguém mediu aquela página. */
export async function medidaDesde(tenantId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("journey_visits")
    .select("started_at")
    .eq("tenant_id", tenantId)
    .neq("origin", "retroativo")
    .order("started_at")
    .limit(1);
  if (error) throw new Error(`journey_visits: ${error.code || "sem código"}`);
  return data.length > 0 ? dayBR(new Date(data[0].started_at)) : null;
}

export async function cortesDaJornada(tenantId: string, por: Corte, p: PedidoDoRelatorio): Promise<CortesDaJornada> {
  const bruto = await chamar("journey_breakdown", {
    p_tenant: tenantId, p_de: p.periodo.de, p_ate: p.periodo.ate, p_por: por, p_funil: p.funil, p_credito: p.credito,
    p_compras: p.compras,
  });
  return lerCortes(bruto, por);
}

export async function pessoasDaJornada(tenantId: string, p: PedidoDePessoas): Promise<PaginaDePessoas> {
  const bruto = await chamar("journey_people_page", {
    p_tenant: tenantId, p_de: p.periodo.de, p_ate: p.periodo.ate, p_funil: p.funil, p_faixas: quandos(p.funil),
    p_filtro: p.filtro, p_busca: p.busca, p_depois: p.depois, p_limite: p.limite,
  });
  return lerPaginaDePessoas(bruto);
}

/** `null` quando não é desta loja. */
export async function fichaDaPessoa(tenantId: string, id: string): Promise<FichaDaPessoa | null> {
  return lerFicha(await chamar("journey_person", { p_tenant: tenantId, p_pessoa: id }));
}

/** Não se desfaz. Devolve quem ficou, ou `null` quando uma das duas não é desta loja. */
export async function unirPessoas(tenantId: string, fica: string, sai: string): Promise<string | null> {
  const id = await chamar("journey_merge", { p_tenant: tenantId, p_fica: fica, p_sai: sai });
  return typeof id === "string" ? id : null;
}

/** `false` quando não é desta loja. */
export async function esquecerPessoa(tenantId: string, id: string): Promise<boolean> {
  return (await chamar("journey_forget", { p_tenant: tenantId, p_pessoa: id })) === true;
}
