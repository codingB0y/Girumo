import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getAdminContext } from "@/lib/admin-guard";
import { currentImpersonation } from "@/lib/admin/current-impersonation";
import { isPlatformAdmin } from "@/lib/admin/is-platform-admin";
import {
  IMPERSONATE_COOKIE,
  SESSION_COOKIE,
  impersonationCookieOptions,
  sessionCookieOptions,
  signImpersonate,
  signSession,
} from "@/lib/auth";
import { isRevoked } from "@/lib/auth/session-revocation-store";

export const dynamic = "force-dynamic";

const LOJA_DA_PLATAFORMA = "00000000-0000-0000-0000-000000000001";

type LinhaDoFim = {
  tenant_id: string;
  actor_user_id: string | null;
  level: "info" | "warn";
  event: string;
  message: string;
  metadata: Record<string, string>;
};

/**
 * O fim e a recusa, na loja da troca, como o começo. Falhar aqui não prende o admin: só vai para o log do servidor.
 * 23503 = a conta ou a loja foi apagada no meio, e a chave estrangeira recusa a linha inteira. Grava sem o que sumiu, que
 * continua no metadata.
 */
async function registrarFim(linha: LinhaDoFim): Promise<void> {
  const gravar = async (l: LinhaDoFim) => (await getSupabaseAdmin().from("logs").insert(l)).error;
  let atual = linha;
  let error = await gravar(atual);
  for (let i = 0; i < 2 && error?.code === "23503"; i++) {
    atual = error.message.includes("actor_user_id")
      ? { ...atual, actor_user_id: null }
      : { ...atual, tenant_id: LOJA_DA_PLATAFORMA, metadata: { ...atual.metadata, tenant_id: linha.tenant_id } };
    error = await gravar(atual);
  }
  if (error) console.error(`[admin/impersonate] ${linha.event} sem registro:`, error.message);
}

/**
 * POST — iniciar impersonation
 * Body: { tenantId: string, userId?: string }
 * Gera sessão como o owner do tenant (ou userId específico)
 * Salva cookie de impersonation com dados do admin original
 */
export async function POST(req: NextRequest) {
  const admin = await getAdminContext();
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const { tenantId, userId } = body as { tenantId: string; userId?: string };

  if (!tenantId) {
    return NextResponse.json({ error: "tenantId is required" }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();

  // Verificar tenant existe
  const { data: org } = await supabase
    .from("organizations")
    .select("id, name")
    .eq("id", tenantId)
    .single();

  if (!org) {
    return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
  }

  // Encontrar user alvo (owner do tenant ou userId específico)
  let targetAuthUserId: string;

  if (userId) {
    // Usar user específico
    const { data: user } = await supabase
      .from("users")
      .select("auth_user_id")
      .eq("id", userId)
      .single();

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // A troca é na loja pedida: sem adesão aceita nela, a pessoa não abre nada lá.
    const { data: member } = await supabase
      .from("memberships")
      .select("user_id")
      .eq("tenant_id", tenantId)
      .eq("user_id", user.auth_user_id)
      .not("accepted_at", "is", null)
      .maybeSingle();

    if (!member) {
      return NextResponse.json({ error: "User is not a member of this tenant" }, { status: 404 });
    }
    targetAuthUserId = user.auth_user_id;
  } else {
    // Encontrar owner do tenant
    const { data: membership } = await supabase
      .from("memberships")
      .select("user_id")
      .eq("tenant_id", tenantId)
      .eq("role", "owner")
      .not("accepted_at", "is", null)
      .limit(1)
      .single();

    if (!membership) {
      // Fallback: qualquer membro
      const { data: anyMember } = await supabase
        .from("memberships")
        .select("user_id")
        .eq("tenant_id", tenantId)
        .not("accepted_at", "is", null)
        .limit(1)
        .single();

      if (!anyMember) {
        return NextResponse.json({ error: "Tenant has no members" }, { status: 400 });
      }
      targetAuthUserId = anyMember.user_id;
    } else {
      targetAuthUserId = membership.user_id;
    }
  }

  // Gerar sessão como o user alvo, com a marca de quem é o admin (o registro de acesso é dele, e não dessa pessoa) e a loja
  // escolhida: a pessoa pode ter mais de uma.
  const sessionToken = await signSession(targetAuthUserId, { impersonatedBy: admin.authUserId, tenantId: org.id });

  // Audit log, antes de qualquer cookie: sem registro, a troca não abre. Sem o e-mail do admin: a dona da loja lê os logs dela
  // (policy logs_select_admin). Sem o nome da loja: é texto livre do cadastro e pode ser um e-mail.
  const { error: semRegistro } = await supabase.from("logs").insert({
    tenant_id: org.id,
    actor_user_id: admin.authUserId,
    level: "warn",
    event: "admin.impersonate.start",
    message: "Admin iniciou impersonation",
    metadata: {
      admin_user_id: admin.authUserId,
      target_user_id: targetAuthUserId,
      tenant_id: org.id,
    },
  });
  if (semRegistro) {
    console.error("[admin/impersonate] entrada sem registro:", semRegistro.message);
    return NextResponse.json({ error: "Não deu para registrar a entrada, então ela não aconteceu. Tente de novo." }, { status: 503 });
  }

  // Cookie de impersonation ASSINADO (HMAC) — impede forjar o adminAuthUserId.
  const impersonateData = await signImpersonate({
    adminAuthUserId: admin.authUserId,
    adminEmail: admin.email,
    tenantId: org.id,
    tenantName: org.name,
    startedAt: new Date().toISOString(),
  });

  const res = NextResponse.json({
    success: true,
    message: `Impersonando tenant "${org.name}"`,
    redirectTo: "/painel",
  });

  // Set session cookie (como o user do tenant)
  res.cookies.set(SESSION_COOKIE, sessionToken, impersonationCookieOptions);

  // Set impersonate cookie (pra saber que é admin impersonando)
  res.cookies.set(IMPERSONATE_COOKIE, impersonateData, impersonationCookieOptions);

  return res;
}

/**
 * DELETE — encerrar impersonation, voltar ao admin
 */
export async function DELETE(req: NextRequest) {
  const impersonateCookie = req.cookies.get(IMPERSONATE_COOKIE)?.value;

  if (!impersonateCookie) {
    return NextResponse.json({ error: "Not impersonating" }, { status: 400 });
  }

  // Só volta quem começou a troca que está NESTE navegador (`currentImpersonation` confere assinatura, prazo e dono): este cookie
  // devolve a sessão de um super-admin.
  const troca = await currentImpersonation(req.cookies);
  if (troca === "invalid") {
    return NextResponse.json({ error: "Invalid impersonate cookie" }, { status: 400 });
  }
  if (troca === "other-session") {
    // Outra pessoa entrou aqui depois: a sessão é dela e continua. Só o aviso da troca antiga sai.
    const denied = NextResponse.json({ error: "Session belongs to someone else", redirectTo: "/painel" }, { status: 403 });
    denied.cookies.delete(IMPERSONATE_COOKIE);
    return denied;
  }
  const adminData = troca;

  // O cookie prova QUEM iniciou a impersonation, não que essa pessoa AINDA é
  // admin. Se a linha saiu de `platform_admins` no meio da sessão, emitir
  // signSession aqui devolveria o super-admin já revogado. O mesmo vale para quem
  // encerrou as próprias sessões depois do início da troca. `isRevoked` deixa passar
  // se o banco falhar, e aqui pode: `isPlatformAdmin` lê o mesmo banco antes, e recusa.
  const recusa = !(await isPlatformAdmin(adminData.adminAuthUserId))
    ? { error: "Admin access revoked", motivo: `${adminData.adminAuthUserId} não é mais admin` }
    : (await isRevoked(adminData.adminAuthUserId, Date.parse(adminData.startedAt)))
      ? { error: "Admin sessions ended", motivo: `as sessões de ${adminData.adminAuthUserId} foram encerradas depois do início` }
      : null;
  if (recusa) {
    // Derruba as duas pontas: sem isto o acesso revogado seguiria como o lojista.
    // `isPlatformAdmin` também falha fechada em erro do Supabase, então um blip de
    // rede custa um novo login — barato num caminho raro como este.
    // A dona da loja lê esta linha: o motivo é assunto da Girumo e fica no log do servidor.
    console.warn(`[admin/impersonate] volta recusada: ${recusa.motivo}`);
    await registrarFim({
      tenant_id: adminData.tenantId ?? LOJA_DA_PLATAFORMA,
      actor_user_id: adminData.adminAuthUserId,
      level: "warn",
      event: "admin.impersonate.revoked",
      message: "Encerramento de impersonation recusado",
      metadata: { admin_user_id: adminData.adminAuthUserId },
    });

    const denied = NextResponse.json({ error: recusa.error, redirectTo: "/login" }, { status: 403 });
    denied.cookies.delete(IMPERSONATE_COOKIE);
    denied.cookies.delete(SESSION_COOKIE);
    return denied;
  }

  // Audit log: registrar fim de impersonation
  await registrarFim({
    tenant_id: adminData.tenantId ?? LOJA_DA_PLATAFORMA,
    actor_user_id: adminData.adminAuthUserId,
    level: "info",
    event: "admin.impersonate.end",
    message: `Admin ${adminData.adminAuthUserId} encerrou impersonation`,
    metadata: { admin_user_id: adminData.adminAuthUserId },
  });

  // Restaurar sessão do admin
  const adminSession = await signSession(adminData.adminAuthUserId);

  const res = NextResponse.json({
    success: true,
    message: "Impersonation encerrada. Voltando ao admin.",
    redirectTo: "/admin",
  });

  // Restaurar cookie de sessão do admin
  res.cookies.set(SESSION_COOKIE, adminSession, sessionCookieOptions);

  // Remover cookie de impersonation
  res.cookies.delete(IMPERSONATE_COOKIE);

  return res;
}
