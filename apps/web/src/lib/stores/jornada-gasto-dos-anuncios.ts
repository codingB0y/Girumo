import "server-only";

import { comGastoDaJornada, type GastoDaCampanha } from "@/lib/resultados/gasto-da-jornada";
import type { Periodo } from "@/lib/resultados/periodo-anuncios";
import type { RelatorioAnuncios } from "@/lib/resultados/relatorio-anuncios";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { lancamentosTrocados } from "./jornada-gasto-meta";

/**
 * O gasto da Jornada para a aba Anúncios. As funções são só de `service_role` e recebem a loja por parâmetro, sempre a da
 * sessão. Elas devolvem conjuntos de linhas: tudo paginado, porque o PostgREST corta em 1.000 sem avisar.
 */
const PAGINA = 1000;

type Lido = { data: unknown; error: { code?: string } | null };

async function paginado<T>(funcao: string, parametros: Record<string, unknown>, ordem: readonly string[]): Promise<T[]> {
  const linhas: T[] = [];
  for (;;) {
    let consulta = getSupabaseAdmin().rpc(funcao, parametros);
    for (const coluna of ordem) consulta = consulta.order(coluna);
    const { data, error } = (await consulta.range(linhas.length, linhas.length + PAGINA - 1)) as Lido;
    if (error) throw new Error(`${funcao}: ${error.code || "sem código"}`);
    const lidas = (data ?? []) as T[];
    linhas.push(...lidas);
    if (lidas.length < PAGINA) return linhas;
  }
}

export async function relatorioComGastoDaJornada(
  tenantId: string,
  periodo: Periodo,
  relatorio: RelatorioAnuncios,
): Promise<RelatorioAnuncios> {
  const textos = relatorio.linhas.flatMap((l) => (l.nivel === "campanha" && l.cadastros > 0 && l.campanha ? [l.campanha] : []));
  const [gastos, pares, conversas] = await Promise.all([
    paginado<{ campaign: string; cost: number | string }>(
      "journey_spend", { p_tenant: tenantId, p_de: periodo.de, p_ate: periodo.ate }, ["platform", "campaign", "adset_id", "ad_id"],
    ),
    textos.length === 0
      ? []
      : paginado<{ texto: string; campanha: string | null }>(
        "journey_rel_match", { p_tenant: tenantId, p_numeros: textos.map(() => ""), p_textos: textos }, ["texto"],
      ),
    // As conversas são um extra: falha nelas (função ainda sem migração, o que for) nunca derruba o gasto.
    conversasDaJornada(tenantId, periodo).catch((e: Error) => {
      console.error(`[jornada] conversas ${tenantId}: ${e.message}`);
      return [];
    }),
  ]);
  return comGastoDaJornada(
    relatorio,
    gastos.map((g): GastoDaCampanha => ({ campaign: g.campaign, cost: Number(g.cost) })),
    new Map(pares.flatMap((p) => (p.campanha ? [[p.texto, p.campanha] as const] : []))),
    conversas,
  );
}

/** Conversas que a plataforma informa. `ad_id` nulo = a linha da campanha (total menos anúncios), que pode ser negativa. */
export type ConversasInformadas = {
  platform: string;
  campaign_id: string;
  /** O mesmo nome de `journey_spend.campaign`. */
  campaign: string;
  ad_id: string | null;
  conversations: number;
};

export async function conversasDaJornada(tenantId: string, periodo: Periodo): Promise<ConversasInformadas[]> {
  const linhas = await paginado<ConversasInformadas>(
    "journey_spend_conversations", { p_tenant: tenantId, p_de: periodo.de, p_ate: periodo.ate }, ["platform", "campaign_id", "ad_id"],
  );
  return linhas.map((l) => ({ ...l, conversations: Number(l.conversations) }));
}

/** Os lançamentos à mão que o automático substituiu em algum dia: `id` → de quando até quando. */
export async function lancamentosTrocadosDaLoja(
  tenantId: string,
  lancamentos: readonly { id: string; utm_campaign: string; starts_on: string; ends_on: string }[],
): Promise<Record<string, { de: string; ate: string }>> {
  if (lancamentos.length === 0) return {};
  const campanhas = await paginado<Parameters<typeof lancamentosTrocados>[0][number]>(
    "journey_spend_campaigns", { p_tenant: tenantId }, ["platform", "campaign_id"],
  );
  return Object.fromEntries(lancamentos.flatMap((l) => {
    const [t] = lancamentosTrocados(campanhas, [l], ["google", "meta"]);
    return t ? [[l.id, { de: t.de, ate: t.ate }]] : [];
  }));
}
