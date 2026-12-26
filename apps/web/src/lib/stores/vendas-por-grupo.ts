import "server-only";

import type { VendasDaLoja } from "@/lib/painel/resultados";
import type { VendasPorGrupo } from "@/lib/resultados/vendas-por-grupo";
import { toCents } from "@/lib/stores/vendas";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { monthRange } from "@/lib/vendas/month";

/**
 * As somas de Resultados (migração 20261226100000_sales_by_group.sql), todas só de `service_role`: é o `p_tenant` daqui
 * que isola as lojas, e ele vem sempre da sessão. A regra de que grupo é cada venda mora no banco (`sales_first_group`).
 */
async function chamar<T>(funcao: string, parametros: Record<string, unknown>): Promise<T[]> {
  const { data, error } = await getSupabaseAdmin().rpc(funcao, parametros);
  if (error) throw new Error(`${funcao}: ${error.code || "sem código"}`);
  return (data ?? []) as T[];
}

/** `numeric` pode chegar do PostgREST em texto. */
type LinhaDoGrupo = { whatsapp_group_id: string | null; group_name: string | null; total: number | string; sales: number; buyers: number };
type LinhaDaCampanha = { campaign_id: string | null; total: number | string; sales: number };

/** Quanto cada grupo vendeu no mês de Brasília. Recebe um mês já validado. */
export async function vendasPorGrupoDoMes(tenantId: string, mes: string): Promise<VendasPorGrupo> {
  const { start, end } = monthRange(mes);
  const [linhas, meses] = await Promise.all([
    chamar<LinhaDoGrupo>("sales_by_group", { p_tenant: tenantId, p_from: start, p_to: end }),
    chamar<string>("sales_months", { p_tenant: tenantId }),
  ]);
  const fora = linhas.find((l) => l.whatsapp_group_id === null);
  return {
    mes,
    total: toCents(linhas.reduce((soma, l) => soma + Number(l.total), 0)),
    vendas: linhas.reduce((soma, l) => soma + l.sales, 0),
    grupos: linhas
      .flatMap((l) => (l.whatsapp_group_id === null ? [] : [{
        id: l.whatsapp_group_id, nome: l.group_name, total: Number(l.total), vendas: l.sales, compradoras: l.buyers,
      }]))
      .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id)),
    fora: { total: Number(fora?.total ?? 0), vendas: fora?.sales ?? 0 },
    meses,
  };
}

/** Tudo o que a loja vendeu desde o início, por campanha. */
export async function vendasDaLoja(tenantId: string): Promise<VendasDaLoja> {
  const linhas = await chamar<LinhaDaCampanha>("sales_by_campaign", { p_tenant: tenantId });
  return {
    total: toCents(linhas.reduce((soma, l) => soma + Number(l.total), 0)),
    vendas: linhas.reduce((soma, l) => soma + l.sales, 0),
    campanhas: linhas.map((l) => ({ id: l.campaign_id, total: Number(l.total) })),
  };
}
