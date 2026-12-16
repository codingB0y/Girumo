// apps/web/src/lib/stores/chat-conversas.ts
import "server-only";

import {
  desdeDoPeriodo,
  limiteDeLargou,
  LOTES_POR_PAGINA,
  pedidoDoCadastro,
  POR_PAGINA,
  SITUACOES_DO_FILTRO,
  type AnuncioDaVisita,
  type CadastroDaConversa,
  type ContadoresDasConversas,
  type ConversaLida,
  type CursorDasConversas,
  type FiltroDasConversas,
  type HistoricoDosLeads,
  type OpcoesDasConversas,
  type SessaoLida,
  type SituacaoDoFiltro,
} from "@/lib/chat/conversas";
import type { NumerosDoChat } from "@/lib/chat/painel";
import { PLANILHA_MAX } from "@/lib/chat/planilha";
import type { CadastroDaChave, LeadLido, PedidoLido } from "@/lib/integracoes/situacao-do-cadastro";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { variantesDoTelefone } from "@/lib/vendas/telefone";

/**
 * Leituras da aba Conversas e dos números da lista (PR 10). Toda consulta leva `.eq("tenant_id", …)`: o
 * service-role passa por cima do RLS. `chat_sessions` sempre com `tenant_id` e `flow_id` (índices
 * `chat_sessions_flow_created_idx` e `chat_sessions_flow_status_idx` do PR 1). O telefone vem de
 * `site_captures` pelo `capture_id`, também com `tenant_id`, e só de sessão `qualificado`.
 */

const SESSOES = "chat_sessions";
const CADASTROS = "site_captures";
const COLUNAS_DA_SESSAO =
  "id, flow_version, status, answers, filled, label, reason, fields, utm_source, utm_medium, utm_campaign, utm_term, utm_content, entry_url, page_url, referrer, fbclid, gclid, fbc, capture_id, created_at, updated_at, ended_at, pixel_fired_at, lead_capi_at, whatsapp_clicked_at, gads_sent_at";
const COLUNAS_DO_CADASTRO = "id, whatsapp, phone_key, created_at";
const COLUNAS_DO_PEDIDO = "id, phone, lead_id, value, created_at";
/** Teto do PostgREST: as opções dos filtros saem das 1.000 conversas mais novas do período. */
const OPCOES_MAX = 1000;

type Db = ReturnType<typeof getSupabaseAdmin>;
type Resultado = { data: unknown; error: { message: string } | null };

async function linhas<T>(consulta: PromiseLike<Resultado> | null): Promise<T[]> {
  if (!consulta) return [];
  const { data, error } = await consulta;
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

/** HEAD não tem corpo: erro chega sem mensagem, e contagem ausente é erro, nunca zero. */
async function contagem(consulta: Consulta): Promise<number> {
  const r = await consulta;
  if (r.error) throw new Error(r.error.message || `HTTP ${r.status}`);
  if (r.count === null || !Number.isInteger(r.count)) throw new Error(`HTTP ${r.status} sem contagem`);
  return r.count;
}

function sessoesDoChat(db: Db, colunas: string, tenantId: string, flowId: string, desde: string, contar = false) {
  return db
    .from(SESSOES)
    .select(colunas, contar ? { count: "exact", head: true } : undefined)
    .eq("tenant_id", tenantId)
    .eq("flow_id", flowId)
    .gte("created_at", desde);
}
type Consulta = ReturnType<typeof sessoesDoChat>;

/** UTM nula casa com `is null`; o resto, igual ao que está na sessão. */
function comAnuncio(q: Consulta, a: AnuncioDaVisita | null): Consulta {
  if (!a) return q;
  const pares: [string, string | null][] = [
    ["utm_campaign", a.campanha],
    ["utm_term", a.conjunto],
    ["utm_content", a.anuncio],
  ];
  for (const [coluna, valor] of pares) q = valor === null ? q.is(coluna, null) : q.eq(coluna, valor);
  return q;
}

function comSituacao(q: Consulta, s: SituacaoDoFiltro, agora: Date): Consulta {
  if (s === "largou") return q.eq("status", "aberta").lt("updated_at", limiteDeLargou(agora));
  return q.eq("status", s);
}

/** Uma leva de sessões na ordem da lista (`created_at desc, id desc`), depois do cursor. */
async function lerLote(
  db: Db,
  tenantId: string,
  flowId: string,
  f: FiltroDasConversas,
  desde: string,
  agora: Date,
): Promise<SessaoLida[]> {
  let q = comSituacao(comAnuncio(sessoesDoChat(db, COLUNAS_DA_SESSAO, tenantId, flowId, desde), f.anuncio), f.situacao, agora);
  if (f.situacao === "qualificado" && f.etiqueta !== null) q = q.eq("label", f.etiqueta);
  if (f.cursor) {
    // Valores entre aspas: o instante tem `:` e `+`. `lerFiltroDasConversas` já conferiu o formato dos dois.
    q = q.or(`created_at.lt."${f.cursor.em}",and(created_at.eq."${f.cursor.em}",id.lt.${f.cursor.id})`);
  }
  return linhas<SessaoLida>(q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(POR_PAGINA));
}

/**
 * O histórico de compra dos cadastros, numa leva para todos (o molde de `lib/stores/painel-do-site.ts`):
 * cadastros da mesma chave (disputam o crédito), leads e pedidos por igualdade de telefone (com/sem 55, com/sem
 * o 9: `variantesDoTelefone`; o PostgREST não filtra por `phone_key(phone)`), e pedidos sem telefone pelo lead.
 */
async function historicoDosCadastros(db: Db, tenantId: string, cadastros: CadastroDaConversa[]): Promise<HistoricoDosLeads> {
  const chaves = [...new Set(cadastros.flatMap((c) => (c.phone_key ? [c.phone_key] : [])))];
  const telefones = [...new Set(cadastros.flatMap((c) => variantesDoTelefone(c.whatsapp) ?? []))];
  if (chaves.length === 0 || telefones.length === 0) return { daChave: [], leads: [], pedidos: [] };
  const [daChave, leads] = await Promise.all([
    linhas<CadastroDaChave>(db.from(CADASTROS).select("id, phone_key, created_at").eq("tenant_id", tenantId).in("phone_key", chaves)),
    linhas<LeadLido>(db.from("leads").select("id, phone, entered_at").eq("tenant_id", tenantId).in("phone", telefones)),
  ]);
  const leadIds = leads.map((l) => l.id);
  const [porTelefone, porLead] = await Promise.all([
    linhas<PedidoLido>(db.from("orders").select(COLUNAS_DO_PEDIDO).eq("tenant_id", tenantId).in("phone", telefones)),
    linhas<PedidoLido>(
      leadIds.length > 0 ? db.from("orders").select(COLUNAS_DO_PEDIDO).eq("tenant_id", tenantId).in("lead_id", leadIds) : null,
    ),
  ]);
  const pedidos = [...new Map([...porTelefone, ...porLead].map((p) => [p.id, p])).values()];
  return { daChave, leads, pedidos };
}

/** Junta cadastro e pedido às sessões qualificadas da leva. As outras saem com os dois nulos. */
async function comCadastroEPedido(db: Db, tenantId: string, sessoes: SessaoLida[]): Promise<ConversaLida[]> {
  const ids = [...new Set(sessoes.flatMap((s) => (s.status === "qualificado" && s.capture_id ? [s.capture_id] : [])))];
  const cadastros = await linhas<CadastroDaConversa>(
    ids.length > 0 ? db.from(CADASTROS).select(COLUNAS_DO_CADASTRO).eq("tenant_id", tenantId).in("id", ids) : null,
  );
  const h = await historicoDosCadastros(db, tenantId, cadastros);
  const porId = new Map(cadastros.map((c) => [c.id, c]));
  return sessoes.map((s) => {
    const cadastro = s.status === "qualificado" && s.capture_id ? (porId.get(s.capture_id) ?? null) : null;
    return { sessao: s, cadastro, pedido: cadastro ? pedidoDoCadastro(cadastro, h) : null };
  });
}

const cursorDe = (lote: SessaoLida[]): CursorDasConversas | null => {
  const ultima = lote[lote.length - 1];
  return lote.length === POR_PAGINA && ultima ? { em: ultima.created_at, id: ultima.id } : null;
};

/** Os três contadores do período (e do anúncio, se filtrado). Etiqueta e pedido não mudam os contadores. */
export async function contarConversas(
  tenantId: string,
  flowId: string,
  f: { desde: string; anuncio: AnuncioDaVisita | null },
  agora: Date,
): Promise<ContadoresDasConversas> {
  const db = getSupabaseAdmin();
  const [qualificados, desqualificados, largaram] = await Promise.all(
    SITUACOES_DO_FILTRO.map((s) =>
      contagem(comSituacao(comAnuncio(sessoesDoChat(db, "id", tenantId, flowId, f.desde, true), f.anuncio), s, agora)),
    ),
  );
  return { qualificados, desqualificados, largaram };
}

/**
 * Uma página da lista. Sem o filtro de pedido: uma leva de `POR_PAGINA`. Com ele (só qualificados): até
 * `LOTES_POR_PAGINA` levas, filtradas depois do crédito; a página pode vir menor ou maior que `POR_PAGINA`, e o
 * cursor é sempre a última sessão LIDA, então nada se repete nem se perde.
 */
export async function listarConversas(
  tenantId: string,
  flowId: string,
  f: FiltroDasConversas,
  agora: Date,
): Promise<{ conversas: ConversaLida[]; cursor: CursorDasConversas | null }> {
  const db = getSupabaseAdmin();
  const desde = desdeDoPeriodo(f.periodo, agora);
  const porPedido = f.situacao === "qualificado" && f.pedido !== "todos";
  const conversas: ConversaLida[] = [];
  let cursor = f.cursor;
  for (let leva = 0; leva < (porPedido ? LOTES_POR_PAGINA : 1); leva++) {
    const lote = await lerLote(db, tenantId, flowId, { ...f, cursor }, desde, agora);
    const lidas = await comCadastroEPedido(db, tenantId, lote);
    conversas.push(...(porPedido ? lidas.filter((c) => (c.pedido !== null) === (f.pedido === "com")) : lidas));
    cursor = cursorDe(lote);
    if (!cursor || conversas.length >= POR_PAGINA) break;
  }
  return { conversas, cursor };
}

/** Uma conversa deste chat desta loja; de outro chat ou de outra loja, `null`. */
export async function conversaDaLoja(tenantId: string, flowId: string, sessaoId: string): Promise<ConversaLida | null> {
  const db = getSupabaseAdmin();
  const sessoes = await linhas<SessaoLida>(
    db.from(SESSOES).select(COLUNAS_DA_SESSAO).eq("tenant_id", tenantId).eq("flow_id", flowId).eq("id", sessaoId).limit(1),
  );
  if (sessoes.length === 0) return null;
  return (await comCadastroEPedido(db, tenantId, sessoes))[0];
}

/** Etiquetas e anúncios que aparecem no período, para os filtros. */
export async function opcoesDasConversas(tenantId: string, flowId: string, desde: string): Promise<OpcoesDasConversas> {
  const db = getSupabaseAdmin();
  type Linha = { label: string | null; utm_campaign: string | null; utm_term: string | null; utm_content: string | null };
  const lidas = await linhas<Linha>(
    sessoesDoChat(db, "label, utm_campaign, utm_term, utm_content", tenantId, flowId, desde)
      .order("created_at", { ascending: false })
      .limit(OPCOES_MAX),
  );
  const etiquetas = [...new Set(lidas.flatMap((l) => (l.label ? [l.label] : [])))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const anuncios = new Map<string, AnuncioDaVisita>();
  for (const l of lidas) {
    const a = { campanha: l.utm_campaign, conjunto: l.utm_term, anuncio: l.utm_content };
    anuncios.set(JSON.stringify(a), a);
  }
  const nome = (a: AnuncioDaVisita) => [a.campanha, a.conjunto, a.anuncio].map((v) => v ?? "").join(" ");
  return { etiquetas, anuncios: [...anuncios.values()].sort((a, b) => nome(a).localeCompare(nome(b), "pt-BR")) };
}

/** Teto de levas de 50 por planilha (2.000 linhas = 40 levas cheias; sobra para o filtro de pedido). */
const LEVAS_DA_PLANILHA_MAX = 100;

/**
 * Os qualificados da planilha, do mais novo ao mais velho, com período, etiqueta, anúncio e pedido do filtro.
 * Passou de `PLANILHA_MAX`: devolve os mais novos e `cortada = true`.
 */
export async function conversasDaPlanilha(
  tenantId: string,
  flowId: string,
  f: FiltroDasConversas,
  agora: Date,
): Promise<{ conversas: ConversaLida[]; cortada: boolean }> {
  const db = getSupabaseAdmin();
  const desde = desdeDoPeriodo(f.periodo, agora);
  const filtro: FiltroDasConversas = { ...f, situacao: "qualificado", cursor: null };
  const conversas: ConversaLida[] = [];
  let cursor: CursorDasConversas | null = null;
  let levas = 0;
  // Lê até passar de PLANILHA_MAX (uma a mais, para saber se cortou) ou acabar; o teto de levas protege o banco
  // quando o filtro de pedido descarta quase tudo.
  do {
    levas++;
    const lote = await lerLote(db, tenantId, flowId, { ...filtro, cursor }, desde, agora);
    const lidas = await comCadastroEPedido(db, tenantId, lote);
    conversas.push(...(f.pedido === "todos" ? lidas : lidas.filter((c) => (c.pedido !== null) === (f.pedido === "com"))));
    cursor = cursorDe(lote);
  } while (cursor && conversas.length <= PLANILHA_MAX && levas < LEVAS_DA_PLANILHA_MAX);
  return { conversas: conversas.slice(0, PLANILHA_MAX), cortada: conversas.length > PLANILHA_MAX || cursor !== null };
}

/** "Seus chats": conversas e qualificados desde `desde`, e a conversa mais recente (de sempre), por chat. */
export async function numerosDosChats(tenantId: string, flowIds: readonly string[], desde: string): Promise<Map<string, NumerosDoChat>> {
  const db = getSupabaseAdmin();
  const pares = await Promise.all(
    flowIds.map(async (flowId) => {
      const [conversas, qualificados, ultima] = await Promise.all([
        contagem(sessoesDoChat(db, "id", tenantId, flowId, desde, true)),
        contagem(sessoesDoChat(db, "id", tenantId, flowId, desde, true).eq("status", "qualificado")),
        linhas<{ created_at: string }>(
          db.from(SESSOES).select("created_at").eq("tenant_id", tenantId).eq("flow_id", flowId).order("created_at", { ascending: false }).limit(1),
        ),
      ]);
      return [flowId, { conversas, qualificados, ultimaConversa: ultima[0]?.created_at ?? null }] as const;
    }),
  );
  return new Map(pares);
}
