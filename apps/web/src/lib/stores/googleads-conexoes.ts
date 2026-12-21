import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Conexão OAuth da loja com o Google Ads (`googleads_connections`, uma por loja). Service-role: o filtro
 * `tenant_id` de toda query é a proteção real. O refresh token só passa por aqui selado (secret-box); quem
 * sela e abre é a regra (`lib/google-ads/conexao.ts`). O access token não é guardado. Nada de token em log.
 */

const TABLE = "googleads_connections";
const CODIGO_DE_ERRO = /^[a-z0-9_]{1,40}$/;

/** `last_error` vai para a tela: só código curto; corpo do Google ou `String(err)` viram "erro". */
const codigoSeguro = (erro: string): string => (CODIGO_DE_ERRO.test(erro) ? erro : "erro");

export type ConexaoGoogleAds = {
  tenantId: string;
  status: "ativa" | "reautorizar";
  refreshTokenEnc: string;
  email: string | null;
  customerId: string | null;
  loginCustomerId: string | null;
  customerName: string | null;
  ultimoErro: string | null;
  conectadaPor: string | null;
};

type Linha = {
  tenant_id: string;
  status: "ativa" | "reautorizar";
  refresh_token_enc: string;
  account_email: string | null;
  customer_id: string | null;
  login_customer_id: string | null;
  customer_name: string | null;
  last_error: string | null;
  connected_by: string | null;
};

/** O contexto (AAD) do selo: o token de uma loja não abre como o de outra. */
export const contextoDoRefreshGoogle = (tenantId: string): string => `googleads:${tenantId}:refresh`;

function paraConexao(l: Linha): ConexaoGoogleAds {
  return {
    tenantId: l.tenant_id,
    status: l.status,
    refreshTokenEnc: l.refresh_token_enc,
    email: l.account_email,
    customerId: l.customer_id,
    loginCustomerId: l.login_customer_id,
    customerName: l.customer_name,
    ultimoErro: l.last_error,
    conectadaPor: l.connected_by,
  };
}

export async function conexaoDaLoja(tenantId: string): Promise<ConexaoGoogleAds | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("*").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? paraConexao(data as unknown as Linha) : null;
}

/**
 * A linha do upsert de conectar/reconectar: troca o token, volta o status para `ativa` e limpa o erro. Se o
 * e-mail do Google mudou, a conta escolhida era de outro login: zera `customer_id`, `login_customer_id` e
 * `customer_name`. Se é o mesmo, as colunas ficam fora do payload e o upsert as mantém.
 */
export function linhaParaSalvar(
  tenantId: string,
  atual: Pick<ConexaoGoogleAds, "email"> | null,
  c: { refreshTokenEnc: string; email: string | null; conectadaPor: string },
  agora: Date,
): Record<string, unknown> {
  const mesmoLogin = !!atual?.email && !!c.email && atual.email.toLowerCase() === c.email.toLowerCase();
  return {
    tenant_id: tenantId,
    status: "ativa",
    refresh_token_enc: c.refreshTokenEnc,
    account_email: c.email?.toLowerCase() ?? null,
    ...(mesmoLogin ? {} : { customer_id: null, login_customer_id: null, customer_name: null }),
    last_error: null,
    connected_by: c.conectadaPor,
    updated_at: agora.toISOString(),
  };
}

export async function salvarConexao(
  tenantId: string,
  c: { refreshTokenEnc: string; email: string | null; conectadaPor: string },
): Promise<void> {
  const atual = await conexaoDaLoja(tenantId);
  const { error } = await getSupabaseAdmin()
    .from(TABLE)
    .upsert(linhaParaSalvar(tenantId, atual, c, new Date()), { onConflict: "tenant_id" });
  if (error) throw new Error(error.message);
}

const ID_DE_CONTA = /^\d{10}$/;

/**
 * A conta de anúncios que a loja escolheu (já conferida no Google por quem chama). `seloLido` é o refresh da
 * conexão usada na conferência: se reconectaram no meio, nada é gravado e a resposta é `false`.
 */
export async function escolherConta(
  tenantId: string,
  c: { customerId: string; loginCustomerId: string | null; customerName: string | null },
  seloLido: string,
): Promise<boolean> {
  if (!ID_DE_CONTA.test(c.customerId) || (c.loginCustomerId !== null && !ID_DE_CONTA.test(c.loginCustomerId))) {
    throw new Error("conta do Google Ads em formato inválido");
  }
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .update({
      customer_id: c.customerId,
      login_customer_id: c.loginCustomerId,
      customer_name: c.customerName,
      updated_at: new Date().toISOString(),
    })
    .eq("tenant_id", tenantId)
    .eq("refresh_token_enc", seloLido)
    .select("tenant_id");
  if (error) throw new Error(error.message);
  return (data?.length ?? 0) > 0;
}

/**
 * Existe OUTRA loja conectada com o mesmo login do Google? Revogar um token derruba a autorização inteira
 * daquele login para o app, inclusive a das outras lojas. É a única consulta deste arquivo que olha fora da
 * loja (`neq` no lugar do `eq` de sempre), e por isso devolve só sim ou não.
 */
export async function outraLojaUsaOLogin(tenantId: string, email: string | null): Promise<boolean> {
  const outras = getSupabaseAdmin().from(TABLE).select("tenant_id").neq("tenant_id", tenantId);
  const { data, error } = await (email === null
    ? outras.is("account_email", null)
    : outras.eq("account_email", email.toLowerCase())
  ).limit(1);
  if (error) throw new Error(error.message);
  return (data?.length ?? 0) > 0;
}

/**
 * O Google recusou a autorização: a loja precisa conectar de novo. Só marca a conexão que falhou (`seloLido`):
 * um 401 atrasado não derruba a que foi refeita no meio.
 */
export async function marcarReautorizar(tenantId: string, codigo: string, seloLido: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABLE)
    .update({ status: "reautorizar", last_error: codigoSeguro(codigo), updated_at: new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("refresh_token_enc", seloLido);
  if (error) throw new Error(error.message);
}

export async function apagarConexao(tenantId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(TABLE).delete().eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
}
