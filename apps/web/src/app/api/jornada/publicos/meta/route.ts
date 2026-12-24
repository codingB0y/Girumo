import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { metaNosPublicos, publicosDaLoja } from "@/lib/jornada/publicos/ler";
import { pedidoDeContaDaMeta } from "@/lib/jornada/publicos/painel";
import { escolherContaDosPublicos } from "@/lib/stores/jornada-gasto-meta";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MUDANCAS_POR_MINUTO = 10;

/**
 * PATCH /api/jornada/publicos/meta { contaId }: a conta de anúncios da Meta que recebe os públicos. Trocar faz as listas
 * nascerem de novo na conta nova; as da antiga não recebem mais nada.
 */
export async function PATCH(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const limitado = await limiteDaLoja("jornada-publicos", loja.tenantId, MUDANCAS_POR_MINUTO);
  if (limitado) return limitado;
  const lido = pedidoDeContaDaMeta.safeParse(await req.json().catch(() => null));
  if (!lido.success) return recusa("Pedido inválido.");
  try {
    const { contas } = await metaNosPublicos(loja.tenantId);
    if (!contas.some((c) => c.id === lido.data.contaId)) return recusa("Conta não encontrada.", 404);
    if (!(await escolherContaDosPublicos(loja.tenantId, lido.data.contaId))) return recusa("A Meta não está conectada. Conecte e tente de novo.");
    return resposta(await publicosDaLoja(loja.tenantId, true), 200);
  } catch (e) {
    return erroDaJornada("publicos/meta", loja.tenantId, e, "Não deu para escolher a conta.");
  }
}
