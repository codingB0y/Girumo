import { requireInstagram } from "@/lib/ig/access";
import { isUuid } from "@/lib/ig/flow/body";
import { diasValidos, type Numeros } from "@/lib/ig/numeros";
import { getFlow } from "@/lib/stores/ig-flows";
import { flowNumbers } from "@/lib/stores/ig-runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/ig/flows/[id]/numeros?dias=7|30|90 — quantos passaram por cada bloco. Leitura: qualquer papel da loja.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireInstagram(req);
    const { id } = await params;
    if (!isUuid(id) || !(await getFlow(ctx.tenantId, id))) return Response.json({ error: "Fluxo não encontrado." }, { status: 404 });
    const dias = diasValidos(new URL(req.url).searchParams.get("dias"));
    const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
    const corpo: Numeros = { dias, ...(await flowNumbers(ctx.tenantId, id, desde)) };
    return Response.json(corpo);
  } catch (e) {
    if (e instanceof Response) return e;
    throw e;
  }
}
