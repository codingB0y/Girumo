import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getSessionAccountId } from "@/lib/session";
import { getTenantContext } from "@/lib/supabase/tenant-context";
import { findMembershipTenantId } from "@/lib/session-tenant";
import { metadataBase } from "@/lib/billing/manual-grant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  let tenantId: string | null = null;

  if (req.headers.get("authorization")) {
    try {
      tenantId = (await getTenantContext(req)).tenantId;
    } catch (error) {
      if (error instanceof Response) return error;
      throw error;
    }
  } else {
    const authUserId = await getSessionAccountId();
    if (!authUserId) return Response.json({ error: "Nao autenticado." }, { status: 401 });
    tenantId = await findMembershipTenantId(authUserId, req);
  }

  if (!tenantId) return Response.json({ error: "Tenant nao encontrado." }, { status: 403 });

  const { data, error } = await getSupabaseAdmin()
    .from("subscriptions")
    .select("status, current_period_end, cancel_at_period_end, metadata, plans(code, name, price_cents)")
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!data) return Response.json(null);

  // Só o que as telas usam: `metadata` guarda também a concessão manual, com o motivo que a Girumo escreve para si.
  const { stripe_status, cancel_reason } = metadataBase(data.metadata);
  return Response.json({ ...data, metadata: { stripe_status, cancel_reason } });
}

export async function POST() {
  return Response.json(
    { error: "Fluxo manual legado desativado. Use /api/billing/checkout para alterar assinatura." },
    { status: 410 },
  );
}
