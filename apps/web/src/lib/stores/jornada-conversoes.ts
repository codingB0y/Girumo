import "server-only";

import { lerConversoes, type Conversoes } from "@/lib/jornada/conversoes/config";
import type { Evento, MotivoDePular, Plataforma } from "@/lib/jornada/conversoes/decidir";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * A fila de conversões (`conversion_outbox`) e a escolha da loja (`journey_sites.conversions`). Service-role passa por cima
 * do RLS: o `tenant_id` de cada consulta é a proteção real. Erro do banco sobe só com o código.
 */

const FILA = "conversion_outbox";
const CACHE_MS = 5 * 60_000;
const MAX_NO_CACHE = 1000;

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

// --- A escolha da loja --------------------------------------------------------------------------

/** Fora das `COLUNAS` de `jornada-sites.ts` de propósito: aquela leitura é a do coletor, e o deploy corre junto com a migração. */
export async function conversoesDaLoja(tenantId: string): Promise<Conversoes | null> {
  const { data, error } = await getSupabaseAdmin().from("journey_sites").select("conversions").eq("tenant_id", tenantId).limit(1);
  // No merge o deploy pode chegar antes da migração: coluna que ainda não existe é loja desligada.
  if (error?.code === "42703") return null;
  if (error) throw falha("journey_sites", error);
  return lerConversoes((data as { conversions: unknown }[] | null)?.[0]?.conversions);
}

const cache = new Map<string, { ate: number; valor: Conversoes | null }>();
/** A do caminho vivo: até 5 min atrasada. */
export async function conversoesNoCache(tenantId: string): Promise<Conversoes | null> {
  const guardado = cache.get(tenantId);
  if (guardado && guardado.ate > Date.now()) return guardado.valor;
  const valor = await conversoesDaLoja(tenantId);
  if (!cache.has(tenantId) && cache.size >= MAX_NO_CACHE) cache.delete(cache.keys().next().value as string);
  cache.set(tenantId, { ate: Date.now() + CACHE_MS, valor });
  return valor;
}

/** Linha à parte da de `conversoes` em `journey_sources`: aquela é da rodada, com trava, e quem grava por cima a perde. */
const ESCOLHA = "conversoes_escolha";

/** A última escolha da loja, e quando a fez: quem desliga antes da primeira rodada não deixa outra marca. */
export async function ultimaEscolha(tenantId: string): Promise<{ conversoes: unknown; em: string } | null> {
  const { data, error } = await getSupabaseAdmin().from("journey_sources").select("state").eq("tenant_id", tenantId).eq("source", ESCOLHA).limit(1);
  if (error) throw falha("journey_sources", error);
  const estado = (data as { state: { conversoes?: unknown; em?: unknown } }[] | null)?.[0]?.state;
  return estado && typeof estado.em === "string" ? { conversoes: estado.conversoes, em: estado.em } : null;
}

/** Quem chama já conferiu cada id contra o que a loja conectou. A linha de `journey_sites` já existe. */
export async function salvarConversoes(tenantId: string, conversoes: Conversoes | null): Promise<void> {
  // Antes de ligar: a partir daí uma venda já pode entrar na fila, e a loja desligar em seguida.
  if (conversoes) {
    const { error: erro } = await getSupabaseAdmin().from("journey_sources")
      .upsert({ tenant_id: tenantId, source: ESCOLHA, state: { conversoes, em: new Date().toISOString() } }, { onConflict: "tenant_id,source" });
    if (erro) throw falha("journey_sources", erro);
  }
  const { error } = await getSupabaseAdmin()
    .from("journey_sites")
    .update({ conversions: conversoes, updated_at: new Date().toISOString() })
    .eq("tenant_id", tenantId);
  if (error) throw falha("journey_sites", error);
  cache.delete(tenantId);
}

/** Sem Bling conectado, a venda da Yampi vai à Meta por aqui. O Bling à espera de reconectar ainda vai mandar a dele. */
export async function lojaSemBling(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from("bling_connections").select("status").eq("tenant_id", tenantId).neq("status", "desconectada").limit(1);
  if (error) throw falha("bling_connections", error);
  return (data ?? []).length === 0;
}

/** A loja vende pela Yampi, ou vendia há menos de 7 dias: o pedido que chega pelo Bling pode ser um de lá. */
export async function lojaComYampi(tenantId: string): Promise<boolean> {
  const db = getSupabaseAdmin();
  const { data, error } = await db.from("yampi_connections").select("status").eq("tenant_id", tenantId).neq("status", "desconectada").limit(1);
  if (error) throw falha("yampi_connections", error);
  if ((data ?? []).length > 0) return true;
  const desde = new Date(Date.now() - 7 * 24 * 3_600_000).toISOString();
  const vendas = await db.from("journey_sales").select("id").eq("tenant_id", tenantId).not("yampi_order_id", "is", null).gt("sold_at", desde).limit(1);
  if (vendas.error) throw falha("journey_sales", vendas.error);
  return (vendas.data ?? []).length > 0;
}

// --- A fila -------------------------------------------------------------------------------------

export type LinhaDaFila = {
  id: string;
  evento: Evento;
  plataforma: Plataforma;
  chave: string;
  destino: string | null;
  pessoaId: string | null;
  vendaId: string | null;
  cadastroId: string | null;
  em: Date;
  /** Quando entrou na fila. O pedido visto no dia seguinte entra com a hora de ontem em `em`. */
  criadaEm: Date;
  valor: number | null;
  motivo: string | null;
  tentativas: number;
  enviadaEm: string | null;
  /** Quem está com ela. */
  posse: string;
};
type Linha = {
  id: string; event: Evento; platform: Plataforma; event_key: string; dest_ref: string | null; person_id: string | null; sale_id: string | null;
  capture_id: string | null; occurred_at: string; created_at: string; value: number | string | null; reason: string | null; attempts: number; sent_at: string | null; claim: string;
};
const ler = (l: Linha): LinhaDaFila => ({
  id: l.id, evento: l.event, plataforma: l.platform, chave: l.event_key, destino: l.dest_ref, pessoaId: l.person_id, vendaId: l.sale_id,
  cadastroId: l.capture_id, em: new Date(l.occurred_at), criadaEm: new Date(l.created_at), valor: l.value === null ? null : Number(l.value), motivo: l.reason, tentativas: l.attempts,
  enviadaEm: l.sent_at, posse: l.claim,
});

export type ParaEnfileirar = {
  evento: Evento; plataforma: Plataforma; chave: string; em: Date; destino?: string | null; pessoaId?: string | null; visitaId?: string | null;
  vendaId?: string | null; cadastroId?: string | null; valor?: number | null;
  /** Já saiu por outro caminho: entra só para não sair de novo. */
  jaEnviada?: boolean;
};

/** Devolve os ids que entraram; o que já estava lá não entra de novo. */
export async function enfileirar(tenantId: string, linhas: readonly ParaEnfileirar[]): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().rpc("conversion_enqueue", {
    p_tenant: tenantId,
    p_linhas: linhas.map((l) => ({
      event: l.evento, platform: l.plataforma, event_key: l.chave, occurred_at: l.em.toISOString(), dest_ref: l.destino ?? null, person_id: l.pessoaId ?? null,
      visit_id: l.visitaId ?? null, sale_id: l.vendaId ?? null, capture_id: l.cadastroId ?? null, value: l.valor ?? null, status: l.jaEnviada ? "enviado" : "pendente",
    })),
  });
  if (error) throw falha("conversion_enqueue", error);
  return (data as string[] | null) ?? [];
}

/** Algo na fila ainda vai ser olhado? É o que segura a rodada de uma loja que desligou o envio. */
export async function restaNaFila(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from(FILA).select("id").eq("tenant_id", tenantId).not("next_at", "is", null).limit(1);
  if (error?.code === "42P01") return false;
  if (error) throw falha(FILA, error);
  return (data ?? []).length > 0;
}

/** Os eventos deste pedido do Bling que já são da fila, com a chave dele ou com a da venda (a que saiu pela Yampi). */
export async function eventosDoPedidoNaFila(tenantId: string, pedidoId: number): Promise<Set<"pedido" | "venda">> {
  const db = getSupabaseAdmin();
  const daMeta = () => db.from(FILA).select("event").eq("tenant_id", tenantId).eq("platform", "meta").in("event", ["pedido", "venda"]);
  const [porChave, vendaId] = await Promise.all([daMeta().in("event_key", [`bling-ic-${pedidoId}`, `bling-${pedidoId}`]), vendaDoPedido(tenantId, pedidoId)]);
  if (porChave.error) throw falha(FILA, porChave.error);
  const porVenda = vendaId ? await daMeta().eq("sale_id", vendaId) : null;
  if (porVenda?.error) throw falha(FILA, porVenda.error);
  return new Set([...(porChave.data ?? []), ...(porVenda?.data ?? [])].map((l) => l.event as "pedido" | "venda"));
}

/** A venda da Jornada deste pedido do Bling; `null` = ela ainda não a gravou. */
export async function vendaDoPedido(tenantId: string, pedidoId: number): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from("journey_sales").select("id").eq("tenant_id", tenantId).eq("bling_order_id", pedidoId).limit(1);
  if (error) throw falha("journey_sales", error);
  return (data as { id: string }[] | null)?.[0]?.id ?? null;
}

/**
 * A fila mandou à Meta, há menos de 7 dias, uma compra que só tinha a Yampi? Então o pedido que chega pelo Bling pode ser ela, e
 * só a fila sabe esperar o par.
 */
export async function saiuCompraDaYampi(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from(FILA).select("id").eq("tenant_id", tenantId).eq("platform", "meta").eq("event", "venda")
    .like("event_key", "yampi-%").gt("occurred_at", new Date(Date.now() - 7 * 24 * 3_600_000).toISOString()).limit(1);
  if (error) throw falha(FILA, error);
  return (data ?? []).length > 0;
}

/** O que a fila fez, escrito onde a loja já olha: a situação do pedido no cartão do Bling e o carimbo da conversa. */
export async function espelhar(tenantId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("conversion_mirror", { p_tenant: tenantId });
  // O deploy pode chegar antes da migração.
  if (error && error.code !== "PGRST202") throw falha("conversion_mirror", error);
}

/** Contato bom e venda paga que ainda não estão na fila. Com `pessoaId`, só o contato bom dela. */
export async function colher(
  tenantId: string, p: { desde: Date; plataformas: readonly Plataforma[]; semBling: boolean; pessoaId: string | null; limite: number },
): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().rpc("conversion_collect", {
    p_tenant: tenantId, p_desde: p.desde.toISOString(), p_plataformas: p.plataformas, p_sem_bling: p.semBling, p_pessoa: p.pessoaId, p_limite: p.limite,
  });
  if (error) throw falha("conversion_collect", error);
  return (data as string[] | null) ?? [];
}

/** Um lote na vez, por 10 minutos: outra rodada não pega as mesmas. `ids` = só estas. */
export async function pegar(tenantId: string, plataformas: readonly Plataforma[], limite: number, ids: readonly string[] | null): Promise<LinhaDaFila[]> {
  const { data, error } = await getSupabaseAdmin().rpc("conversion_claim", { p_tenant: tenantId, p_plataformas: plataformas, p_limite: limite, p_ids: ids });
  if (error) throw falha("conversion_claim", error);
  return ((data ?? []) as Linha[]).map(ler);
}

export type ResultadoDaLinha = {
  id: string;
  status: "pendente" | "enviado" | "pulado" | "falhou";
  reason: MotivoDePular | "cancelada" | null;
  attempts: number;
  next_at: string | null;
  sent_at?: string;
  value?: number;
  dest_ref?: string;
  /** Só código: a mensagem da plataforma pode repetir o que foi mandado. */
  last_error?: string | null;
  request_id?: string | null;
  request_index?: number | null;
};

/** Quem perdeu a posse não grava. Devolve quantas gravou. */
export async function gravarResultados(tenantId: string, posse: string, linhas: readonly ResultadoDaLinha[]): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("conversion_save", { p_tenant: tenantId, p_claim: posse, p_linhas: linhas });
  if (error) throw falha("conversion_save", error);
  return Number(data ?? 0);
}

// --- O resultado que o Google dá depois ---------------------------------------------------------

export type LinhaParaConferir = {
  id: string; destino: string | null; pedido: string; indice: number | null; motivo: string | null; tentativas: number; enviadaEm: string;
};

export async function paraConferir(tenantId: string, antesDe: Date, limite: number): Promise<LinhaParaConferir[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(FILA)
    .select("id, dest_ref, request_id, request_index, reason, attempts, sent_at")
    .eq("tenant_id", tenantId)
    .not("request_id", "is", null)
    .lt("sent_at", antesDe.toISOString())
    .order("sent_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(limite);
  if (error) throw falha(FILA, error);
  type L = { id: string; dest_ref: string | null; request_id: string; request_index: number | null; reason: string | null; attempts: number; sent_at: string };
  return ((data ?? []) as L[]).map((l) => ({
    id: l.id, destino: l.dest_ref, pedido: l.request_id, indice: l.request_index, motivo: l.reason, tentativas: l.attempts, enviadaEm: l.sent_at,
  }));
}

/** `muda` nulo = conferida e certa. Só mexe na linha que ainda espera por este pedido. */
export async function gravarConferencia(
  tenantId: string, pedido: string, ids: readonly string[], muda: {
    status: "falhou" | "pendente" | "pulado"; erro: string; motivo?: MotivoDePular; tentativas?: number; proxima?: Date;
    /** O Google não contou: deixa de valer como enviada. */
    naoSaiu?: boolean;
  } | null,
): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await getSupabaseAdmin()
    .from(FILA)
    .update({
      request_id: null, request_index: null, updated_at: new Date().toISOString(),
      ...(muda ? { status: muda.status, last_error: muda.erro, next_at: muda.proxima?.toISOString() ?? null } : {}),
      ...(muda?.motivo ? { reason: muda.motivo } : {}),
      ...(muda?.naoSaiu ? { sent_at: null } : {}),
      ...(muda?.tentativas === undefined ? {} : { attempts: muda.tentativas }),
    })
    .eq("tenant_id", tenantId)
    .eq("request_id", pedido)
    .in("id", ids as string[]);
  if (error) throw falha(FILA, error);
}

// --- O sino -------------------------------------------------------------------------------------

const AVISO: Record<Plataforma, { title: string; body: string; href: string }> = {
  meta: {
    title: "A Meta recusou o código de acesso do pixel",
    body: "As conversões da loja estão paradas. Gere um código novo na Meta e cole na campanha do pixel, na aba Integrações: o que tiver até 7 dias sai sozinho.",
    href: "/painel/campanhas#conversoes-meta",
  },
  google: {
    title: "O Google precisa ser conectado de novo",
    body: "As conversões da loja estão paradas. Conecte o Google Ads de novo em Chat do site: o que tiver até 7 dias sai sozinho.",
    href: "/painel/chat-do-site#conversoes-google",
  },
};

/** A própria linha diz que já foi avisado: aberta, não se repete. */
export async function avisarCredencial(tenantId: string, plataforma: Plataforma): Promise<void> {
  const aviso = AVISO[plataforma];
  const db = getSupabaseAdmin();
  const { data, error } = await db.from("notifications").select("id").eq("tenant_id", tenantId).eq("href", aviso.href).limit(1);
  if (error) throw falha("notifications", error);
  if ((data ?? []).length > 0) return;
  const { error: erro } = await db.from("notifications").insert({ tenant_id: tenantId, type: "warning", ...aviso });
  if (erro) throw falha("notifications", erro);
}

export async function apagarAvisoDaCredencial(tenantId: string, plataforma: Plataforma): Promise<void> {
  const { error } = await getSupabaseAdmin().from("notifications").delete().eq("tenant_id", tenantId).eq("href", AVISO[plataforma].href);
  if (error) throw falha("notifications", error);
}
