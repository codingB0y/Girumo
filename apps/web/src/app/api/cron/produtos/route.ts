import { isCronAuthorized } from "@/lib/cron-auth";
import { chaveDeIntegracoes } from "@/lib/security/secret-box";
import { listarLojasParaAtualizar } from "@/lib/stores/store-product-sync";
import { executarCronBrindes } from "@/lib/yampi/brinde";
import { executarCronProdutos } from "@/lib/yampi/produtos";
import { depsDeProdutos, depsDoBrinde } from "@/lib/yampi/produtos-servidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/produtos — Vercel Cron a cada 5 min com `Authorization: Bearer <CRON_SECRET>`. Só lojas com o site
 * ligado: baixa o estoque pelos avisos de pedido, de hora em hora (ou para continuar uma rodada) lê o catálogo e, a cada
 * 10 min, o brinde.
 * A resposta só conta: nunca leva id de loja.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!chaveDeIntegracoes()) return Response.json({ ok: true, pulado: "indisponivel" });
  try {
    // Depois disto não sobra tempo de função (maxDuration) para uma Yampi lenta.
    const prazoDosBrindes = Date.now() + 240_000;
    const lojas = await listarLojasParaAtualizar();
    const resumo = await executarCronProdutos(depsDeProdutos, async () => lojas);
    // Falha no brinde só é contada: não muda o resultado da atualização dos produtos.
    const brindes = await executarCronBrindes(depsDoBrinde, lojas.map((l) => l.tenantId), prazoDosBrindes);
    return Response.json({ ok: resumo.erros === 0, ...resumo, brindes }, { status: resumo.erros === 0 ? 200 : 500 });
  } catch (e) {
    console.error(`[produtos/cron] lojas: ${e instanceof Error ? e.name : "erro"}`);
    return Response.json({ ok: false }, { status: 500 });
  }
}
