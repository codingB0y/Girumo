// apps/web/src/app/api/jornada/pessoas/route.ts
import { erroDaJornada, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { lerBuscaDePessoas, lerPedidoDePessoas, type PedidoDePessoas, type RespostaDePessoas } from "@/lib/jornada/pessoas";
import { contatoPara } from "@/lib/jornada/quem-ve-contato";
import type { PedidoLido } from "@/lib/jornada/relatorio";
import { pessoasDaJornada } from "@/lib/stores/jornada-relatorio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Loja = { tenantId: string; veContato: boolean };

async function listar({ tenantId, veContato }: Loja, lido: PedidoLido<PedidoDePessoas>): Promise<Response> {
  if (!lido.ok) return recusa(lido.erro);
  try {
    const pagina = await pessoasDaJornada(tenantId, lido.pedido);
    const pessoas = pagina.pessoas.map((x) => contatoPara(x, veContato));
    return resposta({ periodo: lido.pedido.periodo, ...pagina, pessoas } satisfies RespostaDePessoas, 200);
  } catch (e) {
    return erroDaJornada("pessoas", tenantId, e, "Não deu para listar as pessoas.");
  }
}

/** GET /api/jornada/pessoas?de=&ate=&funil=&filtro=&depois=&limite= — quem está no cone, da mais recente para trás. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  return listar(loja, lerPedidoDePessoas(new URL(req.url).searchParams, new Date()));
}

/** POST — a mesma lista com busca. Nome e telefone vão no corpo: endereço fica em histórico e em log. */
export async function POST(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  const corpo: unknown = await req.json().catch(() => null);
  return listar(loja, lerBuscaDePessoas(corpo, new Date()));
}
