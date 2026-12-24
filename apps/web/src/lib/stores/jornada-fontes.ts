import "server-only";

import { randomUUID } from "node:crypto";

import type { FimDaTarefa, FonteAberta } from "@/lib/jornada/vendas/rodada";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * `journey_sources`: onde cada tarefa do cron parou em cada loja, e a trava dela. Service-role passa por cima do RLS: o
 * `.eq("tenant_id")` é a proteção real. Erro do banco sobe só com o código: a mensagem pode trazer a linha inteira.
 *
 * A trava mora em `state` (`trava`, `trava_ate`). `trava` nunca é apagada, só trocada: quem lê e depois grava "se ainda
 * for esta" sabe que ninguém mexeu na linha no meio.
 */

const TABELA = "journey_sources";
/** Mais que os 300 s da rota: a rodada que morreu solta a trava sozinha. */
const TRAVA_MS = 6 * 60_000;
const PAGINA = 1000;
const MAX_ERRO = 500;

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

/** Uma consulta para todas: a loja desligada não custa nem uma leitura. A encerrada (suspensa ou cancelada) fica de fora, mesmo com a Jornada ligada. */
export async function lojasComJornada(): Promise<string[]> {
  const lojas: string[] = [];
  for (let lidas = 0; ; ) {
    const { data, error } = await getSupabaseAdmin()
      .from("tenant_settings")
      .select("tenant_id, organizations(status)")
      .eq("journey_enabled", true)
      .order("tenant_id")
      .range(lidas, lidas + PAGINA - 1);
    if (error) throw falha("tenant_settings", error);
    const linhas = (data ?? []) as unknown as { tenant_id: string; organizations?: { status: string | null } | null }[];
    lidas += linhas.length;
    lojas.push(...linhas.filter((l) => (l.organizations?.status ?? "active") === "active").map((l) => l.tenant_id));
    if (linhas.length < PAGINA) return lojas;
  }
}

type Linha = { cursor: string | null; state: Record<string, unknown> };

async function lerLinha(tenantId: string, fonte: string): Promise<Linha | null> {
  const { data, error } = await getSupabaseAdmin().from(TABELA).select("cursor, state").eq("tenant_id", tenantId).eq("source", fonte).limit(1);
  if (error) throw falha(TABELA, error);
  return (data as Linha[] | null)?.[0] ?? null;
}

async function criarLinha(tenantId: string, fonte: string): Promise<Linha | null> {
  const { error } = await getSupabaseAdmin()
    .from(TABELA)
    .upsert({ tenant_id: tenantId, source: fonte }, { onConflict: "tenant_id,source", ignoreDuplicates: true });
  if (error) throw falha(TABELA, error);
  return lerLinha(tenantId, fonte);
}

const ateQuando = () => new Date(Date.now() + TRAVA_MS).toISOString();

/** `null` = outra rodada está com ela. */
export async function abrirFonte(tenantId: string, fonte: string, agora: Date = new Date()): Promise<FonteAberta | null> {
  const linha = (await lerLinha(tenantId, fonte)) ?? (await criarLinha(tenantId, fonte));
  if (!linha) return null;
  const { trava: anterior, trava_ate: ate, ...estado } = linha.state;
  if (typeof ate === "string" && Date.parse(ate) > agora.getTime()) return null;
  const trava = randomUUID();
  const nova = { ...estado, trava, trava_ate: new Date(agora.getTime() + TRAVA_MS).toISOString() };
  const muda = getSupabaseAdmin().from(TABELA).update({ state: nova }).eq("tenant_id", tenantId).eq("source", fonte);
  const { data, error } = await (typeof anterior === "string" ? muda.eq("state->>trava", anterior) : muda.is("state->>trava", null)).select("source");
  if (error) throw falha(TABELA, error);
  return (data ?? []).length === 1 ? { tenantId, fonte, trava, cursor: linha.cursor, estado } : null;
}

/** Lança se a trava já é de outra rodada: gravar por cima voltaria o cursor dela. */
export async function avancarFonte(f: FonteAberta, cursor: string | null, estado: Record<string, unknown>): Promise<void> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({ cursor, state: { ...estado, trava: f.trava, trava_ate: ateQuando() } })
    .eq("tenant_id", f.tenantId)
    .eq("source", f.fonte)
    .eq("state->>trava", f.trava)
    .select("source");
  if (error) throw falha(TABELA, error);
  if ((data ?? []).length !== 1) throw new Error(`${TABELA}: trava perdida`);
}

/** Solta a trava e deixa a saúde da tarefa. `last_signal_at` = a última vez que a fonte trouxe alguma coisa. */
export async function fecharFonte(f: FonteAberta, fim: FimDaTarefa, agora: Date = new Date()): Promise<void> {
  const em = agora.toISOString();
  const { error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({
      state: { ...f.estado, trava: f.trava },
      last_error: fim.aviso?.slice(0, MAX_ERRO) ?? null,
      ...(fim.ok ? { last_ok_at: em } : {}),
      ...(fim.feitas > 0 ? { last_signal_at: em } : {}),
    })
    .eq("tenant_id", f.tenantId)
    .eq("source", f.fonte)
    .eq("state->>trava", f.trava);
  if (error) throw falha(TABELA, error);
}

/** Zeros também quando outra faxina está no ar. */
export async function limparJornada(diasDoEvento: number, diasDaVisita: number, limite: number): Promise<Record<string, number>> {
  const { data, error } = await getSupabaseAdmin().rpc("journey_clean", {
    p_dias_evento: diasDoEvento,
    p_dias_visita: diasDaVisita,
    p_limite: limite,
  });
  if (error) throw falha("journey_clean", error);
  return (data as Record<string, number> | null) ?? {};
}
