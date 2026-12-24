import "server-only";

import { MAXIMO_DE_PERGUNTAS, type RespostaDoQuiz } from "@/lib/jornada/quiz";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** `journey_events` dura 90 dias. */
const DIAS = 90;

/**
 * Uma contagem por pergunta, sem trazer linha nenhuma. Loja e `at` na ponta do índice
 * `journey_events_tenant_at_idx (tenant_id, at desc)`. Vem cortada na última pergunta que alguém viu.
 */
export async function perguntasDoQuiz(tenantId: string, agora = new Date()): Promise<RespostaDoQuiz> {
  const desde = new Date(agora.getTime() - DIAS * 86_400_000).toISOString();
  const perguntas = await Promise.all(
    Array.from({ length: MAXIMO_DE_PERGUNTAS }, async (_, i) => {
      const n = i + 1;
      const r = await getSupabaseAdmin()
        .from("journey_events")
        .select("*", { head: true, count: "exact" })
        .eq("tenant_id", tenantId)
        .gte("at", desde)
        .eq("kind", "clique")
        .eq("label", `pergunta:${n}`);
      // Resposta a HEAD não tem corpo: sobra o status para o log.
      if (r.error) throw new Error(`journey_events respondeu ${r.status}`);
      return { n, pessoas: r.count ?? 0 };
    }),
  );
  const ate = perguntas.reduce((ultima, p) => (p.pessoas > 0 ? p.n : ultima), 0);
  return { desde, perguntas: perguntas.slice(0, ate) };
}
