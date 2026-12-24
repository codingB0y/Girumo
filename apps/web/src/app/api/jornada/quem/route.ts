import { z } from "zod";

import { lerCodigoDigitado } from "@/lib/jornada/codigo-digitado";
import { anuncioDaPrevia, buscasDemais, comJornada } from "@/lib/jornada/origem";
import { quemPeloCodigo, quemPeloTelefone } from "@/lib/jornada/quem-servidor";
import { veContato } from "@/lib/jornada/quem-ve-contato";
import { MESSAGES, getSalesCaller, handleSalesErrors } from "@/lib/vendas/request";
import { telefoneCanonico } from "@/lib/vendas/telefone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const corpo = z.strictObject({ q: z.string().max(40) });
const ENTRADA = "Digite o código ou o telefone com DDD.";
const SEM_NUMERO = "Não achei ninguém com esse número.";

const resposta = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

// POST /api/jornada/quem { q } — quem é, pelo código da conversa ou pelo telefone. No corpo: telefone não anda em URL,
// e o que se busca nunca vai para o log.
export async function POST(req: Request) {
  return handleSalesErrors(async () => {
    const caller = await getSalesCaller(req);
    if (!(await comJornada(caller.tenantId))) return resposta({ error: MESSAGES.journeyOff }, 404);
    if (await buscasDemais(caller.tenantId, caller.authUserId)) return resposta({ error: MESSAGES.tooManyCodes }, 429);
    const lido = corpo.safeParse(await req.json().catch(() => null));
    const q = lido.success ? lido.data.q : "";
    const codigo = lerCodigoDigitado(q);
    const telefone = codigo ? null : telefoneCanonico(q);
    if (!codigo && !telefone) return resposta({ error: ENTRADA }, 400);
    const ve = veContato({ role: caller.role, modules: [] });
    // Código de anúncio: a cliente ainda não abriu página nenhuma, não há cartão. Vem antes do navegador, como na venda.
    const anuncio = codigo ? await anuncioDaPrevia(caller.tenantId, codigo) : null;
    if (anuncio) return resposta({ anuncio });
    const cartao = codigo
      ? await quemPeloCodigo(caller.tenantId, codigo, ve)
      : await quemPeloTelefone(caller.tenantId, telefone!, ve);
    return cartao ? resposta(cartao) : resposta({ error: codigo ? MESSAGES.codeNotFound : SEM_NUMERO }, 404);
  });
}
