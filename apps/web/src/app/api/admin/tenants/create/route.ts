import { NextRequest, NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";

import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getAdminContext } from "@/lib/admin-guard";
import { acharLogin, criarLogin, resumoDaConta } from "@/lib/auth/conta-do-email";
import { avisarLojaNova, type AvisoDaLojaNova } from "@/lib/auth/convite-da-loja";
import { applyPlanById } from "@/lib/billing/apply-plan";
import { provisionEntrySubscription } from "@/lib/billing/entry-subscription";
import { liberarPaginasDaLojaNova } from "@/lib/stores/tenant-settings";

export const dynamic = "force-dynamic";

const FRASE_DO_AVISO: Record<AvisoDaLojaNova, string> = {
  convite: "Loja criada. O convite foi para o e-mail da pessoa.",
  convite_falhou: "Loja criada, mas o convite não saiu. Mande de novo na página da loja.",
  convite_nao_pedido: "Loja criada, sem convite. Quando quiser, mande na página da loja.",
  tem_conta: "Loja criada. A pessoa já tem conta: mandamos um e-mail para ela entrar.",
  tem_conta_falhou: "Loja criada, mas o e-mail não saiu. A pessoa já tem conta: avise que é só entrar.",
  tem_conta_nao_pedido: "Loja criada, sem e-mail. A pessoa já tem conta: é só entrar.",
  outra_loja: "Loja criada. Esta pessoa já tem outra loja, e o painel dela abre a mais antiga.",
};

/** A pergunta vai em `account`. A frase é para a tela aberta antes de a pergunta existir: ela só mostra o `error`. */
async function perguntarDaConta(pessoa: User) {
  return NextResponse.json(
    {
      error: "Este e-mail já tem conta na Girumo. Atualize a página e tente de novo para conferir a conta antes de criar a loja.",
      code: "conta_existente",
      account: await resumoDaConta(pessoa),
    },
    { status: 409 },
  );
}

/**
 * De quem vai ser a loja, ou a resposta que para tudo antes de ela nascer. O cadastro não confere de quem é o e-mail, então conta que
 * já existe só vale com o id dela em `confirmado`: o admin viu aquela conta e conferiu com a pessoa.
 */
async function quemVaiSerDono(email: string, confirmado: unknown): Promise<{ pessoa: User; nova: boolean } | NextResponse> {
  try {
    const existente = await acharLogin(email);
    if (existente) return existente.id === confirmado ? { pessoa: existente, nova: false } : await perguntarDaConta(existente);

    // O login nasce agora, e não quando a pessoa chegar: é com ele que o admin entra no lugar da loja e monta tudo antes.
    const novo = await criarLogin(email);
    if (novo === "ja_existe") {
      const doMeio = await acharLogin(email);
      if (!doMeio) throw new Error("o Auth diz que o e-mail já existe, mas ele não está na lista");
      return await perguntarDaConta(doMeio);
    }
    return "error" in novo ? NextResponse.json({ error: `Failed to create user: ${novo.error}` }, { status: 500 }) : { pessoa: novo, nova: true };
  } catch (erro) {
    console.error("[admin/tenants/create] a conta do e-mail não foi lida:", erro instanceof Error ? erro.message : "erro");
    return NextResponse.json({ error: "Não deu para conferir a conta deste e-mail. Tente de novo." }, { status: 503 });
  }
}

/**
 * POST — criar novo tenant manualmente pelo admin
 * Body: { name, slug, ownerEmail, planId?, sendInvite?, confirmedAccountId? }. O convite só sai com `sendInvite: true`.
 */
export async function POST(req: NextRequest) {
  const admin = await getAdminContext();
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const { name, slug, planId, sendInvite } = body as {
    name: string;
    slug: string;
    ownerEmail: string;
    planId?: string;
    sendInvite?: boolean;
  };
  const ownerEmail = String(body.ownerEmail ?? "").trim().toLowerCase();

  if (!name?.trim() || !slug || !ownerEmail) {
    return NextResponse.json(
      { error: "name, slug, and ownerEmail are required" },
      { status: 400 },
    );
  }

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail)) {
    return NextResponse.json({ error: "E-mail inválido." }, { status: 400 });
  }

  // Validar slug (kebab-case)
  if (!/^[a-z0-9-]+$/.test(slug)) {
    return NextResponse.json(
      { error: "slug must be lowercase alphanumeric with dashes" },
      { status: 400 },
    );
  }

  const supabase = getSupabaseAdmin();

  // Verificar slug único
  const { data: existing } = await supabase
    .from("organizations")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ error: "Slug already exists" }, { status: 409 });
  }

  const quem = await quemVaiSerDono(ownerEmail, body.confirmedAccountId);
  if (quem instanceof NextResponse) return quem;
  const { pessoa: dono, nova: contaNova } = quem;
  const ownerAuthId = dono.id;

  // Criar organização
  const { data: org, error: orgErr } = await supabase
    .from("organizations")
    .insert({
      name,
      slug,
      status: "active",
      created_by: ownerAuthId,
    })
    .select("id")
    .single();

  if (orgErr || !org) {
    // O login nasceu só para esta loja: se ficasse, a próxima tentativa perguntaria de uma conta que ninguém abriu.
    if (contaNova) {
      const { error } = await supabase.auth.admin.deleteUser(ownerAuthId);
      if (error) console.error(`[admin/tenants/create] o login ${ownerAuthId} ficou sem loja:`, error.code ?? error.status);
    }
    return NextResponse.json(
      { error: `Failed to create org: ${orgErr?.message ?? "unknown"}` },
      { status: 500 },
    );
  }

  // A chave única é por loja: a mesma pessoa tem uma ficha em cada uma.
  const nome = dono.user_metadata?.name;
  const { error: fichaErr } = await supabase.from("users").upsert(
    {
      auth_user_id: ownerAuthId,
      email: ownerEmail,
      name: typeof nome === "string" && nome.trim() ? nome.trim() : ownerEmail.split("@")[0],
      tenant_id: org.id,
    },
    { onConflict: "tenant_id,auth_user_id" },
  );
  if (fichaErr) console.error(`[admin/tenants/create] a ficha do dono da loja ${org.id} não gravou:`, fichaErr.code);

  // Criar membership (owner)
  const { error: adesaoErr } = await supabase.from("memberships").insert({
    tenant_id: org.id,
    user_id: ownerAuthId,
    role: "owner",
    accepted_at: new Date().toISOString(),
  });
  if (adesaoErr) console.error(`[admin/tenants/create] a adesão do dono da loja ${org.id} não gravou:`, adesaoErr.code);

  // Estado de cobranca da conta nova. A busca do plano, a divergencia de caixa
  // (`free` x `FREE`) e o desfecho de "nao achei" vivem em
  // `provisionEntrySubscription` — antes cada porta resolvia isso do seu jeito,
  // e o "nao achei" era um `if` que simplesmente nao acontecia.
  const billing = await provisionEntrySubscription(supabase, String(org.id), "admin", {
    chosenPlanId: planId ?? null,
  });
  await liberarPaginasDaLojaNova(String(org.id));
  // A loja já existe: falhar aqui não a desfaz, mas o admin precisa saber.
  let planApplied = true;
  if (planId && billing.kind === "subscribed") {
    try {
      await applyPlanById(String(org.id), billing.planId);
    } catch (error) {
      planApplied = false;
      console.error("[admin/tenants/create] as funções do plano não ligaram:", error instanceof Error ? error.message : error);
    }
  }

  // Criar alerta de novo signup
  await supabase.from("admin_alerts").insert({
    type: "signup",
    severity: "info",
    title: `Novo tenant criado: ${name}`,
    message: `Owner: ${ownerEmail}. Criado manualmente pelo admin.`,
    tenant_id: org.id,
  });

  // Sem a adesão, o convite levaria a pessoa a um painel sem loja.
  const aviso = adesaoErr ? null : await avisarLojaNova(dono, { id: String(org.id), nome: name.trim() }, sendInvite === true);

  // O desfecho da cobranca vai na resposta, e nao so no log. O admin acabou de
  // escolher um plano na tela; descobrir semanas depois que o tenant nasceu sem
  // assinatura — porque um insert falhou em silencio — e a forma exata do bug
  // que este PR fecha.
  const problemas = [
    fichaErr && aviso ? "O nome e o e-mail da pessoa não foram gravados na loja." : null,
    billing.kind === "subscribed" ? null : `A loja está SEM assinatura (${billing.reason}): nasce bloqueada na tela de planos.`,
    planApplied ? null : "As funções do plano não ligaram: conceda o plano de novo na página da loja.",
  ].filter((p): p is string => p !== null);

  return NextResponse.json({
    success: true,
    tenantId: org.id,
    billing,
    aviso,
    // A tela só fecha sozinha quando não há nada para ler com calma.
    attention: problemas.length > 0 || (aviso !== "convite" && aviso !== "tem_conta"),
    message: [
      aviso ? FRASE_DO_AVISO[aviso] : "Loja criada, mas a pessoa ficou sem acesso a ela, e o convite não saiu. Apague esta loja e crie de novo.",
      ...problemas,
    ].join(" "),
  });
}
