import "server-only";

import { chaveDoTelefone } from "@/lib/pages/phone";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Lista de descadastro (LGPD).
 *
 * Bloqueia a CAPTURA do lead, não apenas o envio — regra já vigente em
 * `/api/leads`, que devolve `skipped: "opt-out"` sem gravar nada. Vale mesmo
 * sem mensagens privadas: quem pediu para sair não entra na base. Nem no que
 * vai ao Meta: eventos de venda do Bling e CSV de público (`chavesEmOptout`).
 */

export type OptOut = {
  id: string;
  tenant_id: string;
  phone: string;
  reason: string | null;
  created_at: string;
  updated_at: string;
};

const TABLE = "optouts";
/** O teto do PostgREST: página menor que isso é a última. */
const TAMANHO_DA_PAGINA = 1000;

/** O opt-out compara só dígitos: o mesmo número pode chegar em vários formatos. */
export function onlyDigits(value: string): string {
  return String(value).replace(/\D/g, "");
}

export async function listOptOuts(tenantId: string): Promise<OptOut[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("*")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as OptOut[];
}

/**
 * As chaves (`chaveDoTelefone`, o `phone_key` do banco: com ou sem 55 e o nono dígito) de quem
 * pediu para sair. Lê tudo por chave (`phone` > último lido): o PostgREST corta em 1000 sem erro,
 * e um corte calado mandaria ao Meta quem saiu.
 */
export async function chavesEmOptout(tenantId: string): Promise<Set<string>> {
  const chaves = new Set<string>();
  for (let depoisDe: string | null = null; ; ) {
    const base = getSupabaseAdmin().from(TABLE).select("phone").eq("tenant_id", tenantId);
    const { data, error } = await (depoisDe === null ? base : base.gt("phone", depoisDe))
      .order("phone", { ascending: true })
      .limit(TAMANHO_DA_PAGINA);
    if (error) throw new Error(error.message);
    const telefones: string[] = (data ?? []).map((l) => String(l.phone));
    for (const chave of telefones.map(chaveDoTelefone)) if (chave) chaves.add(chave);
    if (telefones.length < TAMANHO_DA_PAGINA) return chaves;
    depoisDe = telefones[telefones.length - 1];
  }
}

/**
 * Esta pessoa pediu para sair? Uma ida ao banco, para quem está segurando a resposta de uma página. Compara como `chavesEmOptout`: o
 * final acha o número em qualquer formato, e a chave confirma.
 */
export async function telefoneEmOptout(tenantId: string, telefone: string): Promise<boolean> {
  const chave = chaveDoTelefone(telefone);
  if (!chave) return false;
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("phone")
    .eq("tenant_id", tenantId)
    .like("phone", `%${chave.slice(-8)}`)
    .limit(TAMANHO_DA_PAGINA);
  if (error) throw new Error(error.message);
  return (data ?? []).some((l) => chaveDoTelefone(String(l.phone)) === chave);
}

export async function addOptOut(
  tenantId: string,
  phone: string,
  reason?: string,
): Promise<OptOut> {
  const digits = onlyDigits(phone);
  if (!digits) throw new Error("Telefone inválido para opt-out.");

  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .upsert(
      { tenant_id: tenantId, phone: digits, reason: reason?.trim() || null },
      { onConflict: "tenant_id,phone" },
    )
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as OptOut;
}

export async function removeOptOut(tenantId: string, id: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .delete()
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select("id");
  if (error) throw new Error(error.message);
  return (data?.length ?? 0) > 0;
}

/** Checagem usada antes de capturar um lead. Telefone vazio nunca está no opt-out. */
export async function isOptedOut(tenantId: string, phone: string): Promise<boolean> {
  const digits = onlyDigits(phone);
  if (!digits) return false;

  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("phone", digits)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}
