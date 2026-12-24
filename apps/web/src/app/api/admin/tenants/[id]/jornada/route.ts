import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/admin-guard";
import { desligarWhatsapp } from "@/lib/jornada/conversa/desligar";
import { desligarMeta } from "@/lib/jornada/gasto/meta-desligar";
import { esquecerJornada } from "@/lib/stores/jornada-sites";
import { invalidarSiteDaLoja } from "@/lib/modelos/cache";
import { setJourneyEnabled } from "@/lib/stores/tenant-settings";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST { enabled } — liga ou desliga a Jornada da loja. Leva até 10 min para valer nos sites: 5 do cache da CDN em
// `/api/p/j/c/<chave>` e 5 do cache das outras instâncias (`lojaPelaChave`).
export async function POST(req: NextRequest, { params }: Params) {
  const admin = await getAdminContext();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Tenant não encontrado." }, { status: 404 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "Corpo inválido." }, { status: 400 });
  }
  const enabled = body.enabled;

  try {
    const supabase = getSupabaseAdmin();
    const { data: loja, error: lojaErro } = await supabase.from("organizations").select("id").eq("id", id).maybeSingle();
    if (lojaErro) throw new Error(lojaErro.message);
    if (!loja) return NextResponse.json({ error: "Tenant não encontrado." }, { status: 404 });

    await setJourneyEnabled(id, enabled);
    esquecerJornada(id);
    // Sem a Jornada nem o gasto da Meta nem o WhatsApp são lidos, e as conexões continuariam sendo cobradas.
    if (!enabled) await Promise.all([desligarMeta(id), desligarWhatsapp(id)]);
    // A linha do `t.js` entra e sai das páginas-modelo junto com o interruptor, sem esperar o cache.
    invalidarSiteDaLoja(id);

    const { error } = await supabase.from("logs").insert({
      tenant_id: id,
      actor_user_id: admin.authUserId,
      level: "warn",
      event: "admin.jornada.liberacao",
      message: enabled ? "Jornada ligada" : "Jornada desligada",
      // Sem o e-mail do admin: a dona da loja lê os logs dela (policy logs_select_admin).
      metadata: { enabled },
    });
    // A liberação já mudou: falhar a resposta faria o admin repetir. Fica no console.
    if (error) console.error("[admin/tenants/jornada] log de auditoria falhou:", error.message);

    return NextResponse.json({ enabled });
  } catch (error) {
    console.error("[admin/tenants/jornada] falhou:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Não deu para salvar. Tente de novo." }, { status: 500 });
  }
}
