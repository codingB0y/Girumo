import { isCronAuthorized } from "@/lib/cron-auth";
import { credenciaisGoogle } from "@/lib/google-ads/oauth";
import { contaDeServico } from "@/lib/google/conta-de-servico";
import { criarTarefaDaBusca } from "@/lib/jornada/busca/tarefa";
import { criarTarefaGoogle } from "@/lib/jornada/gasto/google";
import { criarTarefaPalavras } from "@/lib/jornada/gasto/palavras";
import { girar } from "@/lib/jornada/gasto/ritmo";
import { executarRodada, motivoSemDado, type ResumoDaRodada, type Tarefa } from "@/lib/jornada/vendas/rodada";
import { chaveDeIntegracoes } from "@/lib/security/secret-box";
import { lojasParaLerBusca } from "@/lib/stores/jornada-busca";
import { abrirFonte, avancarFonte, fecharFonte } from "@/lib/stores/jornada-fontes";
import { lojasParaLerGasto } from "@/lib/stores/jornada-gasto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * Nada começa depois de 240 s (140 s do gasto, 100 s das palavras; a busca de graça tem 200 s, em
 * paralelo); o resto é a folga para o que está no meio terminar. */
export const maxDuration = 300;

/**
 * GET /api/cron/anuncios: pelo Vercel Cron (vercel.json), 4 vezes por dia, com `Authorization: Bearer <CRON_SECRET>`: o
 * gasto diário do Google Ads das lojas com a Jornada ligada e a conta escolhida e, depois, a palavra comprada de cada
 * clique, o custo por palavra e os termos pesquisados. Fora do cron de 5 min porque a cota do Google é do projeto inteiro.
 * Ao lado, numa rodada própria e sem depender do Google Ads, a busca de graça (Search Console).
 * A resposta só conta: nunca leva id de loja.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const comGasto = !!chaveDeIntegracoes() && !!credenciaisGoogle();
  const comBusca = contaDeServico() !== null;
  if (!comGasto && !comBusca) return Response.json({ ok: true, pulado: "indisponivel" });
  const rodada = (lojas: () => Promise<string[]>, tarefas: Tarefa[]) =>
    executarRodada(
      {
        agora: () => Date.now(),
        lojas: async () => girar(await lojas(), Date.now()),
        abrir: (tenantId, fonte) => abrirFonte(tenantId, fonte),
        avancar: avancarFonte,
        fechar: (f, fim) => fecharFonte(f, fim),
        limpar: async () => ({}),
      },
      tarefas,
      req.headers.get("x-vercel-cron-schedule"),
    );
  const rodadas = await Promise.allSettled([
    ...(comGasto ? [rodada(lojasParaLerGasto, [criarTarefaGoogle(), criarTarefaPalavras()])] : []),
    // Prazo próprio: a busca não disputa o tempo dos anúncios.
    ...(comBusca ? [rodada(lojasParaLerBusca, [criarTarefaDaBusca()])] : []),
  ]);
  const resumo: ResumoDaRodada = { lojas: 0, feitas: {}, limpos: null, erros: 0 };
  for (const r of rodadas) {
    if (r.status === "rejected") {
      // Só a lista de lojas lança; daqui a 6 h tenta de novo.
      resumo.erros += 1;
      console.error(`[anuncios/cron] lojas: ${motivoSemDado(r.reason)}`);
      continue;
    }
    resumo.lojas = Math.max(resumo.lojas, r.value.lojas);
    Object.assign(resumo.feitas, r.value.feitas);
    resumo.erros += r.value.erros;
  }
  if (rodadas.every((r) => r.status === "rejected")) return Response.json({ error: "falhou" }, { status: 500 });
  return Response.json({ ok: resumo.erros === 0, ...resumo }, { status: resumo.erros === 0 ? 200 : 500 });
}
