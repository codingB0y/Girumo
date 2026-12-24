import { isCronAuthorized } from "@/lib/cron-auth";
import { credenciaisGoogle } from "@/lib/google-ads/oauth";
import { contaDeServico } from "@/lib/google/conta-de-servico";
import { zernioApiKey } from "@/lib/ig/segredos";
import { criarTarefaDaBusca } from "@/lib/jornada/busca/tarefa";
import { conferirWhatsapps } from "@/lib/jornada/conversa/tarefa";
import { criarTarefaGoogle } from "@/lib/jornada/gasto/google";
import { criarTarefaMeta } from "@/lib/jornada/gasto/meta";
import { criarTarefaPalavras } from "@/lib/jornada/gasto/palavras";
import { girar } from "@/lib/jornada/gasto/ritmo";
import { executarRodada, motivoSemDado, type ResumoDaRodada, type Tarefa } from "@/lib/jornada/vendas/rodada";
import { chaveDeIntegracoes } from "@/lib/security/secret-box";
import { lojasParaLerBusca } from "@/lib/stores/jornada-busca";
import { abrirFonte, avancarFonte, fecharFonte } from "@/lib/stores/jornada-fontes";
import { lojasParaLerGasto } from "@/lib/stores/jornada-gasto";
import { lojasParaLerMeta } from "@/lib/stores/jornada-gasto-meta";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * Nada começa depois de 240 s em cada rodada (Google: 140 s do gasto e 100 s das palavras; Meta: 200 s; busca de graça:
 * 200 s), e todas correm em paralelo; o resto é folga.
 */
export const maxDuration = 300;

/**
 * GET /api/cron/anuncios: pelo Vercel Cron (vercel.json), 4 vezes por dia, com `Authorization: Bearer <CRON_SECRET>`: o
 * gasto diário do Google Ads das lojas com a Jornada ligada e a conta escolhida e, depois, a palavra comprada de cada
 * clique, o custo por palavra e os termos pesquisados. Fora do cron de 5 min porque a cota do Google é do projeto inteiro. A resposta só conta: nunca leva id de loja.
 *
 * O gasto da Meta (G2) e a busca de graça (G3, Search Console) rodam ao lado, cada um com a sua lista de lojas e a sua
 * credencial: a falta ou a queda de um não segura o outro. A conferência dos números do WhatsApp do atendimento (W1) anda
 * junto, para não ter agenda própria.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Parada dura da leitura da Meta: sobra folga para gravar antes de a função morrer (`maxDuration`).
  const corte = Date.now() + 260_000;
  const agenda = req.headers.get("x-vercel-cron-schedule");
  const rodar = (lojas: () => Promise<string[]>, tarefas: Tarefa[]) =>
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
      agenda,
    );
  const rodadas: Promise<ResumoDaRodada>[] = [];
  if (chaveDeIntegracoes() && credenciaisGoogle()) rodadas.push(rodar(lojasParaLerGasto, [criarTarefaGoogle(), criarTarefaPalavras()]));
  if (zernioApiKey()) {
    rodadas.push(rodar(lojasParaLerMeta, [criarTarefaMeta(undefined, () => Date.now() >= corte)]));
    rodadas.push(conferirWhatsapps(() => Date.now() >= corte));
  }
  if (contaDeServico()) rodadas.push(rodar(lojasParaLerBusca, [criarTarefaDaBusca()]));
  if (rodadas.length === 0) return Response.json({ ok: true, pulado: "indisponivel" });

  // `lojas` é a soma das rodadas: a mesma loja pode estar em várias.
  const resumo: ResumoDaRodada = { lojas: 0, feitas: {}, limpos: null, erros: 0 };
  let listasQueFalharam = 0;
  for (const r of await Promise.allSettled(rodadas)) {
    if (r.status === "fulfilled") {
      resumo.lojas += r.value.lojas;
      resumo.erros += r.value.erros;
      Object.assign(resumo.feitas, r.value.feitas);
    } else {
      // Só a lista de lojas lança; daqui a 6 h tenta de novo.
      listasQueFalharam += 1;
      console.error(`[anuncios/cron] lojas: ${motivoSemDado(r.reason)}`);
    }
  }
  if (listasQueFalharam === rodadas.length) return Response.json({ error: "falhou" }, { status: 500 });
  resumo.erros += listasQueFalharam;
  return Response.json({ ok: resumo.erros === 0, ...resumo }, { status: resumo.erros === 0 ? 200 : 500 });
}
