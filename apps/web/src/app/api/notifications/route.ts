import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/permissions";
import { corpoAberto } from "@/lib/stores/jornada-prejuizo";
import { getTenantContext } from "@/lib/supabase/tenant-context";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Os avisos de gasto de anúncio são só de quem tem `ads:manage`. O filtro vai NA CONSULTA, para o limite e o contador
 * continuarem certos; e marcar como lido não toca no que a pessoa não vê.
 */
const SEM_GASTO = "href.is.null,href.not.like.*aviso=gasto_*";
const veGasto = (role: Awaited<ReturnType<typeof getTenantContext>>["role"]) => !!role && hasPermission(role, "ads:manage");

export async function GET(req: Request) {
  const ctx = await getTenantContext(req);
  const supabase = getSupabaseAdmin();

  const { searchParams } = new URL(req.url);
  const limit = Math.min(Number(searchParams.get("limit")) || 20, 50);
  const unreadOnly = searchParams.get("unread") === "true";

  let query = supabase
    .from("notifications")
    .select("id, type, title, body, href, read_at, created_at")
    .eq("tenant_id", ctx.tenantId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (unreadOnly) {
    query = query.is("read_at", null);
  }
  if (!veGasto(ctx.role)) query = query.or(SEM_GASTO);

  const { data, error } = await query;

  if (error) {
    console.error("[api/notifications] falha lendo notifications:", error.message);
    return NextResponse.json({ error: "Erro ao buscar notificações." }, { status: 500 });
  }

  const linhas = data ?? [];
  // Só quem vê gasto recebe o corpo aberto; o dos outros papéis sai como está no banco (a consulta já os excluiu).
  return NextResponse.json(
    veGasto(ctx.role) ? linhas.map((n) => ({ ...n, body: corpoAberto(ctx.tenantId, n.href, n.body) })) : linhas,
  );
}

export async function PATCH(req: Request) {
  const ctx = await getTenantContext(req);
  const supabase = getSupabaseAdmin();

  let body: { ids?: string[]; markAll?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const marcar = () => {
    const consulta = supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("tenant_id", ctx.tenantId);
    return veGasto(ctx.role) ? consulta : consulta.or(SEM_GASTO);
  };

  if (body.markAll) {
    const { error } = await marcar().is("read_at", null);

    if (error) {
      console.error("[api/notifications] falha marcando todas como lidas:", error.message);
      return NextResponse.json({ error: "Erro ao marcar." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (!Array.isArray(body.ids) || body.ids.length === 0) {
    return NextResponse.json({ error: "Informe ids ou markAll." }, { status: 400 });
  }

  const { error } = await marcar().in("id", body.ids);

  if (error) {
    console.error("[api/notifications] falha marcando ids como lidos:", error.message);
    return NextResponse.json({ error: "Erro ao marcar." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
