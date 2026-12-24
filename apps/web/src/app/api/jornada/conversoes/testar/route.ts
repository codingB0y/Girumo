import { pedidoDeTeste } from "@/lib/jornada/conversoes/painel";
import { testarConversoes } from "@/lib/jornada/conversoes/testar";
import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TESTES_POR_MINUTO = 5;

/** POST /api/jornada/conversoes/testar { conversoes, codigoDeTeste? }: confere a escolha sem contar nada. Não grava. */
export async function POST(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const limitado = await limiteDaLoja("jornada-conversoes-testar", loja.tenantId, TESTES_POR_MINUTO);
  if (limitado) return limitado;
  const lido = pedidoDeTeste.safeParse(await req.json().catch(() => null));
  if (!lido.success) return recusa("Pedido inválido. O código de teste começa com TEST.");
  try {
    const r = await testarConversoes(loja.tenantId, lido.data);
    return "recusa" in r ? recusa(r.recusa) : resposta(r, 200);
  } catch (e) {
    return erroDaJornada("conversoes/testar", loja.tenantId, e, "Não deu para testar.");
  }
}
