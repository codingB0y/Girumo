import { getTenantContext } from "@/lib/supabase/tenant-context";
import { listLpTemplates } from "@/lib/pages/store";
import { isRetiredTemplate } from "@/lib/pages/templates-v3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await getTenantContext(req);
    // Modelo aposentado não aparece em nenhuma galeria (v1, v2 nem v3).
    return Response.json((await listLpTemplates()).filter((t) => !isRetiredTemplate(t.slug)));
  } catch (e) {
    if (e instanceof Response) return e;
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
