import "server-only";

import { HREF_DA_BUSCA } from "@/lib/jornada/busca/aviso";
import type { LinhaDaBusca } from "@/lib/jornada/busca/linhas";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { lojasComJornada } from "./jornada-fontes";
import { emLotes } from "./jornada-gasto";

/**
 * A busca de graça do Google (Search Console): a propriedade de cada loja e os dias lidos. Service-role passa por cima do
 * RLS: o `tenant_id` de toda consulta é a proteção real. Quem diz de quem é cada endereço é o banco
 * (`journey_search_claim`). Erro do banco sobe só com o código.
 */

const PROPRIEDADES = "organic_properties";
const MAX_ERRO = 200;
const TIPO_DO_AVISO = "warning";

export type SituacaoDaBusca = "ativa" | "reautorizar" | "erro";
export type BuscaDaLoja = { propriedade: string; host: string; status: SituacaoDaBusca; lidaEm: string | null; aviso: string | null };
export type ConferenciaDoEndereco = "ok" | "sem_site" | "sem_visita" | "outra_loja";

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

export async function lerBusca(tenantId: string): Promise<BuscaDaLoja | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(PROPRIEDADES)
    .select("property, host, status, last_sync_at, last_error")
    .eq("tenant_id", tenantId)
    .limit(1);
  if (error) throw falha(PROPRIEDADES, error);
  type Linha = { property: string; host: string; status: SituacaoDaBusca; last_sync_at: string | null; last_error: string | null };
  const l = (data as Linha[] | null)?.[0];
  return l ? { propriedade: l.property, host: l.host, status: l.status, lidaEm: l.last_sync_at, aviso: l.last_error } : null;
}

/** As lojas com a Jornada ligada e um endereço ligado. */
export async function lojasParaLerBusca(): Promise<string[]> {
  const lojas: string[] = [];
  for (const lote of emLotes(await lojasComJornada())) {
    const { data, error } = await getSupabaseAdmin().from(PROPRIEDADES).select("tenant_id").in("tenant_id", lote);
    if (error) throw falha(PROPRIEDADES, error);
    lojas.push(...((data ?? []) as { tenant_id: string }[]).map((l) => l.tenant_id));
  }
  return lojas;
}

/** Os sites que a loja declarou. Só lê: loja sem linha em `journey_sites` continua sem. */
export async function dominiosDaLoja(tenantId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().from("journey_sites").select("allowed_domains").eq("tenant_id", tenantId);
  if (error) throw falha("journey_sites", error);
  return ((data ?? []) as { allowed_domains: string[] | null }[]).flatMap((l) => l.allowed_domains ?? []);
}

async function funcao<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseAdmin().rpc(nome, args);
  if (error) throw falha(nome, error);
  return data as T;
}

/** `host` sem "www.". Pergunte antes de falar com o Google. */
export function conferirEndereco(tenantId: string, host: string): Promise<ConferenciaDoEndereco> {
  return funcao("journey_search_check", { p_tenant: tenantId, p_host: host });
}

export function ligarBusca(tenantId: string, propriedade: string, host: string): Promise<ConferenciaDoEndereco> {
  return funcao("journey_search_claim", { p_tenant: tenantId, p_property: propriedade, p_host: host });
}

/** Troca o dia inteiro. O banco recusa se a loja trocou de propriedade no meio. */
export function salvarDia(tenantId: string, propriedade: string, dia: string, linhas: LinhaDaBusca[]): Promise<number> {
  return funcao("journey_search_save", { p_tenant: tenantId, p_property: propriedade, p_dia: dia, p_linhas: linhas });
}

/** `erro` a loja lê: texto fixo, nunca a mensagem do Google. A marca é da propriedade lida: se a loja trocou no meio, não vale. */
export async function marcarBusca(
  tenantId: string,
  propriedade: string,
  m: { status: SituacaoDaBusca; erro: string | null; lidaEm?: Date },
): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(PROPRIEDADES)
    .update({
      status: m.status,
      last_error: m.erro?.slice(0, MAX_ERRO) ?? null,
      ...(m.lidaEm ? { last_sync_at: m.lidaEm.toISOString() } : {}),
    })
    .eq("tenant_id", tenantId)
    .eq("property", propriedade);
  if (error) throw falha(PROPRIEDADES, error);
}

/** Um aviso só, lido ou não: ele sai quando a leitura volta. */
export async function avisarPerdaDeAcesso(tenantId: string): Promise<void> {
  const avisos = getSupabaseAdmin().from("notifications");
  const { data, error } = await avisos.select("href").eq("tenant_id", tenantId).eq("type", TIPO_DO_AVISO).eq("href", HREF_DA_BUSCA).limit(1);
  if (error) throw falha("notifications", error);
  if ((data ?? []).length > 0) return;
  const novo = await getSupabaseAdmin().from("notifications").insert({
    tenant_id: tenantId,
    type: TIPO_DO_AVISO,
    title: "A Girumo perdeu o acesso à sua busca no Google",
    body: "No Search Console, adicione de novo o e-mail da Girumo como usuário do site. A leitura volta sozinha.",
    href: HREF_DA_BUSCA,
  });
  if (novo.error) throw falha("notifications", novo.error);
}

export async function apagarAvisoDaBusca(tenantId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("notifications")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("type", TIPO_DO_AVISO)
    .eq("href", HREF_DA_BUSCA);
  if (error) throw falha("notifications", error);
}
