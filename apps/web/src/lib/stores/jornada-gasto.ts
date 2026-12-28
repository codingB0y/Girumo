import "server-only";

import type { LinhaDeGasto } from "@/lib/jornada/gasto/casar";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { lojasComJornada } from "./jornada-fontes";

/**
 * O gasto por dia, as contas de anúncios e a palavra de cada clique. Service-role passa por cima do RLS (e essas tabelas
 * não têm policy): o `tenant_id` de toda consulta é a proteção real. Gasto é dado de caixa: a rota que chama confere
 * `ads:manage`. Erro do banco sobe só com o código.
 */

export type Plataforma = "google" | "meta";
export type PalavraDoClique = { palavra: string; campanhaId: string; conjuntoId: string; anuncioId: string };
export type ContaDeAnuncio = {
  plataforma: Plataforma;
  id: string;
  nome: string | null;
  moeda: string | null;
  fuso: string | null;
  /** Nulo = sem imposto. */
  impostoPct: number | null;
  status: "ativa" | "reautorizar" | "erro";
  ultimaLeitura: string | null;
  erro: string | null;
  /** Falso = a loja tirou a conta da soma (`incluirConta`). */
  incluida: boolean;
  /** `ad_accounts.counts`: o banco decide. */
  somaNoTotal: boolean;
  /** A frase da tela quando o gasto não entra na soma. */
  aviso: string | null;
};

const CONTAS = "ad_accounts";
const LOTE = 100;
/** O filtro vai na URL, e o gclid é comprido. */
const MAX_LETRAS = 10_000;
export const GCLID = /^[\w-]{1,500}$/;
const MAX_ERRO = 200;

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

export function emLotes(ids: readonly string[]): string[][] {
  const lotes: string[][] = [];
  let letras = 0;
  for (const id of ids) {
    const lote = lotes.at(-1);
    letras += id.length;
    if (lote && lote.length < LOTE && letras <= MAX_LETRAS) lote.push(id);
    else {
      lotes.push([id]);
      letras = id.length;
    }
  }
  return lotes;
}

/** Só os cliques que têm palavra. O gclid veio do navegador: fora do formato não entra na consulta. */
export async function palavrasDosCliques(tenantId: string, gclids: readonly string[]): Promise<Map<string, PalavraDoClique>> {
  const palavras = new Map<string, PalavraDoClique>();
  for (const lote of emLotes([...new Set(gclids)].filter((g) => GCLID.test(g)))) {
    const { data, error } = await getSupabaseAdmin()
      .from("google_click_keywords")
      .select("gclid, keyword, campaign_id, adset_id, ad_id")
      .eq("tenant_id", tenantId)
      .not("keyword", "is", null)
      .in("gclid", lote);
    if (error) throw falha("google_click_keywords", error);
    type Linha = { gclid: string; keyword: string; campaign_id: string | null; adset_id: string | null; ad_id: string | null };
    for (const l of (data ?? []) as Linha[]) {
      palavras.set(l.gclid, { palavra: l.keyword, campanhaId: l.campaign_id ?? "", conjuntoId: l.adset_id ?? "", anuncioId: l.ad_id ?? "" });
    }
  }
  return palavras;
}

async function unicaConta(tenantId: string, plataforma: Plataforma): Promise<string> {
  const { data, error } = await getSupabaseAdmin().from(CONTAS).select("account_id").eq("tenant_id", tenantId).eq("platform", plataforma).limit(2);
  if (error) throw falha(CONTAS, error);
  const contas = (data ?? []) as { account_id: string }[];
  if (contas.length !== 1) throw falha(CONTAS, {});
  return contas[0].account_id;
}

/**
 * A conta já tem de existir (`salvarConta`). Com `janela`, os dias dela são trocados inteiros, e lista vazia os limpa.
 * Sem ela, só grava por cima do que veio, na única conta da loja na plataforma; com nenhuma ou mais de uma, lança.
 */
export async function gravarGasto(
  tenantId: string,
  plataforma: Plataforma,
  dias: LinhaDeGasto[],
  /** `de` e `ate` nulos: grava por cima do que veio, na conta dada, sem apagar nada. */
  janela?: { contaId: string; de: string | null; ate: string | null },
): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("journey_spend_save", {
    p_tenant: tenantId,
    p_platform: plataforma,
    p_account: janela?.contaId ?? (await unicaConta(tenantId, plataforma)),
    p_de: janela?.de ?? null,
    p_ate: janela?.ate ?? null,
    p_linhas: dias.map(({ perdidoPorVerba, ...l }) => ({ ...l, perdido: perdidoPorVerba })),
  });
  if (error) throw falha("journey_spend_save", error);
}

/** Falso = o banco ainda sem a coluna (o app sobe antes da migração): o que se ler agora perde as conversas. */
export async function bancoGuardaConversas(tenantId: string): Promise<boolean> {
  const dia = "2000-01-01";
  const { error } = await getSupabaseAdmin().rpc("journey_spend_conversations", { p_tenant: tenantId, p_de: dia, p_ate: dia });
  return !error;
}

/**
 * Cria ou atualiza a conta e a volta para `ativa`. O imposto é da loja: não vai aqui, e o upsert o mantém. Moeda ou fuso
 * que não veio também não vai: apagaria o que se sabe, e a conta sairia da soma.
 */
export async function salvarConta(
  tenantId: string,
  plataforma: Plataforma,
  c: { id: string; nome: string | null; moeda: string | null; fuso: string | null },
): Promise<void> {
  const { error } = await getSupabaseAdmin().from(CONTAS).upsert(
    {
      tenant_id: tenantId, platform: plataforma, account_id: c.id, account_name: c.nome,
      ...(c.moeda === null ? {} : { currency: c.moeda }), ...(c.fuso === null ? {} : { timezone: c.fuso }),
      status: "ativa", last_error: null,
    },
    { onConflict: "tenant_id,platform,account_id" },
  );
  if (error) throw falha(CONTAS, error);
}

async function mudarConta(tenantId: string, plataforma: Plataforma, contaId: string | null, muda: Record<string, unknown>): Promise<void> {
  const todas = getSupabaseAdmin().from(CONTAS).update(muda).eq("tenant_id", tenantId).eq("platform", plataforma);
  const { error } = await (contaId === null ? todas : todas.eq("account_id", contaId));
  if (error) throw falha(CONTAS, error);
}

/** `contaId` nulo = todas da plataforma. `erro` a loja lê: texto fixo, nunca a mensagem da plataforma. */
export async function marcarConta(
  tenantId: string,
  plataforma: Plataforma,
  contaId: string | null,
  m: { status: ContaDeAnuncio["status"]; erro: string | null },
): Promise<void> {
  await mudarConta(tenantId, plataforma, contaId, { status: m.status, last_error: m.erro?.slice(0, MAX_ERRO) ?? null });
}

export async function marcarLeitura(tenantId: string, plataforma: Plataforma, contaId: string, quando: Date): Promise<void> {
  await mudarConta(tenantId, plataforma, contaId, { last_sync_at: quando.toISOString() });
}

/** A loja tira da soma a conta escolhida por engano, ou a põe de volta. O gasto fica guardado. */
export async function incluirConta(tenantId: string, plataforma: Plataforma, contaId: string, incluida: boolean): Promise<void> {
  await mudarConta(tenantId, plataforma, contaId, { included: incluida });
}

/** Liga à mão um nome do link a uma campanha; ele sai das outras da loja. `campanha` nula desfaz. */
export async function apontarNome(tenantId: string, nome: string, campanha: { plataforma: Plataforma; id: string } | null): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("journey_spend_pick", {
    p_tenant: tenantId, p_platform: campanha?.plataforma ?? null, p_id: campanha?.id ?? null, p_name: nome,
  });
  if (error) throw falha("journey_spend_pick", error);
}

/**
 * Liga à campanha do Google o texto de link que só os cliques dela trazem. Devolve quantas campanhas mudaram. O que a loja
 * apontou à mão fica.
 */
export async function aprenderNomes(tenantId: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("journey_click_names", { p_tenant: tenantId });
  if (error) throw falha("journey_click_names", error);
  return Number(data);
}

function avisoDaConta(l: { counts: boolean; included: boolean; currency: string | null; timezone: string | null }): string | null {
  if (l.counts) return null;
  if (!l.included) return "Esta conta está fora da soma. O gasto dela fica guardado.";
  const onde =
    !l.currency || !l.timezone ? "sem moeda ou sem fuso" : l.currency !== "BRL" ? `em ${l.currency}` : `no fuso ${l.timezone}`;
  return `Esta conta está ${onde}. O gasto dela fica guardado e não entra na soma.`;
}

/** Para as telas do gasto. Quem chama confere `ads:manage`. */
export async function contasDeAnuncio(tenantId: string): Promise<ContaDeAnuncio[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(CONTAS)
    .select("platform, account_id, account_name, currency, timezone, tax_pct, included, counts, status, last_sync_at, last_error")
    .eq("tenant_id", tenantId)
    .order("platform")
    .order("account_id");
  if (error) throw falha(CONTAS, error);
  type Linha = {
    platform: Plataforma; account_id: string; account_name: string | null; currency: string | null; timezone: string | null;
    tax_pct: number | string | null; included: boolean; counts: boolean; status: ContaDeAnuncio["status"]; last_sync_at: string | null; last_error: string | null;
  };
  return ((data ?? []) as Linha[]).map((l) => {
    return {
      plataforma: l.platform, id: l.account_id, nome: l.account_name, moeda: l.currency, fuso: l.timezone, impostoPct: l.tax_pct === null ? null : Number(l.tax_pct),
      status: l.status, ultimaLeitura: l.last_sync_at, erro: l.last_error, incluida: l.included,
      somaNoTotal: l.counts, aviso: avisoDaConta(l),
    };
  });
}

/** As lojas com a Jornada ligada e a conta do Google Ads escolhida. */
export async function lojasParaLerGasto(): Promise<string[]> {
  const lojas: string[] = [];
  for (const lote of emLotes(await lojasComJornada())) {
    const { data, error } = await getSupabaseAdmin().from("googleads_connections").select("tenant_id").not("customer_id", "is", null).in("tenant_id", lote);
    if (error) throw falha("googleads_connections", error);
    lojas.push(...((data ?? []) as { tenant_id: string }[]).map((l) => l.tenant_id));
  }
  return lojas;
}
