import { responderDocumento } from "@/lib/chat/rota-publica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /chat/:id — documento do chat do site, embutido por iframe no site do cliente (ver responderDocumento).
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return responderDocumento(req, id);
}

// Explícito (o Next já faria o mesmo): HEAD cai no GET.
export const HEAD = GET;
