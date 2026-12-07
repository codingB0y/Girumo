import { requireInstagram } from "@/lib/ig/access";
import { midiaDoFluxo } from "@/lib/ig/midia-do-fluxo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/ig/flow-media/:id — a prévia do bloco Foto ou vídeo: 302 para o link assinado do arquivo da loja.
// Nunca passa os bytes pela função (limite de 4,5 MB da Vercel).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireInstagram(req);
    const { id } = await params;
    const midia = await midiaDoFluxo(ctx.tenantId, id);
    if (!midia) return Response.json({ error: "Arquivo não encontrado." }, { status: 404 });
    return new Response(null, { status: 302, headers: { Location: midia.url, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  } catch (e) {
    if (e instanceof Response) return e;
    throw e;
  }
}
