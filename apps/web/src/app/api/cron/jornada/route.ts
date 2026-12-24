import { isCronAuthorized } from "@/lib/cron-auth";
import { limparTudo } from "@/lib/jornada/vendas/faxina";
import { executarRodada, motivoSemDado, TAREFAS } from "@/lib/jornada/vendas/rodada";
import { abrirFonte, avancarFonte, fecharFonte, limparJornada, lojasComJornada } from "@/lib/stores/jornada-fontes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Nenhuma tarefa começa depois de 240 s (`rodada.ts`); o resto é a folga para a do meio terminar e responder. */
export const maxDuration = 300;

/**
 * GET /api/cron/jornada — pelo Vercel Cron (vercel.json) com `Authorization: Bearer <CRON_SECRET>`, em duas agendas: a
 * de 5 min (vendas e crédito das lojas com a Jornada ligada) e a das 07:00 UTC (faxina), separadas pelo
 * `x-vercel-cron-schedule`. Não chama a API do Bling nem a da Yampi. A resposta só conta: nunca leva id de loja.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const resumo = await executarRodada(
      {
        agora: () => Date.now(),
        lojas: lojasComJornada,
        abrir: (tenantId, fonte) => abrirFonte(tenantId, fonte),
        avancar: avancarFonte,
        fechar: (f, fim) => fecharFonte(f, fim),
        limpar: (acabou) => limparTudo(limparJornada, acabou),
      },
      TAREFAS,
      req.headers.get("x-vercel-cron-schedule"),
    );
    return Response.json({ ok: resumo.erros === 0, ...resumo }, { status: resumo.erros === 0 ? 200 : 500 });
  } catch (e) {
    // Só a lista de lojas lança; daqui a 5 min tenta de novo.
    console.error(`[jornada/cron] lojas: ${motivoSemDado(e)}`);
    return Response.json({ error: "falhou" }, { status: 500 });
  }
}
