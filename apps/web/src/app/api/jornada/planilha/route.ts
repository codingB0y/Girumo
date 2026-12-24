// apps/web/src/app/api/jornada/planilha/route.ts
import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa } from "@/lib/jornada/painel-api";
import { csvDosCortes, nomeDaPlanilhaDaJornada } from "@/lib/jornada/planilha";
import { cortesSemGasto, lerPedidoDeCortes } from "@/lib/jornada/relatorio";
import { cortesDaJornada } from "@/lib/stores/jornada-relatorio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POR_MINUTO = 6;

/** GET /api/jornada/planilha — CSV com as linhas de `/api/jornada/cortes`, pelos mesmos parâmetros. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  const lido = lerPedidoDeCortes(new URL(req.url).searchParams, new Date());
  if (!lido.ok) return recusa(lido.erro);
  const limitado = await limiteDaLoja("jornada-planilha", loja.tenantId, POR_MINUTO);
  if (limitado) return limitado;
  const { por, ...pedido } = lido.pedido;
  try {
    const cortes = await cortesDaJornada(loja.tenantId, por, pedido);
    const { linhas } = loja.veGasto ? cortes : cortesSemGasto(cortes);
    return new Response(csvDosCortes(por, linhas, loja.veGasto), {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${nomeDaPlanilhaDaJornada(por, pedido.periodo)}"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return erroDaJornada("planilha", loja.tenantId, e, "Não deu para gerar a planilha.");
  }
}
