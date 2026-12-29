import "server-only";
import { randomBytes } from "node:crypto";
import type { User } from "@supabase/supabase-js";

import { metodosDoToken } from "@/lib/auth/erros-do-auth";
import { googleOwnershipProof, normalizeInviteEmail } from "@/lib/auth/pending-invite";
import { revokeSessions } from "@/lib/auth/session-revocation-store";
import { createSupabaseAnonClient, getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * De quem é o e-mail da conta. O cadastro por senha não confere, e a conta já nasce confirmada: a marca em `app_metadata`, que só a
 * chave de serviço grava, diz que a pessoa provou. Guarda o endereço, e só vale enquanto ele for o da conta.
 *
 * Gravam: o link de "esqueci a senha", o convite da loja, a troca de e-mail e a volta do Google. O cadastro não grava, nem com o
 * convite da equipe: quem convidou também vê o código dele.
 * Spec: docs/superpowers/specs/2026-12-29-senha-antiga-e-google-design.md.
 */
const MARCA = "email_provado";

/** Para o `app_metadata` de um `updateUserById`: o Auth soma às chaves que já estão lá. */
export const marcaDoEmail = (email: string) => ({ [MARCA]: normalizeInviteEmail(email) });

function emailProvado({ email, app_metadata }: Pick<User, "email" | "app_metadata">): boolean {
  const atual = normalizeInviteEmail(email);
  return atual !== "" && app_metadata?.[MARCA] === atual;
}

/** Não lança: sem a marca, o pior que acontece é a senha cair na próxima entrada com Google. */
export async function marcarEmailProvado(authUserId: string, email: string | undefined): Promise<void> {
  if (!email) return;
  const { error } = await getSupabaseAdmin().auth.admin.updateUserById(authUserId, { app_metadata: marcaDoEmail(email) });
  if (error) console.error(`[auth] o e-mail de ${authUserId} foi provado, mas a marca não gravou:`, error.status, error.code);
}

/** Ninguém vê esta senha. O fim garante os quatro tipos de caractere que a produção pede; são 36 bytes, e o bcrypt aceita 72. */
const senhaSorteada = () => `${randomBytes(24).toString("base64url")}aA1!`;

export type SenhaCancelada = { passwordCancelled: true; accessToken: string | null; refreshToken: string | null };

/**
 * A pessoa dona do e-mail entrou com Google numa conta aberta com senha, e ninguém tinha provado o e-mail: a senha de antes deixa
 * de valer, e todas as entradas caem. `null`: não é o caso, e nada mudou. `accessToken` já foi aceito pelo Supabase, e `pessoa` é o que ele
 * respondeu.
 *
 * A marca vem por último: se algo falhar antes, isto lança, e a próxima volta do Google refaz tudo. A troca da senha encerra também a
 * sessão do Google que acabou de abrir, e por isso o navegador ganha outra; sem ela (`null`), o cookie basta.
 */
export async function cancelarSenhaAntiga(accessToken: string, pessoa: User): Promise<SenhaCancelada | null> {
  const veioDoGoogle = metodosDoToken(accessToken).some((m) => (typeof m === "string" ? m : m.method) === "oauth");
  const { email } = pessoa;
  if (!email || !veioDoGoogle || !googleOwnershipProof(pessoa.identities, email)) return null;
  if (!pessoa.identities?.some((i) => i.provider === "email") || emailProvado(pessoa)) return null;

  const { admin } = getSupabaseAdmin().auth;
  const password = senhaSorteada();
  // Só o status e o código: a mensagem do Auth poderia repetir o que recebeu.
  const troca = await admin.updateUserById(pessoa.id, { password });
  if (troca.error) throw new Error(`a senha não trocou: ${troca.error.status} ${troca.error.code}`);
  await revokeSessions(pessoa.id).catch(() => {
    throw new Error("o corte das sessões não gravou");
  });
  const marca = await admin.updateUserById(pessoa.id, { app_metadata: marcaDoEmail(email) });
  if (marca.error) throw new Error(`a marca não gravou: ${marca.error.status} ${marca.error.code}`);

  // Cliente descartável, como no cadastro: o admin é compartilhado entre requisições.
  const { data, error } = await createSupabaseAnonClient().auth.signInWithPassword({ email, password });
  if (error) console.error(`[auth] senha antiga de ${pessoa.id} cancelada, mas a sessão nova não abriu:`, error.status, error.code);
  return { passwordCancelled: true, accessToken: data.session?.access_token ?? null, refreshToken: data.session?.refresh_token ?? null };
}

/** A linha em `logs`, sem o e-mail. Não lança. */
export async function registrarSenhaCancelada(authUserId: string, tenantId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from("logs").insert({
    tenant_id: tenantId,
    actor_user_id: authUserId,
    level: "info",
    event: "auth.password.cancelled",
    message: "Senha antiga cancelada na primeira entrada com Google.",
  });
  if (error) console.error(`[auth] senha antiga de ${authUserId} cancelada, mas sem linha em logs:`, error.code);
}
