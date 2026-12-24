// apps/web/src/app/api/jornada/cortes/route.ts
import { erroDaJornada, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { cortesSemGasto, lerPedidoDeCortes, type RespostaDosCortes } from "@/lib/jornada/relatorio";
import { cortesDaJornada } from "@/lib/stores/jornada-relatorio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/jornada/cortes?por=origem|campanha|pagina|funil|palavra|produto, mais os parâmetros do relatório. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  const lido = lerPedidoDeCortes(new URL(req.url).searchParams, new Date());
  if (!lido.ok) return recusa(lido.erro);
  const { por, ...pedido } = lido.pedido;
  try {
    const cortes = await cortesDaJornada(loja.tenantId, por, pedido);
    const corpo: RespostaDosCortes = { periodo: pedido.periodo, por, ...(loja.veGasto ? cortes : cortesSemGasto(cortes)) };
    return resposta(corpo, 200);
  } catch (e) {
    return erroDaJornada("cortes", loja.tenantId, e, "Não deu para montar a tabela.");
  }
}
