import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getAdminContext } from "@/lib/admin-guard";
import { encerrarLoja, resumoDoEncerramento } from "@/lib/billing/encerrar-loja";
import { getStripe } from "@/lib/billing/stripe";
import { apagarLoja, type MotivoDaRecusa } from "@/lib/encerramento/apagar-loja";
import { esquecerJornada } from "@/lib/stores/jornada-sites";

// Apagar uma loja grande são dezenas de comandos, mais os arquivos e os parceiros.
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS_DA_RECUSA: Record<MotivoDaRecusa, number> = { nao_existe: 404, nome_errado: 400, recusada: 409, falhou: 502 };

type Params = { params: Promise<{ id: string }> };

/** Exige o nome da loja digitado, conferido no servidor. É antes de ler a loja: a que parou no meio pode já ter saído. */
async function apagar(id: string, admin: string, nome: unknown): Promise<NextResponse> {
  if (!UUID.test(id)) return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
  const feito = await apagarLoja(id, { admin, nome: typeof nome === "string" ? nome : "" });
  if (!feito.ok) return NextResponse.json({ error: feito.mensagem }, { status: STATUS_DA_RECUSA[feito.motivo] });
  return NextResponse.json({
    success: true,
    message:
      `Loja apagada: ${feito.linhas} linha(s), ${feito.arquivos} arquivo(s) e ${feito.logins} login(s).` +
      (feito.faltaram.length ? ` Não consegui desligar ${feito.faltaram.join(" nem ")}: confira por lá.` : ""),
    faltou: feito.faltaram.length > 0,
  });
}

export async function POST(req: NextRequest, { params }: Params) {
  const admin = await getAdminContext();
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Como o banco devolve: o caminho dos arquivos e a cifra dos parceiros usam o id em texto.
  const id = (await params).id.toLowerCase();
  const body = await req.json();
  const { action, nome } = body as { action: "suspend" | "activate" | "delete"; nome?: unknown };

  if (!action || !["suspend", "activate", "delete"].includes(action)) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  if (action === "delete") return apagar(id, admin.authUserId, nome);

  const supabase = getSupabaseAdmin();

  // Verificar se tenant existe
  const { data: org, error: orgError } = await supabase
    .from("organizations")
    .select("id, name, status")
    .eq("id", id)
    .single();

  if (orgError || !org) {
    return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
  }

  switch (action) {
    case "suspend": {
      // Stripe primeiro: suspender só no banco deixava o cartão cobrado todo mês.
      const encerrada = await encerrarLoja({ supabase, stripe: getStripe, tenantId: id });
      if (encerrada.error !== null) {
        return NextResponse.json({ error: `Nada foi suspenso. ${encerrada.error}` }, { status: 502 });
      }

      const { error } = await supabase
        .from("organizations")
        .update({ status: "suspended", suspended_at: new Date().toISOString() })
        .eq("id", id);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      esquecerJornada(id);

      return NextResponse.json({
        success: true,
        message: `Tenant "${org.name}" suspenso. ${resumoDoEncerramento(encerrada)}`,
      });
    }

    case "activate": {
      const { error } = await supabase
        .from("organizations")
        .update({ status: "active", suspended_at: null })
        .eq("id", id);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      esquecerJornada(id);

      return NextResponse.json({ success: true, message: `Tenant "${org.name}" reativado.` });
    }
  }
}
