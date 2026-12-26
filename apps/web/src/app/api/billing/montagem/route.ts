import { listaDaMontagem } from "@/lib/montagem/lista";
import { assertPermission } from "@/lib/permissions";
import { openSetupOrder } from "@/lib/stores/setup-orders";
import { getTenantContext } from "@/lib/supabase/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/billing/montagem — a montagem do G aberta nesta loja, ou `null`. Com `?lista=1`, o que já está pronto, lido na hora.
 * Só o prazo sai daqui: quem abriu e como a loja estava antes ficam no servidor.
 */
export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = await getTenantContext(req);
    assertPermission(ctx.role, "billing:view");
    const ordem = await openSetupOrder(ctx.tenantId);
    if (!ordem) return Response.json({ montagem: null });
    const itens = new URL(req.url).searchParams.get("lista") === "1" ? await listaDaMontagem(ctx.tenantId) : undefined;
    return Response.json({ montagem: { venceEm: ordem.expires_at, itens } });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("[billing/montagem]", error instanceof Error ? error.message : error);
    return Response.json({ error: "Não deu para ler a montagem." }, { status: 500 });
  }
}
