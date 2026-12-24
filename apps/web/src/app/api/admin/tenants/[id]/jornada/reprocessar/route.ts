import { getAdminContext } from "@/lib/admin-guard";
import { reprocessar } from "@/lib/jornada/vendas/reprocessar";
import { getJourneyEnabled } from "@/lib/stores/tenant-settings";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { responder } from "./executar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Nenhuma linha começa depois de 240 s (`executar.ts`). */
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

// POST { dias } — só o admin do Girumo. Refaz até 90 dias de cadastros, conversas e crédito da loja, com a Jornada ligada.
// `terminou: false` = acabou o tempo: chamar de novo com os mesmos dias continua de onde parou.
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const { id } = await params;
  return responder(req, id, {
    admin: getAdminContext,
    existe: async (tenantId) => {
      const { data, error } = await getSupabaseAdmin().from("organizations").select("id").eq("id", tenantId).maybeSingle();
      if (error) throw new Error(`organizations: ${error.code || "sem código"}`);
      return data !== null;
    },
    ligada: getJourneyEnabled,
    agora: () => Date.now(),
    reprocessar,
    registrar: async ({ tenantId, adminId, dias, terminou, visitas }) => {
      const { error } = await getSupabaseAdmin().from("logs").insert({
        tenant_id: tenantId,
        actor_user_id: adminId,
        level: "warn",
        event: "admin.jornada.reprocessar",
        message: `Jornada reprocessada (${dias} dias)`,
        metadata: { dias, terminou, visitas },
      });
      if (error) throw new Error(`logs: ${error.code || "sem código"}`);
    },
  });
}
