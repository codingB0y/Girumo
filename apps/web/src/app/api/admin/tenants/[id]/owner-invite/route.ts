import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/admin-guard";
import { donoQueNuncaEntrou, lojasDaPessoa, mandarConvite } from "@/lib/auth/convite-da-loja";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const falhou = (error: string, status: number) => NextResponse.json({ error }, { status });

/** POST — manda o convite para quem é dono da loja e nunca entrou. O link vai só no e-mail: a resposta não o leva. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminContext();
  if (!admin) return falhou("Unauthorized", 401);
  const { id } = await params;
  if (!UUID.test(id)) return falhou("Loja não encontrada.", 404);

  const supabase = getSupabaseAdmin();
  try {
    const dono = await donoQueNuncaEntrou(id);
    if (!dono) return falhou("Quem é dono desta loja já entrou ou já criou a senha, ou a loja está sem dono.", 409);

    // O painel abre a loja mais antiga da pessoa: é dela que o e-mail fala.
    const [abre] = await lojasDaPessoa(dono.id);
    const { data: loja, error } = await supabase.from("organizations").select("name").eq("id", abre).single();
    if (error) throw new Error(`organizations: ${error.code}`);
    if (!(await mandarConvite(dono, { id: abre, nome: loja.name }))) return falhou("O convite não saiu. Espere um pouco e tente de novo.", 503);

    // Sem e-mail nenhum: quem é dono lê os logs da loja (policy logs_select_admin).
    const { error: semLog } = await supabase.from("logs").insert({
      tenant_id: id,
      actor_user_id: admin.authUserId,
      level: "warn",
      event: "admin.owner.invite",
      message: "Admin mandou o convite para quem é dono da loja criar a senha.",
      metadata: { owner_user_id: dono.id },
    });
    // O convite já saiu: falhar a resposta faria o admin mandar outro. Fica no console.
    if (semLog) console.error("[admin/tenants/owner-invite] log de auditoria falhou:", semLog.message);

    return NextResponse.json({
      message: abre === id ? "O convite foi para o e-mail da pessoa." : "O convite foi para o e-mail da pessoa. Ela tem outra loja, e o painel dela abre a mais antiga.",
    });
  } catch (erro) {
    console.error("[admin/tenants/owner-invite]", erro instanceof Error ? erro.message : "erro");
    return falhou("O convite não saiu. Espere um pouco e tente de novo.", 503);
  }
}
