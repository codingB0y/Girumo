import { NextRequest, NextResponse } from "next/server";

import { getAdminContext } from "@/lib/admin-guard";
import { tenantGrantsPlan } from "@/lib/billing/entitlements";
import { closeSetup, openSetup } from "@/lib/billing/setup-order";
import { setupDeadline } from "@/lib/billing/setup-order-rule";
import { getAppUrl } from "@/lib/environment";
import { mensagemDaMontagem } from "@/lib/montagem/itens";
import { listaDaMontagem } from "@/lib/montagem/lista";
import { lastSetupOrder } from "@/lib/stores/setup-orders";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Encerrar solta as conexões na Zernio, e isso pode terminar depois da resposta. */
export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `aberta`, o prazo, o que falta e a mensagem pronta. `porDesfazer`: fechou e parou no meio, e Encerrar termina. */
async function situacao(tenantId: string): Promise<Record<string, unknown>> {
  const ordem = await lastSetupOrder(tenantId);
  if (!ordem || (ordem.closed_at && ordem.settled_at)) {
    return { aberta: false, ultima: ordem && { motivo: ordem.closed_reason, em: ordem.closed_at } };
  }
  if (ordem.closed_at) return { aberta: false, porDesfazer: true };
  const link = `${getAppUrl()}/painel/montagem`;
  // A assinatura que ela pagava acabou no meio: abrir de novo dá o G à mão até o fim da montagem.
  const semPlano = !(await tenantGrantsPlan(tenantId));
  return { aberta: true, semPlano, venceEm: ordem.expires_at, itens: await listaDaMontagem(tenantId), link, mensagem: mensagemDaMontagem(link, setupDeadline(ordem.expires_at)) };
}

/** Sem o e-mail do admin: a dona da loja lê os logs dela (policy logs_select_admin). A montagem já mudou: falha aqui fica no console. */
async function auditar(tenantId: string, adminUserId: string, message: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from("logs").insert({ tenant_id: tenantId, actor_user_id: adminUserId, level: "warn", event: "admin.montagem", message, metadata: {} });
  if (error) console.error("[admin/tenants/montagem] log de auditoria falhou:", error.message);
}

async function comAdmin(params: Params["params"], fazer: (id: string, adminUserId: string) => Promise<NextResponse>): Promise<NextResponse> {
  const admin = await getAdminContext();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Loja não encontrada." }, { status: 404 });
  try {
    return await fazer(id, admin.authUserId);
  } catch (error) {
    console.error("[admin/tenants/montagem]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Não deu certo. Tente de novo: repetir completa o que ficou no meio." }, { status: 500 });
  }
}

export async function GET(_req: NextRequest, { params }: Params) {
  return comAdmin(params, async (id) => NextResponse.json(await situacao(id)));
}

// POST — abre a montagem do G. Já aberta: confere e completa, sem mudar o prazo.
export async function POST(_req: NextRequest, { params }: Params) {
  return comAdmin(params, async (id, adminUserId) => {
    const aberta = await openSetup(id, adminUserId);
    if (!aberta.ok) return NextResponse.json({ error: aberta.error }, { status: aberta.status });
    if (!aberta.already) await auditar(id, adminUserId, "Montagem do G aberta");
    return NextResponse.json(await situacao(id));
  });
}

// DELETE — encerra sem cobrança e devolve a loja ao que era.
export async function DELETE(_req: NextRequest, { params }: Params) {
  return comAdmin(params, async (id, adminUserId) => {
    const fechada = await closeSetup(id, "cancelada", { adminUserId });
    if (!fechada) return NextResponse.json({ error: "Não há montagem aberta nesta loja." }, { status: 404 });
    await auditar(id, adminUserId, "Montagem do G encerrada");
    return NextResponse.json(await situacao(id));
  });
}
