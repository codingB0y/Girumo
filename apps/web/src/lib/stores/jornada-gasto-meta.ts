import "server-only";

/**
 * A conexão da loja com os anúncios da Meta e o que a tela dela lê. Service-role passa por cima do RLS (a tabela não tem
 * policy): o `tenant_id` de toda consulta é a proteção real. Gasto é dado de caixa: a rota que chama confere
 * `ads:manage`. Erro do banco sobe só com o código.
 */
import { somarDias } from "@/lib/resultados/periodo-anuncios";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { lojasComJornada } from "./jornada-fontes";
import { emLotes } from "./jornada-gasto";

const TABELA = "meta_ads_connections";
const PAGINA = 1000;
/** O `aviso=gasto_` no endereço esconde o aviso de quem não tem `ads:manage` (`api/notifications`). */
const AVISO = {
  type: "meta_ads",
  title: "A conexão com os anúncios da Meta caiu",
  body: "O gasto parou de atualizar. Conecte de novo em Resultados, Anúncios.",
  href: "/painel/resultados/anuncios?aviso=gasto_meta",
};

/** `pendente`: a loja saiu para conectar, e ainda não se sabe se a conexão nasceu. */
export type ConexaoDaLoja = {
  perfil: string;
  status: "ativa" | "reautorizar" | "pendente";
  /** A loja conectou deixando escrever (públicos). Sem isto, só lê o gasto. */
  escreve: boolean;
  /** A conta de anúncios que recebe os públicos. */
  contaDosPublicos: string | null;
};

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

export async function conexaoDaMeta(tenantId: string): Promise<ConexaoDaLoja | null> {
  const { data, error } = await getSupabaseAdmin().from(TABELA).select("profile_id, status, can_write, audience_account").eq("tenant_id", tenantId).limit(1);
  if (error) throw falha(TABELA, error);
  const l = (data as { profile_id: string; status: ConexaoDaLoja["status"]; can_write: boolean; audience_account: string | null }[] | null)?.[0];
  return l ? { perfil: l.profile_id, status: l.status, escreve: l.can_write === true, contaDosPublicos: l.audience_account ?? null } : null;
}

/** Conectou pedindo escrita, ou a Meta disse que a conexão só lê. */
export async function marcarEscrita(tenantId: string, escreve: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin().from(TABELA).update({ can_write: escreve }).eq("tenant_id", tenantId);
  if (error) throw falha(TABELA, error);
}

/** Quem chama já conferiu que a conta é desta loja. Falso = a loja não tem conexão. */
export async function escolherContaDosPublicos(tenantId: string, contaId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from(TABELA).update({ audience_account: contaId }).eq("tenant_id", tenantId).select("tenant_id");
  if (error) throw falha(TABELA, error);
  return (data ?? []).length > 0;
}

/** Conectou ou reconectou: o sino da queda sai e as contas caídas voltam. */
export async function salvarConexaoDaMeta(tenantId: string, perfil: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(TABELA).upsert({ tenant_id: tenantId, profile_id: perfil, status: "ativa" }, { onConflict: "tenant_id" });
  if (error) throw falha(TABELA, error);
  await apagarAvisoDaMeta(tenantId);
  const contas = await getSupabaseAdmin()
    .from("ad_accounts")
    .update({ status: "ativa", last_error: null })
    .eq("tenant_id", tenantId)
    .eq("platform", "meta")
    .eq("status", "reautorizar");
  if (contas.error) throw falha("ad_accounts", contas.error);
}

/** Antes de mandar a loja para a Zernio. A linha que já existe (ativa ou caída) não é rebaixada. */
export async function salvarConexaoPendente(tenantId: string, perfil: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABELA)
    .upsert({ tenant_id: tenantId, profile_id: perfil, status: "pendente" }, { onConflict: "tenant_id", ignoreDuplicates: true });
  if (error) throw falha(TABELA, error);
}

export async function ativarConexaoPendente(tenantId: string): Promise<void> {
  await virar(tenantId, "pendente", "ativa");
}

export async function apagarAvisoDaMeta(tenantId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from("notifications").delete().eq("tenant_id", tenantId).eq("type", AVISO.type);
  if (error) throw falha("notifications", error);
}

/** Só a linha da conexão e o aviso: o gasto guardado fica. */
export async function apagarConexaoDaMeta(tenantId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(TABELA).delete().eq("tenant_id", tenantId);
  if (error) throw falha(TABELA, error);
  await apagarAvisoDaMeta(tenantId);
}

/** Verdadeiro só quando a situação virou agora: duas rodadas não passam as duas. */
async function virar(tenantId: string, de: ConexaoDaLoja["status"], para: ConexaoDaLoja["status"]): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from(TABELA).update({ status: para }).eq("tenant_id", tenantId).eq("status", de).select("tenant_id");
  if (error) throw falha(TABELA, error);
  return (data ?? []).length > 0;
}

export async function marcarCaida(tenantId: string): Promise<void> {
  if (!(await virar(tenantId, "ativa", "reautorizar"))) return;
  const { error } = await getSupabaseAdmin().from("notifications").insert({ tenant_id: tenantId, ...AVISO });
  if (error) throw falha("notifications", error);
}

export async function marcarSadia(tenantId: string): Promise<void> {
  if (await virar(tenantId, "reautorizar", "ativa")) await apagarAvisoDaMeta(tenantId);
}

/** As lojas com a Jornada ligada, a Meta liberada e conectada. */
export async function lojasParaLerMeta(): Promise<string[]> {
  const lojas: string[] = [];
  for (const lote of emLotes(await lojasComJornada())) {
    const liberadas = await getSupabaseAdmin().from("tenant_settings").select("tenant_id").eq("meta_ads_enabled", true).in("tenant_id", lote);
    if (liberadas.error) throw falha("tenant_settings", liberadas.error);
    const ids = ((liberadas.data ?? []) as { tenant_id: string }[]).map((l) => l.tenant_id);
    if (!ids.length) continue;
    const { data, error } = await getSupabaseAdmin().from(TABELA).select("tenant_id").in("tenant_id", ids);
    if (error) throw falha(TABELA, error);
    lojas.push(...((data ?? []) as { tenant_id: string }[]).map((l) => l.tenant_id));
  }
  return lojas;
}

/** Soma da conta e imposto, só na conta desta loja. Falso = a loja não tem essa conta. */
export async function mudarContaDaMeta(tenantId: string, contaId: string, muda: { included?: boolean; tax_pct?: number | null }): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("ad_accounts")
    .update(muda)
    .eq("tenant_id", tenantId)
    .eq("platform", "meta")
    .eq("account_id", contaId)
    .select("account_id");
  if (error) throw falha("ad_accounts", error);
  return (data ?? []).length > 0;
}

async function paginas<T>(onde: string, ler: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { code?: string } | null }>): Promise<T[]> {
  const todas: T[] = [];
  for (;;) {
    const { data, error } = await ler(todas.length, todas.length + PAGINA - 1);
    if (error) throw falha(onde, error);
    const linhas = (data ?? []) as T[];
    todas.push(...linhas);
    if (linhas.length < PAGINA) return todas;
  }
}

export type CampanhaDaMeta = { nome: string; sete: number; trinta: number };

/** Gasto lido por campanha nos últimos 7 e 30 dias, com o imposto confirmado: é o que se confere no Gerenciador. */
export async function campanhasDaMeta(tenantId: string, hoje: string): Promise<CampanhaDaMeta[]> {
  const somas = new Map<string, CampanhaDaMeta>();
  for (const [campo, dias] of [["sete", 7], ["trinta", 30]] as const) {
    const linhas = await paginas<{ campaign_id: string; campaign: string; cost: number | string }>("journey_spend", (de, ate) =>
      getSupabaseAdmin()
        .rpc("journey_spend", { p_tenant: tenantId, p_de: somarDias(hoje, 1 - dias), p_ate: hoje })
        .eq("platform", "meta")
        .order("campaign_id")
        .order("adset_id")
        .order("ad_id")
        .range(de, ate),
    );
    for (const l of linhas) {
      const s = somas.get(l.campaign_id) ?? { nome: l.campaign, sete: 0, trinta: 0 };
      s[campo] += Number(l.cost);
      somas.set(l.campaign_id, s);
    }
  }
  const centavos = (v: number) => Math.round(v * 100) / 100;
  return [...somas.values()].map((c) => ({ ...c, sete: centavos(c.sete), trinta: centavos(c.trinta) })).sort((a, b) => b.trinta - a.trinta);
}

type CampanhaLida = { platform: string; chaves: string[]; picks: string[]; lido_de: string | null; lido_ate: string | null };
type Lancamento = { utm_campaign: string; starts_on: string; ends_on: string };
export type Trocado = { campanha: string; de: string; ate: string };

/** `journey_campaign_key` do banco: minúsculas, sem espaço nas pontas e com um só no meio. */
const chave = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Os dias de cada lançamento à mão que o automático substituiu (a mesma regra de `journey_spend`). */
export function lancamentosTrocados(
  campanhas: readonly CampanhaLida[],
  lancamentos: readonly Lancamento[],
  plataformas: readonly string[] = ["meta"],
): Trocado[] {
  const trocados: Trocado[] = [];
  for (const l of lancamentos) {
    const k = chave(l.utm_campaign);
    const apontadas = campanhas.filter((c) => c.picks.includes(k));
    const candidatas = apontadas.length ? apontadas : campanhas.filter((c) => c.chaves.includes(k));
    const trechos = candidatas.flatMap((c) => {
      if (!plataformas.includes(c.platform) || !c.lido_de || !c.lido_ate) return [];
      const de = c.lido_de > l.starts_on ? c.lido_de : l.starts_on;
      const ate = c.lido_ate < l.ends_on ? c.lido_ate : l.ends_on;
      return de <= ate ? [{ de, ate }] : [];
    });
    if (!trechos.length) continue;
    trocados.push({ campanha: l.utm_campaign, de: trechos.map((t) => t.de).sort()[0], ate: trechos.map((t) => t.ate).sort().at(-1)! });
  }
  return trocados;
}

export async function trocadosDaMeta(tenantId: string): Promise<Trocado[]> {
  const campanhas = await paginas<CampanhaLida>("journey_spend_campaigns", (de, ate) =>
    getSupabaseAdmin().rpc("journey_spend_campaigns", { p_tenant: tenantId }).order("platform").order("campaign_id").range(de, ate),
  );
  if (!campanhas.some((c) => c.platform === "meta")) return [];
  const lancamentos = await paginas<Lancamento>("ad_spend", (de, ate) =>
    getSupabaseAdmin().from("ad_spend").select("utm_campaign, starts_on, ends_on").eq("tenant_id", tenantId).order("id").range(de, ate),
  );
  return lancamentosTrocados(campanhas, lancamentos);
}
