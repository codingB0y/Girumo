import "server-only";

import type { ViaDaLigacao } from "@/lib/jornada/tipos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * As vendas da Jornada à espera do detalhe do pedido no Bling. Só leitura: quem grava é `gravarVenda`. Service-role passa
 * por cima do RLS: o `.eq("tenant_id")` é a proteção real. Erro do banco sobe só com o código.
 */

const TABELA = "journey_sales";
const LOTE = 100;

export type VendaSemDetalhe = {
  /** O id do pedido no Bling. */
  pedido: number;
  em: Date;
  pagaEm: Date | null;
  numeroNaYampi: string | null;
  /** O número da loja já gravado na linha. */
  numeroNoBling: string | null;
  jaTinhaCodigo: boolean;
};

function falha(e: { code?: string }): Error {
  return new Error(`${TABELA}: ${e.code || "sem código"}`);
}

/** Da mais nova para a mais antiga: é a que ainda pode ganhar o código, e a que a loja está olhando. */
export async function vendasSemDetalhe(tenantId: string, limite: number): Promise<VendaSemDetalhe[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .select("bling_order_id, sold_at, paid_at, yampi_number, store_number, visitor_via, ad_code")
    .eq("tenant_id", tenantId)
    .is("detail_pending", true)
    .not("bling_order_id", "is", null)
    .is("forgotten_at", null)
    .order("sold_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(limite);
  if (error) throw falha(error);
  type Linha = {
    bling_order_id: number | string; sold_at: string; paid_at: string | null; yampi_number: string | null; store_number: string | null;
    visitor_via: ViaDaLigacao | null; ad_code: string | null;
  };
  return ((data ?? []) as Linha[]).map((l) => ({
    pedido: Number(l.bling_order_id), em: new Date(l.sold_at), pagaEm: l.paid_at ? new Date(l.paid_at) : null,
    numeroNaYampi: l.yampi_number, numeroNoBling: l.store_number,
    jaTinhaCodigo: l.visitor_via === "codigo" || !!l.ad_code,
  }));
}

export type VendaConhecida = { viaDoVisitante: ViaDaLigacao | null; temAnuncio?: boolean };

/** As vendas que a Jornada já tem com estes pedidos do Bling, e como acharam a visita. */
export async function vendasConhecidas(tenantId: string, pedidos: readonly number[]): Promise<Map<number, VendaConhecida>> {
  const achadas = new Map<number, VendaConhecida>();
  for (let i = 0; i < pedidos.length; i += LOTE) {
    const { data, error } = await getSupabaseAdmin()
      .from(TABELA)
      .select("bling_order_id, visitor_via, ad_code")
      .eq("tenant_id", tenantId)
      .in("bling_order_id", pedidos.slice(i, i + LOTE));
    if (error) throw falha(error);
    for (const l of (data ?? []) as { bling_order_id: number | string; visitor_via: ViaDaLigacao | null; ad_code: string | null }[]) {
      achadas.set(Number(l.bling_order_id), { viaDoVisitante: l.visitor_via, ...(l.ad_code ? { temAnuncio: true } : {}) });
    }
  }
  return achadas;
}
