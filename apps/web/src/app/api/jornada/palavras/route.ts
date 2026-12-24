import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { lerPedidoDoRelatorio } from "@/lib/jornada/relatorio";
import { palavrasDaLoja } from "@/lib/stores/jornada-palavras-tela";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Abaixo do teto geral da Jornada: numa loja grande a soma leva segundos de um banco que é de todas as lojas. */
const POR_MINUTO = 30;

/** GET /api/jornada/palavras?de=&ate=&credito=&compras= — a tela Palavras da loja da sessão. O funil é sempre a loja toda. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  const agora = new Date();
  const lido = lerPedidoDoRelatorio(new URL(req.url).searchParams, agora);
  if (!lido.ok) return recusa(lido.erro);
  const limitado = await limiteDaLoja("jornada-palavras", loja.tenantId, POR_MINUTO);
  if (limitado) return limitado;
  try {
    return resposta(await palavrasDaLoja(loja.tenantId, lido.pedido, loja.veGasto, agora), 200);
  } catch (e) {
    return erroDaJornada("palavras", loja.tenantId, e, "Não deu para montar as palavras.");
  }
}
