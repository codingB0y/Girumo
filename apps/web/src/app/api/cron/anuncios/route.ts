import { isCronAuthorized } from "@/lib/cron-auth";
import { credenciaisGoogle } from "@/lib/google-ads/oauth";
import { criarTarefaGoogle } from "@/lib/jornada/gasto/google";
import { criarTarefaPalavras } from "@/lib/jornada/gasto/palavras";
import { girar } from "@/lib/jornada/gasto/ritmo";
import { executarRodada, motivoSemDado } from "@/lib/jornada/vendas/rodada";
import { chaveDeIntegracoes } from "@/lib/security/secret-box";
import { abrirFonte, avancarFonte, fecharFonte } from "@/lib/stores/jornada-fontes";
import { lojasParaLerGasto } from "@/lib/stores/jornada-gasto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Nada começa depois de 240 s (140 s do gasto, 100 s das palavras); o resto é a folga para o que está no meio terminar. */
export const maxDuration = 300;

/**
 * GET /api/cron/anuncios: pelo Vercel Cron (vercel.json), 4 vezes por dia, com `Authorization: Bearer <CRON_SECRET>`: o
 * gasto diário do Google Ads das lojas com a Jornada ligada e a conta escolhida e, depois, a palavra comprada de cada
 * clique, o custo por palavra e os termos pesquisados. Fora do cron de 5 min porque a cota do Google é do projeto inteiro. A resposta só conta: nunca leva id de loja.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!chaveDeIntegracoes() || !credenciaisGoogle()) return Response.json({ ok: true, pulado: "indisponivel" });
  try {
    const resumo = await executarRodada(
      {
        agora: () => Date.now(),
        lojas: async () => girar(await lojasParaLerGasto(), Date.now()),
        abrir: (tenantId, fonte) => abrirFonte(tenantId, fonte),
        avancar: avancarFonte,
        fechar: (f, fim) => fecharFonte(f, fim),
        limpar: async () => ({}),
      },
      [criarTarefaGoogle(), criarTarefaPalavras()],
      req.headers.get("x-vercel-cron-schedule"),
    );
    return Response.json({ ok: resumo.erros === 0, ...resumo }, { status: resumo.erros === 0 ? 200 : 500 });
  } catch (e) {
    // Só a lista de lojas lança; daqui a 6 h tenta de novo.
    console.error(`[anuncios/cron] lojas: ${motivoSemDado(e)}`);
    return Response.json({ error: "falhou" }, { status: 500 });
  }
}
