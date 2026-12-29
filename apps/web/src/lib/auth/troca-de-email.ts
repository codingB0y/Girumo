import "server-only";
import { createHash } from "node:crypto";

import { emitirCodigo, lerCodigo, type CodigoLido, type Etapa, type PedidoDeTroca } from "@/lib/auth/codigo-da-troca-de-email";
import { marcaDoEmail, podeMarcar } from "@/lib/auth/email-provado";
import { mensagemDoNovoEmail, tipoDaFalhaDeLogin } from "@/lib/auth/erros-do-auth";
import { lojaDoRegistro } from "@/lib/auth/link-de-recuperacao";
import { sessionsRevokedAt } from "@/lib/auth/session-revocation-store";
import { levarEmailParaCobranca } from "@/lib/billing/email-da-cobranca";
import { sendEmail } from "@/lib/email/send";
import { trocaDeEmailNoAtual, trocaDeEmailNoNovo } from "@/lib/email/templates";
import { getAppUrl } from "@/lib/environment";
import { resolveSecret } from "@/lib/runtime-secrets";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * A troca do e-mail de entrada, com dois links nossos, um depois do outro:
 * a aba Conta manda o primeiro para o endereço ATUAL; confirmado, o segundo vai para o NOVO; confirmado, o login troca.
 *
 * O atual vem primeiro: quem tem a senha, mas não a caixa de e-mail, não leva a conta. O Supabase não manda nada: ele guarda
 * qual foi o último endereço pedido (`new_email`), e é isso que mata os links de um pedido anterior.
 */

/** Pedidos por pessoa, e também envios do segundo link: ninguém enche a caixa de outra pessoa. */
const POR_HORA = 3;
const UMA_HORA_MS = 60 * 60_000;

export type FalhaDaTroca = { error: string; status: number };
type AuthError = { status?: number; code?: string; message?: string };

const VENCIDO: FalhaDaTroca = { error: "Link vencido. Peça a troca de novo em Configurações, na aba Conta.", status: 401 };
const NO_TETO: FalhaDaTroca = { error: "Você já tentou 3 vezes. Espere 1 hora e peça a troca de novo.", status: 429 };
const NAO_SAIU: FalhaDaTroca = { error: "O e-mail não saiu. Espere um pouco e tente de novo.", status: 503 };
const NAO_TROCOU: FalhaDaTroca = { error: mensagemDoNovoEmail({}), status: 503 };

const segredo = () => resolveSecret("AUTH_SECRET", process.env.AUTH_SECRET, process.env.NODE_ENV, "dz-dev-secret-troque-em-producao");

/** `maxSeFalhar`: com o Upstash lento, a biblioteca deixaria passar. */
const passouDoTeto = (balde: Etapa | "destino", quem: string) =>
  checkRateLimit(`troca-de-email:${balde}:${quem}`, POR_HORA, UMA_HORA_MS, { maxSeFalhar: POR_HORA });

/** O código vai no fragmento (`#`), que o navegador não manda ao servidor: não aparece em log. */
function linkDaTroca(pedido: PedidoDeTroca): string {
  return `${getAppUrl()}/confirm-email#codigo=${encodeURIComponent(emitirCodigo(pedido, segredo()))}`;
}

/** Guarda no Auth o endereço pedido, sem trocar nem mandar nada. Recusa o que é de outra conta. */
async function registrarNoAuth(atual: string, novo: string): Promise<AuthError | null> {
  const { error } = await getSupabaseAdmin().auth.admin.generateLink({ type: "email_change_new", email: atual, newEmail: novo });
  return error;
}

/** Quem chama já conferiu a senha atual. `null`: o link saiu para o endereço atual. */
export async function pedirTrocaDeEmail(
  { authUserId, email: atual, tenantId }: { authUserId: string; email: string; tenantId: string },
  novo: string,
): Promise<FalhaDaTroca | null> {
  if (novo === atual.toLowerCase()) return { error: "Este já é o e-mail da sua conta.", status: 400 };
  if (await passouDoTeto("atual", authUserId)) return NO_TETO;

  const erro = await registrarNoAuth(atual, novo);
  if (erro) {
    const tipo = tipoDaFalhaDeLogin(erro);
    if (tipo === "indisponivel") console.error("[auth] troca de e-mail: o pedido falhou:", erro.status, erro.code);
    return { error: mensagemDoNovoEmail(erro), status: tipo === "limite" ? 429 : tipo === "credencial" ? 400 : 503 };
  }

  const link = linkDaTroca({ authUserId, atual, novo, etapa: "atual" });
  const saiu = await sendEmail({ to: atual, ...trocaDeEmailNoAtual(novo, link, `${getAppUrl()}/forgot-password`), tenantId, kind: "troca_de_email_atual" });
  return saiu ? null : NAO_SAIU;
}

/**
 * O botão da página: o link do endereço atual manda o segundo; o do novo troca.
 * `depois` recebe o que não deve segurar a resposta: o Stripe pode demorar.
 */
export async function confirmarTrocaDeEmail(codigo: string | null, depois: (tarefa: () => Promise<void>) => void): Promise<{ etapa: Etapa; email: string } | FalhaDaTroca> {
  const lido = lerCodigo(codigo, segredo());
  if (!lido) return VENCIDO;

  const { data, error } = await getSupabaseAdmin().auth.admin.getUserById(lido.authUserId);
  if (error && error.status !== 404) {
    console.error("[auth] troca de e-mail: a conta não foi lida:", error.status, error.code);
    return NAO_TROCOU;
  }
  const atual = data.user?.email;
  // Já trocou, e a resposta se perdeu ou o link foi aberto de novo: "vencido" mandaria pedir uma troca que já aconteceu.
  if (lido.etapa === "novo" && atual?.toLowerCase() === lido.novo) {
    await atualizarCopias(lido);
    depois(() => levarEmailParaCobranca(lido));
    return { etapa: "novo", email: lido.novo };
  }
  if (!atual || !lido.saiDe(atual) || data.user?.new_email?.toLowerCase() !== lido.novo) return VENCIDO;

  // Senha trocada depois de o link sair: é o que o primeiro e-mail manda fazer se não foi a pessoa, e os dois morrem. O Auth
  // esquece a hora do pedido quando a senha muda, por qualquer caminho; o corte cobre também quem saiu da conta. Aqui, ao
  // contrário das sessões, banco fora do ar recusa.
  if (!data.user?.email_change_sent_at) return VENCIDO;
  let corte: number | null;
  try {
    corte = await sessionsRevokedAt(lido.authUserId);
  } catch {
    console.error("[auth] troca de e-mail: o corte das sessões não foi lido");
    return NAO_TROCOU;
  }
  if (corte !== null && lido.emitidoEm <= corte) return VENCIDO;

  const falha = lido.etapa === "atual" ? await mandarSegundoLink(lido, atual) : await trocar(lido, atual, podeMarcar(data.user));
  if (falha) return falha;
  if (lido.etapa === "novo") depois(() => levarEmailParaCobranca(lido));
  return { etapa: lido.etapa, email: lido.novo };
}

async function mandarSegundoLink({ authUserId, novo }: CodigoLido, atual: string): Promise<FalhaDaTroca | null> {
  // Por pessoa e por endereço: várias contas juntas também não enchem a caixa de uma pessoa estranha.
  if (await passouDoTeto("novo", authUserId)) return NO_TETO;
  if (await passouDoTeto("destino", createHash("sha256").update(novo).digest("hex"))) return NO_TETO;
  const link = linkDaTroca({ authUserId, atual, novo, etapa: "novo" });
  const tenantId = await lojaDoRegistro(authUserId, "troca de e-mail");
  return (await sendEmail({ to: novo, ...trocaDeEmailNoNovo(link), tenantId, kind: "troca_de_email_novo" })) ? null : NAO_SAIU;
}

async function trocar({ authUserId, novo }: CodigoLido, atual: string, marcar: boolean): Promise<FalhaDaTroca | null> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.auth.admin.updateUserById(authUserId, { email: novo, email_confirm: true, ...(marcar && { app_metadata: marcaDoEmail(novo) }) });
  if (error) {
    // Endereço que outra conta tomou no meio do caminho: a troca responde 500 sem código, e o pedido diz o motivo.
    if ((await registrarNoAuth(atual, novo))?.code === "email_exists") return { error: mensagemDoNovoEmail({ code: "email_exists", status: 422 }), status: 409 };
    console.error("[auth] troca de e-mail: a troca falhou:", error.status, error.code);
    return NAO_TROCOU;
  }

  await atualizarCopias({ authUserId, novo });
  return null;
}

/**
 * O endereço novo onde o banco guarda o da pessoa, em todas as lojas dela: por isso sem `tenant_id`. Sempre pela pessoa, nunca
 * pelo endereço: o convite pendente para o antigo é da loja que o escreveu, e fica. Uma que falha não desfaz a troca nem
 * impede as outras; o mesmo link, aberto de novo, refaz as três.
 */
async function atualizarCopias({ authUserId, novo }: Pick<CodigoLido, "authUserId" | "novo">): Promise<void> {
  const supabase = getSupabaseAdmin();
  const copias = await Promise.all([
    supabase.from("users").update({ email: novo }).eq("auth_user_id", authUserId),
    // O que a lista da equipe mostra. Quem entrou sem convite não tem, e continua sem.
    supabase.from("memberships").update({ invited_email: novo }).eq("user_id", authUserId).not("invited_email", "is", null),
    supabase.from("platform_admins").update({ email: novo }).eq("auth_user_id", authUserId),
  ]);
  for (const [i, tabela] of ["users", "memberships", "platform_admins"].entries()) {
    const { error } = copias[i];
    if (error) console.error(`[auth] troca de e-mail: o login de ${authUserId} trocou, mas a cópia em ${tabela} não:`, error.code);
  }
}
