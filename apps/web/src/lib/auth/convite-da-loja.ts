import "server-only";
import type { User } from "@supabase/supabase-js";

import { emitirConvite, lerConvite } from "@/lib/auth/codigo-do-convite";
import { marcaDoEmail } from "@/lib/auth/email-provado";
import { MENSAGEM_DE_LIMITE, mensagemDaNovaSenha, tipoDaFalhaDeLogin } from "@/lib/auth/erros-do-auth";
import { sendEmail } from "@/lib/email/send";
import { conviteDaLojaEmail, lojaNaContaEmail } from "@/lib/email/templates";
import { getAppUrl } from "@/lib/environment";
import { recordLegalAcceptance } from "@/lib/legal-acceptance";
import { resolveSecret } from "@/lib/runtime-secrets";
import { createSupabaseAnonClient, getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * O convite de quem ganhou a loja pelo admin. O login já existe, porque é com ele que o admin monta a loja antes de a pessoa chegar;
 * o link do e-mail deixa ela criar a senha e aceitar os termos.
 *
 * O link vale 7 dias, e só para quem nunca entrou: a primeira entrada, por qualquer caminho, mata todos os convites. O admin no
 * lugar da loja não passa pelo Auth, e não conta como entrada.
 */

export type FalhaDoConvite = { error: string; status: number };
/** Uma resposta só, seja qual for o motivo. */
const NAO_VALE: FalhaDoConvite = { error: "Este convite não vale mais.", status: 401 };
const NAO_DEU: FalhaDoConvite = { error: "Não foi possível salvar a senha. Tente de novo.", status: 503 };

const segredo = () => resolveSecret("AUTH_SECRET", process.env.AUTH_SECRET, process.env.NODE_ENV, "dz-dev-secret-troque-em-producao");

/** As lojas da pessoa, da mais antiga para a mais nova: o login abre a primeira. Lança se o banco falhar. */
export async function lojasDaPessoa(authUserId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("memberships")
    .select("tenant_id")
    .eq("user_id", authUserId)
    .not("accepted_at", "is", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`memberships: ${error.code}`);
  return data.map((m) => String(m.tenant_id));
}

/**
 * A pessoa já entrou na Girumo? A hora da última entrada é do Auth. Quem chegou pelo convite de uma equipe entra sem passar por ele,
 * e só o aceite dos termos conta. `antesDe` (ms): um aceite de depois do convite é o do próprio convite, numa tentativa que parou
 * no meio. Lança se o banco falhar.
 */
export async function jaEntrou(pessoa: Pick<User, "id" | "last_sign_in_at">, antesDe = Date.now()): Promise<boolean> {
  if (pessoa.last_sign_in_at) return true;
  const { data, error } = await getSupabaseAdmin()
    .from("legal_acceptances")
    .select("accepted_at")
    .eq("auth_user_id", pessoa.id)
    .lte("accepted_at", new Date(antesDe).toISOString())
    .limit(1);
  if (error) throw new Error(`legal_acceptances: ${error.code}`);
  return data.length > 0;
}

/** Quem é dono desta loja e nunca entrou, ou `null`. Lança se o Auth ou o banco falhar. */
export async function donoQueNuncaEntrou(tenantId: string): Promise<User | null> {
  const supabase = getSupabaseAdmin();
  const { data: donos, error } = await supabase
    .from("memberships")
    .select("user_id")
    .eq("tenant_id", tenantId)
    .eq("role", "owner")
    .not("accepted_at", "is", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`memberships: ${error.code}`);
  for (const { user_id } of donos) {
    const lido = await supabase.auth.admin.getUserById(user_id);
    if (lido.error && lido.error.status !== 404) throw new Error(`auth: ${lido.error.status} ${lido.error.code}`);
    if (lido.data.user && !(await jaEntrou(lido.data.user))) return lido.data.user;
  }
  return null;
}

/** `loja` é a que o painel da pessoa abre. O código vai no fragmento, que o navegador não manda ao servidor. `false`: não saiu. */
export async function mandarConvite(pessoa: Pick<User, "id" | "email">, loja: { id: string; nome: string }): Promise<boolean> {
  if (!pessoa.email) return false;
  const codigo = emitirConvite({ authUserId: pessoa.id, email: pessoa.email }, segredo());
  const link = `${getAppUrl()}/accept-invite#codigo=${encodeURIComponent(codigo)}`;
  return sendEmail({ to: pessoa.email, ...conviteDaLojaEmail(loja.nome, link), tenantId: loja.id, kind: "convite_da_loja" });
}

/** Para quem já tem conta: sem código, só o caminho do login. `false`: não saiu. */
export async function avisarLojaNaConta(pessoa: Pick<User, "email">, loja: { id: string; nome: string }): Promise<boolean> {
  if (!pessoa.email) return false;
  return sendEmail({ to: pessoa.email, ...lojaNaContaEmail(loja.nome, getAppUrl()), tenantId: loja.id, kind: "loja_na_conta" });
}

/** O que a pessoa recebeu quando a loja nasceu. */
export type AvisoDaLojaNova = "convite" | "convite_falhou" | "convite_nao_pedido" | "tem_conta" | "tem_conta_falhou" | "tem_conta_nao_pedido" | "outra_loja";

/**
 * A loja acabou de nascer. Quem já tem outra não recebe nada, porque o painel abre a mais antiga: quem criou é que precisa saber.
 * Não lança: a loja já existe, e o que falhou vai na resposta.
 */
export async function avisarLojaNova(pessoa: User, loja: { id: string; nome: string }, mandar: boolean): Promise<AvisoDaLojaNova> {
  try {
    if ((await lojasDaPessoa(pessoa.id)).some((id) => id !== loja.id)) return "outra_loja";
    if (await jaEntrou(pessoa)) {
      if (!mandar) return "tem_conta_nao_pedido";
      return (await avisarLojaNaConta(pessoa, loja)) ? "tem_conta" : "tem_conta_falhou";
    }
    if (!mandar) return "convite_nao_pedido";
    return (await mandarConvite(pessoa, loja)) ? "convite" : "convite_falhou";
  } catch (erro) {
    console.error(`[auth] convite da loja ${loja.id} não saiu:`, erro instanceof Error ? erro.message : "erro");
    return "convite_falhou";
  }
}

export type ConviteAberto = { authUserId: string; email: string; lojas: string[] };

/** O convite ainda vale? Só lê. */
export async function abrirConvite(codigo: string | null): Promise<ConviteAberto | FalhaDoConvite> {
  const lido = lerConvite(codigo, segredo());
  if (!lido) return NAO_VALE;
  try {
    const { data, error } = await getSupabaseAdmin().auth.admin.getUserById(lido.authUserId);
    if (error && error.status !== 404) throw new Error(`auth: ${error.status} ${error.code}`);
    const email = data.user?.email;
    if (!data.user || !email || !lido.saiuPara(email) || (await jaEntrou(data.user, lido.emitidoEm))) return NAO_VALE;
    const lojas = await lojasDaPessoa(lido.authUserId);
    return lojas.length > 0 ? { authUserId: lido.authUserId, email, lojas } : NAO_VALE;
  } catch (erro) {
    console.error("[auth] convite da loja: não foi lido:", erro instanceof Error ? erro.message : "erro");
    return NAO_DEU;
  }
}

/**
 * Grava a senha, o nome e o aceite, e entra. A entrada vem por último porque é ela que mata o convite: se algo falhar antes, a
 * pessoa tenta de novo com o mesmo link.
 */
export async function aceitarConvite(
  { authUserId, email, lojas }: ConviteAberto,
  dados: { name: string; password: string; legalVersion: string; ip: string | null; userAgent: string | null },
): Promise<{ accessToken: string; refreshToken: string } | FalhaDoConvite> {
  const supabase = getSupabaseAdmin();
  const { name, password } = dados;
  const parou = (onde: string, motivo: unknown): FalhaDoConvite => {
    console.error(`[auth] convite da loja: ${onde} de ${authUserId}:`, motivo);
    return NAO_DEU;
  };

  // O código do convite só chega pela caixa de e-mail: a senha nasce com o e-mail provado.
  const troca = await supabase.auth.admin.updateUserById(authUserId, { password, email_confirm: true, user_metadata: { name }, app_metadata: marcaDoEmail(email) });
  if (troca.error) {
    const tipo = tipoDaFalhaDeLogin(troca.error);
    if (tipo === "indisponivel") return parou("a senha não gravou", troca.error.status);
    return { error: mensagemDaNovaSenha(troca.error), status: tipo === "limite" ? 429 : 400 };
  }

  const fichas = await supabase
    .from("users")
    .upsert(lojas.map((tenant_id) => ({ tenant_id, auth_user_id: authUserId, name, email })), { onConflict: "tenant_id,auth_user_id" });
  if (fichas.error) return parou("o nome não gravou", fichas.error.code);

  const semAceite = await recordLegalAcceptance(supabase, {
    authUserId,
    tenantId: lojas[0],
    version: dados.legalVersion,
    ip: dados.ip,
    userAgent: dados.userAgent,
    source: "signup",
  });
  if (semAceite !== null) return parou("o aceite não gravou", "legal_acceptances");

  // Cliente descartável, como no cadastro: o admin é compartilhado entre requisições.
  const { data, error } = await createSupabaseAnonClient().auth.signInWithPassword({ email, password });
  if (error && tipoDaFalhaDeLogin(error) === "limite") return { error: MENSAGEM_DE_LIMITE, status: 429 };
  if (error || !data.session) return parou("a entrada falhou", error?.code ?? error?.status);
  return { accessToken: data.session.access_token, refreshToken: data.session.refresh_token };
}
