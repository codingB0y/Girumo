import { responderSite } from "@/lib/modelos/rota-publica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /s/<loja>/<caminho> — página-modelo da loja (ver responderSite).
export async function GET(req: Request, ctx: { params: Promise<{ caminho: string[] }> }) {
  const { caminho } = await ctx.params;
  return responderSite(req, caminho);
}

export const HEAD = GET;
