import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa } from "@/lib/jornada/painel-api";
import { csvDasPalavras, FILTROS_DE_TIPO, linhasDoTipo } from "@/lib/jornada/palavras";
import { lerPedidoDoRelatorio } from "@/lib/jornada/relatorio";
import { palavrasDaLoja } from "@/lib/stores/jornada-palavras-tela";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** O mesmo teto da planilha dos cortes, e somado a ele. */
const POR_MINUTO = 6;

/** GET /api/jornada/palavras/planilha — CSV com as linhas e o arredondamento da tela; `tipo=todas|anuncio|graca`. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  const agora = new Date();
  const busca = new URL(req.url).searchParams;
  const lido = lerPedidoDoRelatorio(busca, agora);
  if (!lido.ok) return recusa(lido.erro);
  const tipo = FILTROS_DE_TIPO.find((t) => t === (busca.get("tipo") ?? "todas"));
  if (!tipo) return recusa("Tipo inválido: todas, anuncio ou graca.");
  const limitado = await limiteDaLoja("jornada-planilha", loja.tenantId, POR_MINUTO);
  if (limitado) return limitado;
  try {
    const { linhas, veGasto, periodo } = await palavrasDaLoja(loja.tenantId, lido.pedido, loja.veGasto, agora);
    return new Response(csvDasPalavras(linhasDoTipo(linhas, tipo), veGasto), {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="jornada-palavras-${periodo.de}-a-${periodo.ate}.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return erroDaJornada("palavras/planilha", loja.tenantId, e, "Não deu para gerar a planilha.");
  }
}
