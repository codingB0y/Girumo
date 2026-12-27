import "server-only";
import { acrescimosDaFrente } from "@/lib/custom-domains/frente";
import { apexOf } from "@/lib/custom-domains/hostname";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABLE = "custom_domains";
/**
 * Sempre `*`, e nenhuma coluna nova pelo nome quando o uso é `links`: o domínio de links está em anúncio no ar, e citar
 * uma coluna que o banco ainda não tem quebraria tudo se o deploy chegasse antes da migração 20261225020000.
 */
const COLS = "*";
const UNIQUE_VIOLATION = "23505";
/** O teto do CHECK `custom_domains_front_paths_check`. */
const MAX_NA_FRENTE = 100;

export type CustomDomainStatus = "pending" | "active";

/** `links` = subdomínio dos links de campanha; `site` = domínio principal da loja. Um de cada por loja. */
export type DomainPurpose = "links" | "site";

export type CustomDomain = {
  id: string;
  tenantId: string;
  hostname: string;
  verificationToken: string;
  status: CustomDomainStatus;
  lastError: string | null;
  checkedAt: string | null;
  verifiedAt: string | null;
  purpose: DomainPurpose;
  /** Só no `site`: o par com ou sem `www.`, que redireciona para `hostname`. */
  aliasHostname: string | null;
  /**
   * Só no `site`: a loja continua com o site dela neste domínio, e ele busca aqui estes endereços (`/x`, `/x/*` ou `/*`).
   * null = não há site na frente: o domínio aponta para a Girumo.
   */
  frontPaths: string[] | null;
};

type Row = {
  id: string;
  tenant_id: string;
  hostname: string;
  verification_token: string;
  status: CustomDomainStatus;
  last_error: string | null;
  checked_at: string | null;
  verified_at: string | null;
  /** Faltam enquanto o banco não tem a migração 20261225020000: toda linha antiga é de links. */
  purpose?: DomainPurpose;
  alias_hostname?: string | null;
  /** Falta enquanto o banco não tem a migração 20261227060000. */
  front_paths?: string[] | null;
};

function toDomain(r: Row): CustomDomain {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    hostname: r.hostname,
    verificationToken: r.verification_token,
    status: r.status,
    lastError: r.last_error,
    checkedAt: r.checked_at,
    verifiedAt: r.verified_at,
    purpose: r.purpose ?? "links",
    aliasHostname: r.alias_hostname ?? null,
    frontPaths: r.front_paths ?? null,
  };
}

/** O domínio da loja naquele uso. O uso é escolhido aqui, e não no filtro, pelo motivo dito em `COLS`. */
export async function getCustomDomain(tenantId: string, purpose: DomainPurpose): Promise<CustomDomain | null> {
  // No máximo duas linhas: `custom_domains_tenant_purpose_unique`.
  const { data, error } = await getSupabaseAdmin().from(TABLE).select(COLS).eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map(toDomain).find((d) => d.purpose === purpose) ?? null;
}

/** Todos os endereços que a loja já provou serem dela, de qualquer uso. */
export async function dominiosAtivosDaLoja(tenantId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select(COLS).eq("tenant_id", tenantId).eq("status", "active");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((r) => r.hostname);
}

/**
 * De quem é este endereço ativo, e para que ele serve. `null` = desconhecido ou ainda pendente.
 *
 * Consulta SEM `.eq("tenant_id")`, e de propósito: é ela que descobre o tenant a
 * partir do host. Devolve só o id e o uso, e só de linha ativa — o índice único parcial
 * `custom_domains_hostname_ativo` garante no máximo uma.
 */
export async function getActiveDomain(hostname: string): Promise<Pick<CustomDomain, "tenantId" | "purpose"> | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select(COLS)
    .eq("hostname", hostname)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const { tenantId, purpose } = toDomain(data as Row);
  return { tenantId, purpose };
}

/** Dono de um domínio ativo naquele uso. O padrão é o de LINKS: o do site não tem link da bio, `/s/…` nem `/rastreio`. */
export async function getActiveDomainTenant(hostname: string, purpose: DomainPurpose = "links"): Promise<string | null> {
  const domain = await getActiveDomain(hostname);
  return domain?.purpose === purpose ? domain.tenantId : null;
}

export type ActiveDomain = Pick<CustomDomain, "tenantId" | "purpose" | "hostname" | "aliasHostname">;

/**
 * Quem está ativo neste endereço, com ou sem `www.`, em QUALQUER loja: sem `.eq("tenant_id")` de propósito, porque é a
 * pergunta "posso mexer neste host na Vercel sem derrubar o domínio de alguém?". O resultado não sai do servidor.
 */
export async function activeDomainsAt(hostname: string): Promise<ActiveDomain[]> {
  const apex = apexOf(hostname);
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select(COLS)
    .in("hostname", [apex, `www.${apex}`])
    .eq("status", "active");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map(toDomain).map(({ tenantId, purpose, hostname: host, aliasHostname }) => ({
    tenantId,
    purpose,
    hostname: host,
    aliasHostname,
  }));
}

export type ClaimResult = { ok: true; domain: CustomDomain } | { ok: false; reason: "exists" };

/** Cadastra pendente. Um domínio por uso: o segundo cai no unique de (`tenant_id`, `purpose`). */
export async function claimCustomDomain(
  tenantId: string,
  { purpose, hostname, aliasHostname }: Pick<CustomDomain, "purpose" | "hostname" | "aliasHostname">,
  verificationToken: string,
): Promise<ClaimResult> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .insert({
      tenant_id: tenantId,
      hostname,
      verification_token: verificationToken,
      status: "pending",
      // Links é o padrão da coluna.
      ...(purpose === "links" ? {} : { purpose, alias_hostname: aliasHostname }),
    })
    .select(COLS)
    .single();
  if (error) {
    if (error.code === UNIQUE_VIOLATION) return { ok: false, reason: "exists" };
    throw new Error(error.message);
  }
  return { ok: true, domain: toDomain(data as Row) };
}

export type SaveResult = { ok: true; domain: CustomDomain } | { ok: false; reason: "taken" | "gone" };

/**
 * Grava o resultado de uma verificação. `taken` = este endereço, com ou sem
 * `www.`, já está ativo em outra conta ou no outro uso (o índice parcial recusou); `gone` = a linha sumiu no meio do caminho ou
 * já não está pendente.
 *
 * Grava pelo `id`, na linha que foi verificada, nunca em "a linha desta loja": a prova de posse vale para um cadastro só.
 *
 * Só mexe em linha pendente: verificar só promove — corrida entre duas
 * verificações nunca rebaixa um domínio ativo (vira `gone`).
 */
export async function saveVerification(
  { tenantId, id }: Pick<CustomDomain, "tenantId" | "id">,
  patch: { status: CustomDomainStatus; lastError: string | null },
): Promise<SaveResult> {
  const now = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .update({
      status: patch.status,
      last_error: patch.lastError,
      checked_at: now,
      verified_at: patch.status === "active" ? now : null,
    })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", "pending")
    .select(COLS)
    .maybeSingle();
  if (error) {
    if (error.code === UNIQUE_VIOLATION) return { ok: false, reason: "taken" };
    throw new Error(error.message);
  }
  return data ? { ok: true, domain: toDomain(data as Row) } : { ok: false, reason: "gone" };
}

/**
 * Página publicada que mudou de endereço com o site da loja na frente: o novo entra em `front_paths`. Nunca derruba quem
 * chamou, e só grava por cima do que leu: duas mudanças juntas não apagam o item uma da outra.
 */
export async function levarEnderecoNaFrente(tenantId: string, antigo: string, novo: string): Promise<void> {
  const avisar = (o_que: string) => console.error(`[site] endereço na frente ${tenantId}: ${o_que}`);
  try {
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const padroes = (await getCustomDomain(tenantId, "site"))?.frontPaths;
      if (!padroes) return;
      const mais = acrescimosDaFrente(padroes, antigo, novo);
      const cabem = mais.slice(0, Math.max(0, MAX_NA_FRENTE - padroes.length));
      if (cabem.length < mais.length) avisar("lista cheia");
      if (!cabem.length) return;
      const { data, error } = await getSupabaseAdmin()
        .from(TABLE)
        .update({ front_paths: [...padroes, ...cabem] })
        .eq("tenant_id", tenantId)
        .eq("purpose", "site")
        // Lista vai no filtro como literal do Postgres; o formato dos itens não tem vírgula, aspas nem chave.
        .eq("front_paths", `{${padroes.join(",")}}`)
        .select("id");
      if (error) throw new Error(error.message);
      if (data.length) return;
    }
    avisar("não gravado");
  } catch {
    // Sem a mensagem: o erro do banco pode trazer a linha inteira.
    avisar("não gravado");
  }
}

export async function deleteCustomDomain({ tenantId, id }: Pick<CustomDomain, "tenantId" | "id">): Promise<void> {
  const { error } = await getSupabaseAdmin().from(TABLE).delete().eq("tenant_id", tenantId).eq("id", id);
  if (error) throw new Error(error.message);
}
