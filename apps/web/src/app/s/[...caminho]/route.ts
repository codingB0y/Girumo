import { RAIZ_DOMINIO } from "@/lib/custom-domains/host";
import { pelaFrente } from "@/lib/modelos/frente";
import { responderNoDominio } from "@/lib/modelos/rota-do-dominio";
import { responderSite } from "@/lib/modelos/rota-publica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /s/<loja>/<caminho> — página-modelo da loja (ver responderSite); /s/_raiz/<caminho> — o domínio do site da loja, que o
// middleware e o next.config reescrevem para cá (ver responderNoDominio), ou que o site dela busca aqui (ver pelaFrente).
export async function GET(req: Request, ctx: { params: Promise<{ caminho: string[] }> }) {
  const { caminho } = await ctx.params;
  if (caminho[0] !== RAIZ_DOMINIO) return responderSite(req, caminho);
  return pelaFrente(req, (r) => responderNoDominio(r, caminho.slice(1)));
}

export const HEAD = GET;
