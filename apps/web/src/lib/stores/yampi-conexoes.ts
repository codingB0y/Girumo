import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";
import { EVENTOS_YAMPI, type ConexaoYampi, type StatusYampi } from "@/lib/yampi/tipos";

/**
 * `yampi_connections` (PR 1a): uma por loja, a mesma para o Rastreio e o Recuperar. Credencial e segredo do aviso
 * entram e saem selados (`lib/yampi/credenciais`). Service-role: o filtro de loja é a proteção, não o RLS.
 */

const TABLE = "yampi_connections";
const COLS =
  "id, tenant_id, alias, user_token, user_secret_key, webhook_id, webhook_secret, status, last_event_at, last_check_at, last_error";

type Linha = {
  id: string;
  tenant_id: string;
  alias: string;
  user_token: string | null;
  user_secret_key: string | null;
  webhook_id: string | null;
  webhook_secret: string | null;
  status: StatusYampi;
  last_event_at: string | null;
  last_check_at: string | null;
  last_error: string | null;
};

function paraConexao(l: Linha): ConexaoYampi {
  return {
    id: l.id,
    tenantId: l.tenant_id,
    alias: l.alias,
    status: l.status,
    userTokenSelado: l.user_token,
    userSecretKeySelado: l.user_secret_key,
    webhookId: l.webhook_id,
    webhookSecretSelado: l.webhook_secret,
    lastEventAt: l.last_event_at,
    lastCheckAt: l.last_check_at,
    lastError: l.last_error,
  };
}

async function lerUma(coluna: "tenant_id" | "id", valor: string): Promise<ConexaoYampi | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select(COLS).eq(coluna, valor).limit(1);
  if (error) throw new Error(error.message);
  const linha = (data as Linha[] | null)?.[0];
  return linha ? paraConexao(linha) : null;
}

export function lerConexaoYampi(tenantId: string): Promise<ConexaoYampi | null> {
  return lerUma("tenant_id", tenantId);
}

/**
 * Sem `.eq("tenant_id")`, de propósito: o aviso só traz o `?c=<id>`, e a loja vem da linha. O `tenantId`
 * devolvido filtra todo o resto.
 */
export function lerConexaoYampiPorId(id: string): Promise<ConexaoYampi | null> {
  return lerUma("id", id);
}

const SEM_MOTIVO = { quote_error: null, quote_error_at: null };

/** Conectar (ou reconectar): credencial nova, aviso por criar. O id da linha não muda ao reconectar. */
export async function salvarConexaoYampi(
  tenantId: string,
  d: { alias: string; userTokenSelado: string; userSecretKeySelado: string },
): Promise<ConexaoYampi> {
  const linha = {
    tenant_id: tenantId,
    alias: d.alias,
    user_token: d.userTokenSelado,
    user_secret_key: d.userSecretKeySelado,
    status: "aviso_desativado" satisfies StatusYampi,
    webhook_id: null,
    webhook_secret: null,
    last_error: null,
    last_check_at: null,
    ...SEM_MOTIVO,
  };
  // O pedido de teste do frete é de uma conta Yampi: trocou de conta (outro alias), ele sai no mesmo upsert.
  const antes = await lerConexaoYampi(tenantId);
  if (antes && antes.alias !== d.alias) Object.assign(linha, { quote_order_id: null, quote_checked_at: null });
  const { data, error } = await getSupabaseAdmin().from(TABLE).upsert(linha, { onConflict: "tenant_id" }).select(COLS);
  if (error) throw new Error(error.message);
  const salva = (data as Linha[] | null)?.[0];
  if (!salva) throw new Error("Yampi: a conexão não foi gravada");
  return paraConexao(salva);
}

export type PatchConexaoYampi = Partial<{
  status: StatusYampi;
  last_error: string | null;
  last_check_at: string | null;
  last_event_at: string | null;
}>;

export async function atualizarConexaoYampi(tenantId: string, patch: PatchConexaoYampi): Promise<void> {
  const { error } = await getSupabaseAdmin().from(TABLE).update(patch).eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
}

const VIVAS: StatusYampi[] = ["ativa", "aviso_desativado"];

/**
 * Grava só se a linha ainda é a conexão que quem chama leu: o mesmo token selado (cada selagem tem IV novo, então
 * ele serve de versão) e ainda viva. Assim uma chamada lenta à Yampi não desfaz a desconexão, a troca de token ou o
 * 401 que aconteceram no meio dela. true = gravou.
 */
export async function atualizarMesmaConexaoYampi(
  tenantId: string,
  userTokenSelado: string | null,
  patch: PatchConexaoYampi & {
    webhook_id?: string;
    webhook_secret?: string;
    events?: string[];
    quote_order_id?: number | null;
    quote_checked_at?: string | null;
    quote_error?: null;
    quote_error_at?: null;
  },
): Promise<boolean> {
  if (!userTokenSelado) return false;
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .update(patch)
    .eq("tenant_id", tenantId)
    .eq("user_token", userTokenSelado)
    .in("status", VIVAS)
    .select("tenant_id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/**
 * O pedido de teste (já cancelado) com que a loja deixa o site calcular o frete. Fica fora de `ConexaoYampi`: só o
 * frete o lê. null = a loja não informou.
 */
export async function lerPedidoDeFrete(tenantId: string): Promise<number | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("quote_order_id").eq("tenant_id", tenantId).limit(1);
  if (error) throw new Error(error.message);
  // bigint pode chegar como texto pelo PostgREST.
  const id = Number((data as Array<{ quote_order_id: number | string | null }> | null)?.[0]?.quote_order_id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** A Yampi está conectada e falta o pedido de teste: as páginas da loja pedem o CEP e não calculam o frete. */
export async function faltaPedidoDeFrete(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("tenant_id").eq("tenant_id", tenantId).in("status", VIVAS).is("quote_order_id", null).limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/** Quando o pedido de teste foi conferido; null = não há pedido salvo. */
export async function lerFreteConferidoEm(tenantId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("quote_checked_at").eq("tenant_id", tenantId).limit(1);
  if (error) throw new Error(error.message);
  return (data as Array<{ quote_checked_at: string | null }> | null)?.[0]?.quote_checked_at ?? null;
}

/** Grava (ou limpa, com null) o pedido de teste; o motivo da recusa era do outro. false = a conexão mudou no meio. */
export function salvarPedidoDeFrete(tenantId: string, userTokenSelado: string | null, pedidoId: number | null): Promise<boolean> {
  return atualizarMesmaConexaoYampi(tenantId, userTokenSelado, {
    quote_order_id: pedidoId,
    quote_checked_at: pedidoId === null ? null : new Date().toISOString(),
    ...SEM_MOTIVO,
  });
}

/**
 * Por que a última consulta de frete com aquele pedido de teste não saiu; null = saiu, e só escreve se havia motivo. Outro
 * pedido salvo no meio da consulta não herda o motivo do anterior.
 */
export async function guardarMotivoDoFrete(tenantId: string, pedidoId: number, motivo: string | null): Promise<void> {
  const mudanca = motivo === null ? SEM_MOTIVO : { quote_error: motivo, quote_error_at: new Date().toISOString() };
  const linha = getSupabaseAdmin().from(TABLE).update(mudanca).eq("tenant_id", tenantId).eq("quote_order_id", pedidoId);
  const { error } = await (motivo === null ? linha.not("quote_error", "is", null) : linha);
  if (error) throw new Error(error.message);
}

/** O aviso criado na Yampi: id e segredo selado. A conexão volta a `ativa`. false = a conexão mudou no meio. */
export function salvarAvisoYampi(
  tenantId: string,
  userTokenSelado: string | null,
  a: { webhookId: string; webhookSecretSelado: string },
): Promise<boolean> {
  return atualizarMesmaConexaoYampi(tenantId, userTokenSelado, {
    webhook_id: a.webhookId,
    webhook_secret: a.webhookSecretSelado,
    events: [...EVENTOS_YAMPI],
    status: "ativa",
    last_error: null,
    last_check_at: new Date().toISOString(),
  });
}

/** Só a conexão viva com aquele token muda: o sino avisa uma vez, e o 401 de um token velho não derruba o novo. */
export function marcarCredencialInvalidaNoBanco(tenantId: string, userTokenSelado: string | null, erro: string): Promise<boolean> {
  return atualizarMesmaConexaoYampi(tenantId, userTokenSelado, { status: "credencial_invalida", last_error: erro });
}

/** Apaga credencial e aviso e mantém a linha (o id, e a URL do aviso, sobrevivem). Devolve a conexão de antes. */
export async function desconectarConexaoYampi(tenantId: string): Promise<ConexaoYampi | null> {
  const antes = await lerConexaoYampi(tenantId);
  if (!antes) return null;
  const { error } = await getSupabaseAdmin()
    .from(TABLE)
    .update({
      status: "desconectada" satisfies StatusYampi,
      user_token: null,
      user_secret_key: null,
      webhook_id: null,
      webhook_secret: null,
    })
    .eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
  return antes;
}

/**
 * Sem filtro de loja, de propósito: é o cron que descobre quem conferir. Ativas ou com o aviso caído, sem
 * checagem desde `antesDe`, as mais antigas primeiro.
 */
export async function listarConexoesParaConferir(antesDe: Date, limite: number): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("tenant_id")
    .in("status", ["ativa", "aviso_desativado"])
    .or(`last_check_at.is.null,last_check_at.lt.${antesDe.toISOString()}`)
    .order("last_check_at", { ascending: true, nullsFirst: true })
    .limit(limite);
  if (error) throw new Error(error.message);
  return ((data as Array<{ tenant_id: string }> | null) ?? []).map((l) => l.tenant_id);
}
