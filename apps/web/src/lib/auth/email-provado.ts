import "server-only";
import { randomBytes } from "node:crypto";
import { setTimeout as esperar } from "node:timers/promises";
import type { User } from "@supabase/supabase-js";

import { metodosDoToken } from "@/lib/auth/erros-do-auth";
import { normalizeInviteEmail } from "@/lib/auth/pending-invite";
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

/** Os endereços das identidades `google` da conta. */
function emailsDoGoogle({ identities }: Pick<User, "identities">): string[] {
  const emails = (identities ?? []).filter((i) => i.provider === "google").map((i) => normalizeInviteEmail(String(i.identity_data?.email ?? "")));
  return [...new Set(emails)].filter(Boolean);
}

type Conta = Pick<User, "id" | "email" | "app_metadata" | "identities">;

/**
 * O link que chegou na caixa de e-mail pode virar marca? Não quando a conta tem o Google de outro endereço sem ninguém ter provado o
 * atual: aí o e-mail mudou por fora do app, e quem decide é a volta do Google.
 */
export function podeMarcar(conta: Conta): boolean {
  const google = emailsDoGoogle(conta);
  return google.length === 0 || google.includes(normalizeInviteEmail(conta.email)) || emailProvado(conta);
}

/** Não lança: sem a marca, o pior que acontece é a senha cair na próxima entrada com Google. */
export async function marcarEmailProvado(conta: Conta): Promise<void> {
  if (!conta.email || !podeMarcar(conta)) return;
  const { error } = await getSupabaseAdmin().auth.admin.updateUserById(conta.id, { app_metadata: marcaDoEmail(conta.email) });
  if (error) console.error(`[auth] o e-mail de ${conta.id} foi provado, mas a marca não gravou:`, error.status, error.code);
}

/** Ninguém vê esta senha. O fim garante os quatro tipos de caractere que a produção pede; são 36 bytes, e o bcrypt aceita 72. */
const senhaSorteada = () => `${randomBytes(24).toString("base64url")}aA1!`;

export type SenhaCancelada = { passwordCancelled: true; accessToken: string | null; refreshToken: string | null };
/** O cancelamento não chegou ao fim. A mensagem não leva o e-mail nem a senha. */
export class CancelamentoParou extends Error {}

/** `terminar` é o que falta quando a loja da pessoa já é conhecida: lança `CancelamentoParou` se a marca não gravar. */
export type Cancelamento = { email: string; terminar: (tenantId: string) => Promise<SenhaCancelada> };

/** Entre os dois cortes. O que já estava em andamento no primeiro (uma entrada, uma troca de senha) termina aqui, e cai no segundo. */
export const ESPERA_DO_CORTE_MS = 2_000;

/**
 * A pessoa dona do e-mail entrou com Google numa conta aberta com senha, e ninguém tinha provado o e-mail: a senha de antes deixa
 * de valer, todas as entradas caem, e o e-mail da conta é o do Google. `null`: não é o caso, e nada mudou. `accessToken` já foi aceito
 * pelo Supabase, e `pessoa` é o que ele respondeu.
 *
 * O Google só se junta a uma conta com o mesmo e-mail. Se o da conta agora é outro, sem marca, ele mudou por fora do app: volta.
 *
 * São duas partes. Esta vem antes de a pessoa ganhar uma loja; a marca só em `terminar`, na hora de entrar. Parou no meio, por
 * qualquer motivo: sem a marca, a próxima volta do Google refaz tudo, com o aviso e a linha em `logs`.
 */
export async function cancelarSenhaAntiga(accessToken: string, pessoa: User): Promise<Cancelamento | null> {
  const veioDoGoogle = metodosDoToken(accessToken).some((m) => (typeof m === "string" ? m : m.method) === "oauth");
  const google = emailsDoGoogle(pessoa);
  if (!veioDoGoogle || google.length === 0) return null;
  if (!pessoa.identities?.some((i) => i.provider === "email") || emailProvado(pessoa)) return null;

  const { id } = pessoa;
  const email = google.find((e) => e === normalizeInviteEmail(pessoa.email)) ?? google[0];
  // Dois Googles, e nenhum é o da conta: não dá para saber de quem ela é.
  if (google.length > 1 && email !== normalizeInviteEmail(pessoa.email)) throw new CancelamentoParou(`${id} tem dois Googles, e o e-mail é outro`);

  const supabase = getSupabaseAdmin();
  const cortar = async (): Promise<string> => {
    const password = senhaSorteada();
    // Só o status e o código: a mensagem do Auth poderia repetir o que recebeu.
    const { error } = await supabase.auth.admin.updateUserById(id, { password, email, email_confirm: true });
    if (error) throw new CancelamentoParou(`a senha de ${id} não trocou: ${error.status} ${error.code}`);
    await revokeSessions(id, { semFolga: true }).catch(() => {
      throw new CancelamentoParou(`o corte das sessões de ${id} não gravou`);
    });
    return password;
  };
  await cortar();
  await esperar(ESPERA_DO_CORTE_MS);
  const password = await cortar();

  const terminar = async (tenantId: string): Promise<SenhaCancelada> => {
    const marca = await supabase.auth.admin.updateUserById(id, { app_metadata: marcaDoEmail(email) });
    if (marca.error) throw new CancelamentoParou(`a marca de ${id} não gravou: ${marca.error.status} ${marca.error.code}`);

    const registro = await supabase.from("logs").insert({
      tenant_id: tenantId,
      actor_user_id: id,
      level: "info",
      event: "auth.password.cancelled",
      message: "Senha antiga cancelada na primeira entrada com Google.",
    });
    if (registro.error) console.error(`[auth] senha antiga de ${id} cancelada, mas sem linha em logs:`, registro.error.code);

    // A troca encerrou também a sessão do Google que acabou de abrir: o navegador ganha outra. Sem ela (`null`), o cookie basta.
    // Cliente descartável, como no cadastro: o admin é compartilhado entre requisições.
    const { data, error } = await createSupabaseAnonClient().auth.signInWithPassword({ email, password });
    if (error) console.error(`[auth] senha antiga de ${id} cancelada, mas a sessão nova não abriu:`, error.status, error.code);
    return { passwordCancelled: true, accessToken: data.session?.access_token ?? null, refreshToken: data.session?.refresh_token ?? null };
  };
  return { email, terminar };
}
