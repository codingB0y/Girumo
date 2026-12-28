import "server-only";
import { createHash } from "node:crypto";

import { sendEmail } from "@/lib/email/send";
import { senhaNovaEmail } from "@/lib/email/templates";
import { getAppUrl } from "@/lib/environment";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** Por e-mail, por hora: quem não recebeu pede de novo, e ninguém enche a caixa de outra pessoa. */
export const LINKS_POR_HORA = 3;
const UMA_HORA_MS = 60 * 60_000;

/**
 * Manda o link de "esqueci a senha", se o e-mail tem conta. Não devolve nada: quem pede nunca fica sabendo se havia uma.
 *
 * O link vai no fragmento (`#`), que o navegador não manda ao servidor: não aparece em log, e abrir o endereço sem a página não
 * gasta o link.
 */
export async function mandarLinkDeRecuperacao(email: string): Promise<void> {
  const balde = `esqueci-a-senha:${createHash("sha256").update(email).digest("hex")}`;
  // `maxSeFalhar`: com o Upstash lento, a biblioteca deixaria passar.
  if (await checkRateLimit(balde, LINKS_POR_HORA, UMA_HORA_MS, { maxSeFalhar: LINKS_POR_HORA })) return;

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.auth.admin.generateLink({ type: "recovery", email });
  if (error || !data.user) {
    if (error?.code !== "user_not_found") console.error("[auth] esqueci a senha: o link não saiu:", error?.status, error?.code);
    return;
  }

  const { data: adesao, error: erroDaAdesao } = await supabase
    .from("memberships")
    .select("tenant_id")
    .eq("user_id", data.user.id)
    .not("accepted_at", "is", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  // Só o registro do envio depende da loja: sem ela, o e-mail sai do mesmo jeito.
  if (erroDaAdesao) console.error("[auth] esqueci a senha: a loja não foi lida:", erroDaAdesao.code);

  const link = `${getAppUrl()}/reset-password#token_hash=${encodeURIComponent(data.properties.hashed_token)}`;
  await sendEmail({ to: email, ...senhaNovaEmail(link), tenantId: adesao?.tenant_id ?? null, kind: "senha_nova" });
}
