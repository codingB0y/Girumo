import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { pedidoDeContagem, type Contagem } from "@/lib/jornada/publicos/montar";
import { contarPessoas } from "@/lib/stores/jornada-publicos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CONTAGENS_POR_MINUTO = 20;

/** POST /api/jornada/publicos/contar { regra } → { achadas }. Só o número: nenhuma linha sai daqui. */
export async function POST(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const limitado = await limiteDaLoja("jornada-publicos-contar", loja.tenantId, CONTAGENS_POR_MINUTO);
  if (limitado) return limitado;
  const lido = pedidoDeContagem.safeParse(await req.json().catch(() => null));
  if (!lido.success) return recusa("Regra inválida.");
  try {
    return resposta({ achadas: await contarPessoas(loja.tenantId, lido.data.regra) } satisfies Contagem, 200);
  } catch (e) {
    return erroDaJornada("publicos/contar", loja.tenantId, e, "Não deu para contar o público.");
  }
}
