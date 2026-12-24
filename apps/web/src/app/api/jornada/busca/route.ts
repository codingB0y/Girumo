import { buscaDaTela, testarBusca } from "@/lib/jornada/busca/testar";
import { erroDaJornada, limiteDaLoja, lojaDaJornada, resposta } from "@/lib/jornada/painel-api";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Cada teste faz várias chamadas ao Google, com a cota de todas as lojas. */
const TESTES_POR_MINUTO = 3;

/** GET /api/jornada/busca — a busca de graça da loja; o e-mail da Girumo só para quem pode ligar. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  try {
    const { role } = await getRouteTenantContext(req, { allowEngine: false });
    return resposta(await buscaDaTela(loja.tenantId, !!role && hasPermission(role, "settings:connection")), 200);
  } catch (e) {
    return erroDaJornada("busca", loja.tenantId, e, "Não deu para ler a busca do Google.");
  }
}

/** POST /api/jornada/busca — "Testar". O corpo não é lido: os endereços são os sites da loja. */
export async function POST(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const limitado = await limiteDaLoja("jornada-busca", loja.tenantId, TESTES_POR_MINUTO);
  if (limitado) return limitado;
  try {
    return resposta(await testarBusca(loja.tenantId), 200);
  } catch (e) {
    return erroDaJornada("busca", loja.tenantId, e, "Não deu para testar agora.");
  }
}
