import { RAIZ_DOMINIO } from "@/lib/custom-domains/host";
import { responderNoDominio } from "@/lib/modelos/rota-do-dominio";
import { responderSite } from "@/lib/modelos/rota-publica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /s/<loja>/<caminho> — página-modelo da loja (ver responderSite); /s/_raiz/<caminho> — o domínio do site da loja, que o
// middleware e o next.config reescrevem para cá (ver responderNoDominio).
export async function GET(req: Request, ctx: { params: Promise<{ caminho: string[] }> }) {
  const { caminho } = await ctx.params;
  return caminho[0] === RAIZ_DOMINIO ? responderNoDominio(req, caminho.slice(1)) : responderSite(req, caminho);
}

export const HEAD = GET;
