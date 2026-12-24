// apps/web/src/lib/stores/jornada-paginas-do-modelo.ts
import "server-only";

import type { FunilPronto } from "@/lib/jornada/tipos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * As páginas publicadas por modelo entram em `journey_pages` já com o funil, antes da primeira visita. Service-role
 * passa por cima do RLS: o `tenant_id` é a proteção real. O funil que a loja corrigiu (`manual`) não muda, e `form` e
 * `ignored` nunca são tocados.
 */

const TABELA = "journey_pages";

export async function registrarPaginasDoModelo(
  tenantId: string,
  paginas: readonly { host: string; path: string }[],
  funil: FunilPronto,
): Promise<void> {
  if (!paginas.length) return;
  const { error } = await getSupabaseAdmin()
    .from(TABELA)
    .upsert(
      paginas.map(({ host, path }) => ({ tenant_id: tenantId, host, path, funnel: funil, source: "modelo" })),
      { onConflict: "tenant_id,host,path", ignoreDuplicates: true },
    );
  if (error) throw new Error(error.message);
  for (const { host, path } of paginas) {
    const mudou = await getSupabaseAdmin()
      .from(TABELA)
      .update({ funnel: funil, source: "modelo" })
      .eq("tenant_id", tenantId)
      .eq("host", host)
      .eq("path", path)
      .in("source", ["auto", "modelo"]);
    if (mudou.error) throw new Error(mudou.error.message);
  }
}
