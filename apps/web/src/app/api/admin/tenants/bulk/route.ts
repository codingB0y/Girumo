import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getAdminContext } from "@/lib/admin-guard";
import { encerrarLoja } from "@/lib/billing/encerrar-loja";
import { getStripe } from "@/lib/billing/stripe";
import { reativarLoja } from "@/lib/stores/encerramentos";
import { esquecerJornada } from "@/lib/stores/jornada-sites";

export const dynamic = "force-dynamic";

/**
 * POST — bulk actions on tenants
 * Body: { ids: string[], action: "suspend" | "activate" }
 *
 * Apagar não entra: não tem volta, e cada loja pede o nome dela (`[id]/actions`).
 */
export async function POST(req: NextRequest) {
  const admin = await getAdminContext();
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const { ids, action } = body as { ids: string[]; action: "suspend" | "activate" };

  if (!ids?.length || !action) {
    return NextResponse.json({ error: "ids and action required" }, { status: 400 });
  }

  if (!["suspend", "activate"].includes(action)) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  let affected = 0;

  // Suspender só no banco deixava o Stripe cobrando. Cada loja é
  // encerrada antes; a que falhar fica de fora da ação e volta no erro.
  const prontos: string[] = [];
  const falhas: string[] = [];
  let planosDados = 0;
  if (action !== "activate") {
    for (const id of ids) {
      const encerrada = await encerrarLoja({ supabase, stripe: getStripe, tenantId: id });
      if (encerrada.error !== null) {
        falhas.push(`${id}: ${encerrada.error}`);
        continue;
      }
      prontos.push(id);
      if (encerrada.planoDado) planosDados += 1;
    }
  }

  switch (action) {
    case "suspend": {
      if (prontos.length === 0) break;
      const { error } = await supabase
        .from("organizations")
        .update({ status: "suspended", suspended_at: new Date().toISOString() })
        .in("id", prontos);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      prontos.forEach(esquecerJornada);

      affected = prontos.length;
      break;
    }

    case "activate": {
      // Uma por vez: a que começou a ser apagada o banco recusa, e num comando só ela levaria as outras junto.
      for (const id of ids) {
        const recusa = await reativarLoja(id);
        if (recusa) falhas.push(`${id}: ${recusa.mensagem}`);
        else affected += 1;
      }
      break;
    }
  }

  const doPlano = planosDados ? ` ${planosDados} tinha(m) plano dado à mão, que também acabou: se reativar, dê de novo.` : "";
  if (falhas.length > 0) {
    return NextResponse.json(
      { error: `${affected} tenant(s) processado(s); ${falhas.length} não: ${falhas.join(" | ")}${doPlano}`, affected },
      { status: action === "suspend" ? 502 : 409 },
    );
  }

  return NextResponse.json({
    success: true,
    affected,
    message: `${affected} tenant(s) ${action === "suspend" ? "suspenso(s)" : "ativado(s)"}.${doPlano}`,
  });
}
