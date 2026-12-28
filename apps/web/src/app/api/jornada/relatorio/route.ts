// apps/web/src/app/api/jornada/relatorio/route.ts
import { erroDaJornada, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { lerPedidoDoRelatorio, relatorioSemGasto, type RespostaDoRelatorio } from "@/lib/jornada/relatorio";
import { medidaDesde, relatorioDaJornada } from "@/lib/stores/jornada-relatorio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/jornada/relatorio?de=&ate=&funil=&credito=&compras= — os números da loja, as origens e o cone de um funil. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  const lido = lerPedidoDoRelatorio(new URL(req.url).searchParams, new Date());
  if (!lido.ok) return recusa(lido.erro);
  try {
    const [relatorio, desde] = await Promise.all([relatorioDaJornada(loja.tenantId, lido.pedido), medidaDesde(loja.tenantId)]);
    const corpo: RespostaDoRelatorio = {
      periodo: lido.pedido.periodo,
      relatorio: loja.veGasto ? relatorio : relatorioSemGasto(relatorio),
      medidaDesde: desde,
    };
    return resposta(corpo, 200);
  } catch (e) {
    return erroDaJornada("relatorio", loja.tenantId, e, "Não deu para montar o funil.");
  }
}
