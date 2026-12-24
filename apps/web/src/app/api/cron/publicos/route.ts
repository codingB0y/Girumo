import { isCronAuthorized } from "@/lib/cron-auth";
import { destinoGoogle } from "@/lib/jornada/publicos/google";
import { criarTarefaPublicos } from "@/lib/jornada/publicos/tarefa";
import { executarRodada, motivoSemDado } from "@/lib/jornada/vendas/rodada";
import { abrirFonte, avancarFonte, fecharFonte, lojasComJornada } from "@/lib/stores/jornada-fontes";
import { lojasComSaida } from "@/lib/stores/jornada-publicos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Nada começa depois de 235 s; o resto é a folga para o pedido que está no ar. */
export const maxDuration = 300;

const HORA_MS = 3_600_000;

/**
 * GET /api/cron/publicos: pelo Vercel Cron (vercel.json), de hora em hora, com `Authorization: Bearer <CRON_SECRET>`. Conta
 * cada público uma vez por dia nas lojas com a Jornada ligada, manda a diferença dos que a loja ligou e tira quem tem de
 * sair, também em loja que desligou a Jornada. Fora do cron de 5 min porque a cota do Google é do projeto inteiro e uma
 * lista tem dezenas de milhares de pessoas. A resposta só conta: nunca leva id de loja.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const resumo = await executarRodada(
      {
        agora: () => Date.now(),
        lojas: async () => {
          const lojas = [...new Set([...(await lojasComJornada()), ...(await lojasComSaida())])].sort();
          // O rodízio de `executarRodada` anda de 5 em 5 min: numa agenda de hora em hora, a primeira seria sempre a mesma.
          const i = lojas.length > 0 ? Math.floor(Date.now() / HORA_MS) % lojas.length : 0;
          return [...lojas.slice(i), ...lojas.slice(0, i)];
        },
        abrir: (tenantId, fonte) => abrirFonte(tenantId, fonte),
        avancar: avancarFonte,
        fechar: (f, fim) => fecharFonte(f, fim),
        limpar: async () => ({}),
      },
      // Um freio só, de todas as lojas: o "pare" do Google a uma vale para as outras.
      [criarTarefaPublicos([destinoGoogle({ pedidos: 0, parado: false })])],
      req.headers.get("x-vercel-cron-schedule"),
    );
    return Response.json({ ok: resumo.erros === 0, ...resumo }, { status: resumo.erros === 0 ? 200 : 500 });
  } catch (e) {
    // Só a lista de lojas lança; daqui a uma hora tenta de novo.
    console.error(`[publicos/cron] lojas: ${motivoSemDado(e)}`);
    return Response.json({ error: "falhou" }, { status: 500 });
  }
}
