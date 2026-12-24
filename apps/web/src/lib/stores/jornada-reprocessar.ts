import "server-only";

import { getPublicSiteUrl } from "@/lib/brand";
import type { EntradaDaVisita } from "@/lib/jornada/pacote";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { lerContatosPorIds } from "@/lib/stores/bling-contatos";
import { lerEsquecimentos, vendasEmOrders } from "@/lib/stores/jornada-pedidos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * O que o reprocessamento da Jornada lê do que a Girumo já tinha: cadastros do site, das páginas dela e conversas do chat.
 * Só lê, menos a varredura de quem foi esquecida no meio de um lote (`apagarVisitantesSemPessoa`). Service-role passa por cima do RLS: o `.eq("tenant_id")` de cada consulta é a proteção real. Erro do banco
 * sobe só com o código.
 */

/** 100 UUIDs numa URL dão ~4 KB; o servidor aceita ~8 KB. */
const LOTE = 100;
/** O `_fbp` vem do navegador, com até ~210 caracteres. */
const LOTE_DE_FBP = 25;
/** O PostgREST corta em 1.000 linhas sem erro. */
const PAGINA = 1000;
const DIA_MS = 24 * 3_600_000;
/** As datas da visita vêm do relógio do navegador, que o coletor aceita até 5 min adiantado. */
const FOLGA_DO_RELOGIO_MS = 5 * 60_000;

export type EtapaDeCadastro = "site" | "pagina" | "chat";
export type JanelaDoReprocesso = { desde: string; ate: string };
/** `em` no texto exato do banco: em `Date` os microssegundos se perdem, e o cursor pularia linha. */
export type PontoDoCadastro = { id: string; em: string };
export type OrigemAntiga = {
  /** URL inteira: o clique e a palavra podem estar só nela. */
  pagina: string | null;
  referrer: string | null;
  utm: { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null };
  x: NonNullable<EntradaDaVisita["x"]>;
};
export type CadastroAntigo = PontoDoCadastro & {
  /** `null` = conversa que não virou cadastro. */
  telefone: string | null;
  fbp: string | null;
  /** O cadastro que nasceu do chat: a conversa já conta. */
  daConversa: boolean;
  /** Marcado por `journey_forget`: a pessoa pediu para ser esquecida. */
  esquecido: boolean;
  origem: OrigemAntiga;
};

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

type Utms = { utm_source: string | null; utm_medium: string | null; utm_campaign: string | null; utm_content: string | null; utm_term: string | null };
const UTMS = "utm_source, utm_medium, utm_campaign, utm_content, utm_term";
const utmDe = (l: Utms): OrigemAntiga["utm"] => ({ source: l.utm_source, medium: l.utm_medium, campaign: l.utm_campaign, content: l.utm_content, term: l.utm_term });

type Cliques = Partial<Record<"fbclid" | "gclid" | "ttclid" | "fbc" | "fbp", string | null>>;
function cliquesDe({ fbclid, gclid, ttclid, fbc, fbp }: Cliques): OrigemAntiga["x"] {
  return Object.fromEntries(Object.entries({ fbclid, gclid, ttclid, fbc, fbp }).filter((p): p is [string, string] => typeof p[1] === "string" && p[1] !== ""));
}

async function lerPagina<T>(tabela: string, colunas: string, tenantId: string, janela: JanelaDoReprocesso, depois: PontoDoCadastro | null, limite: number): Promise<T[]> {
  let q = getSupabaseAdmin().from(tabela).select(`${colunas}, forgotten_at`).eq("tenant_id", tenantId).gte("created_at", janela.desde).lte("created_at", janela.ate);
  if (depois) q = q.or(`created_at.gt."${depois.em}",and(created_at.eq."${depois.em}",id.gt.${depois.id})`);
  const { data, error } = await q.order("created_at", { ascending: true }).order("id", { ascending: true }).limit(limite);
  if (error) throw falha(tabela, error);
  return (data ?? []) as unknown as T[];
}

/** `id` → a coluna pedida, só da loja. */
async function porId(tabela: string, coluna: string, tenantId: string, ids: (string | null)[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((i): i is string => i !== null))];
  const achados = new Map<string, string>();
  for (let i = 0; i < unicos.length; i += LOTE) {
    const { data, error } = await getSupabaseAdmin().from(tabela).select(`id, ${coluna}`).eq("tenant_id", tenantId).in("id", unicos.slice(i, i + LOTE));
    if (error) throw falha(tabela, error);
    for (const l of (data ?? []) as unknown as Record<string, string>[]) achados.set(l.id, l[coluna]);
  }
  return achados;
}

type Base = Utms & { id: string; created_at: string; referrer: string | null; forgotten_at: string | null };
export type LerCadastros = (tenantId: string, janela: JanelaDoReprocesso, depois: PontoDoCadastro | null, limite: number) => Promise<CadastroAntigo[]>;

export const cadastrosDoSite: LerCadastros = async (tenantId, janela, depois, limite) => {
  type Linha = Base & { whatsapp: string; source: string; chat_session_id: string | null; page_url: string | null; fbclid: string | null; fbc: string | null; fbp: string | null };
  const linhas = await lerPagina<Linha>("site_captures", `id, created_at, whatsapp, source, chat_session_id, page_url, referrer, ${UTMS}, fbclid, fbc, fbp`, tenantId, janela, depois, limite);
  return linhas.map((l) => ({
    id: l.id, em: l.created_at, telefone: l.whatsapp, fbp: l.fbp, daConversa: l.chat_session_id !== null || l.source === "chat", esquecido: l.forgotten_at !== null,
    origem: { pagina: l.page_url, referrer: l.referrer, utm: utmDe(l), x: cliquesDe(l) },
  }));
};

export const cadastrosDaPagina: LerCadastros = async (tenantId, janela, depois, limite) => {
  type Linha = Base & { contact_id: string; landing_page_id: string; fbclid: string | null; gclid: string | null; ttclid: string | null };
  const linhas = await lerPagina<Linha>("lp_captures", `id, created_at, contact_id, landing_page_id, referrer, ${UTMS}, fbclid, gclid, ttclid`, tenantId, janela, depois, limite);
  const [telefones, paginas] = await Promise.all([
    porId("lp_contacts", "whatsapp", tenantId, linhas.map((l) => l.contact_id)),
    porId("landing_pages", "slug", tenantId, linhas.map((l) => l.landing_page_id)),
  ]);
  return linhas.map((l) => {
    const slug = paginas.get(l.landing_page_id);
    return {
      id: l.id, em: l.created_at, telefone: telefones.get(l.contact_id) ?? null, fbp: null, daConversa: false, esquecido: l.forgotten_at !== null,
      origem: { pagina: slug ? new URL(`/p/${slug}`, getPublicSiteUrl()).href : null, referrer: l.referrer, utm: utmDe(l), x: cliquesDe(l) },
    };
  });
};

export const conversas: LerCadastros = async (tenantId, janela, depois, limite) => {
  type Linha = Base & Required<Pick<Cliques, "fbclid" | "gclid" | "fbc">> & {
    status: string; ended_at: string | null; capture_id: string | null; page_url: string | null; entry_url: string | null; fbp: string | null;
  };
  const linhas = await lerPagina<Linha>("chat_sessions", `id, created_at, status, ended_at, capture_id, page_url, entry_url, referrer, ${UTMS}, fbclid, gclid, fbc, fbp`, tenantId, janela, depois, limite);
  const telefones = await porId("site_captures", "whatsapp", tenantId, linhas.map((l) => (l.status === "qualificado" ? l.capture_id : null)));
  return linhas.map((l) => ({
    // Aberta quando ela pediu para ser esquecida, e terminada com cadastro depois: voltou por vontade própria.
    id: l.id, em: l.created_at, telefone: (l.capture_id && telefones.get(l.capture_id)) || null, fbp: l.fbp, daConversa: false,
    esquecido: l.forgotten_at !== null && !(l.status === "qualificado" && Date.parse(l.ended_at ?? "") > Date.parse(l.forgotten_at)),
    origem: { pagina: l.entry_url ?? l.page_url, referrer: l.referrer, utm: utmDe(l), x: cliquesDe(l) },
  }));
};

type Medida = { id: string; person_id: string | null; fbp: string | null; started_at: string; last_at: string };

/** As visitas que alguém mediu, da pessoa ou do navegador, que podem conter algum dos cadastros. */
async function medidasDe(tenantId: string, coluna: "person_id" | "fbp", valores: string[], de: number, ate: number): Promise<Medida[]> {
  const medidas: Medida[] = [];
  const lote = coluna === "fbp" ? LOTE_DE_FBP : LOTE;
  for (let i = 0; i < valores.length; i += lote) {
    for (let inicio = 0; ; inicio += PAGINA) {
      const { data, error } = await getSupabaseAdmin()
        .from("journey_visits")
        .select("id, person_id, fbp, started_at, last_at")
        .eq("tenant_id", tenantId)
        .in(coluna, valores.slice(i, i + lote))
        .neq("origin", "retroativo")
        .lte("started_at", new Date(ate).toISOString())
        .gte("last_at", new Date(de).toISOString())
        .order("id", { ascending: true })
        .range(inicio, inicio + PAGINA - 1);
      if (error) throw falha("journey_visits", error);
      const pagina = (data ?? []) as Medida[];
      medidas.push(...pagina);
      if (pagina.length < PAGINA) break;
    }
  }
  return medidas;
}

async function pessoasDosTelefones(tenantId: string, chaves: string[]): Promise<Map<string, string>> {
  const pessoas = new Map<string, string>();
  for (let i = 0; i < chaves.length; i += LOTE) {
    const { data, error } = await getSupabaseAdmin()
      .from("journey_keys").select("value, person_id").eq("tenant_id", tenantId).eq("kind", "telefone").in("value", chaves.slice(i, i + LOTE));
    if (error) throw falha("journey_keys", error);
    for (const k of (data ?? []) as { value: string; person_id: string }[]) pessoas.set(k.value, k.person_id);
  }
  return pessoas;
}

/** O evento que a conversa grava na visita quando a etiqueta está no site (`jornadaChatAbriu`, `lib/jornada/contatos.ts`). */
const eventoDaConversa = (sessaoId: string): string => sha256Hex(`chat:${sessaoId}`).slice(0, 16);

async function conversasMedidas(tenantId: string, ids: string[]): Promise<Set<string>> {
  const porEvento = new Map(ids.map((id) => [eventoDaConversa(id), id]));
  const { data, error } = await getSupabaseAdmin().from("journey_events").select("event_key").eq("tenant_id", tenantId).in("event_key", [...porEvento.keys()]);
  if (error) throw falha("journey_events", error);
  return new Set(((data ?? []) as { event_key: string }[]).flatMap((e) => porEvento.get(e.event_key) ?? []));
}

/** Os cadastros deste lote (até 100) que já têm visita medida: nas 24 horas antes dele, da mesma pessoa ou do mesmo `_fbp`. */
export async function comVisitaMedida(tenantId: string, etapa: EtapaDeCadastro, linhas: readonly CadastroAntigo[]): Promise<Set<string>> {
  if (linhas.length === 0) return new Set();
  const horas = linhas.map((l) => Date.parse(l.em));
  const [de, ate] = [Math.min(...horas) - DIA_MS, Math.max(...horas) + FOLGA_DO_RELOGIO_MS];
  const unicos = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => Boolean(x)))];
  const pessoas = await pessoasDosTelefones(tenantId, unicos(linhas.map((l) => chaveDoTelefone(l.telefone))));
  const [achados, daPessoa, doNavegador] = await Promise.all([
    etapa === "chat" ? conversasMedidas(tenantId, linhas.map((l) => l.id)) : new Set<string>(),
    medidasDe(tenantId, "person_id", unicos([...pessoas.values()]), de, ate),
    medidasDe(tenantId, "fbp", unicos(linhas.map((l) => l.fbp)), de, ate),
  ]);
  const porPessoa = Map.groupBy(daPessoa, (v) => v.person_id);
  const porFbp = Map.groupBy(doNavegador, (v) => v.fbp);
  for (const l of linhas) {
    const em = Date.parse(l.em);
    const pessoa = pessoas.get(chaveDoTelefone(l.telefone) ?? "");
    const visitas = [...((pessoa && porPessoa.get(pessoa)) || []), ...((l.fbp && porFbp.get(l.fbp)) || [])];
    if (visitas.some((v) => Date.parse(v.started_at) <= em + FOLGA_DO_RELOGIO_MS && Date.parse(v.last_at) >= em - DIA_MS)) achados.add(l.id);
  }
  return achados;
}

/**
 * Chave do telefone → até quando vale o esquecimento. O cadastro dela já vem marcado (`esquecido`); isto pega o que o
 * esquecer não tinha como marcar: o cadastro com um telefone que a Jornada não sabia ser dela, e que só o contato do
 * Bling ou a venda em `orders` diz. Da venda não se sabe a hora: vale para sempre.
 */
export async function telefonesEsquecidos(tenantId: string): Promise<Map<string, number>> {
  const { contatos, orders } = await lerEsquecimentos(tenantId);
  const ids = [...contatos.keys()];
  const telefones = new Map<string, number>();
  for (const v of (await vendasEmOrders(tenantId, [...orders])).values()) {
    const chave = chaveDoTelefone(v.telefone);
    if (chave) telefones.set(chave, Infinity);
  }
  for (let i = 0; i < ids.length; i += LOTE) {
    for (const c of await lerContatosPorIds(tenantId, ids.slice(i, i + LOTE))) {
      const em = Date.parse(contatos.get(c.blingContactId) ?? "");
      if (!c.phoneKey || Number.isNaN(em)) continue;
      const antes = telefones.get(c.phoneKey);
      telefones.set(c.phoneKey, antes === undefined || antes === Infinity ? em : Math.max(antes, em));
    }
  }
  return telefones;
}

/**
 * Das lojas, as que o cron ainda tem de reprocessar: fora as com a volta terminada ou parada em `journey_sources`
 * (fonte `reprocessar`). Sem linha = por fazer. Uma leitura por lote de 100, e nenhuma escrita.
 */
export async function lojasComReprocessoPendente(lojas: string[]): Promise<string[]> {
  const encerradas = new Set<string>();
  for (let i = 0; i < lojas.length; i += LOTE) {
    const { data, error } = await getSupabaseAdmin()
      .from("journey_sources").select("tenant_id, state").eq("source", "reprocessar").in("tenant_id", lojas.slice(i, i + LOTE));
    if (error) throw falha("journey_sources", error);
    for (const l of (data ?? []) as { tenant_id: string; state: { etapa?: unknown; dias?: unknown; parou?: unknown } | null }[]) {
      if ((l.state?.etapa === "fim" && l.state.dias === 90) || l.state?.parou === true) encerradas.add(l.tenant_id);
    }
  }
  return lojas.filter((l) => !encerradas.has(l));
}

export type LinhaDoReprocesso = { etapa: string | null; parou: boolean; ultimoOk: string | null; erro: string | null };

/** Como está o reprocessamento da loja, para o admin. `null` = ainda não começou. */
export async function lerReprocesso(tenantId: string): Promise<LinhaDoReprocesso | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("journey_sources").select("state, last_ok_at, last_error").eq("tenant_id", tenantId).eq("source", "reprocessar").limit(1);
  if (error) throw falha("journey_sources", error);
  const l = (data as { state: { etapa?: unknown; dias?: unknown; parou?: unknown } | null; last_ok_at: string | null; last_error: string | null }[] | null)?.[0];
  if (!l) return null;
  // A volta terminada de menos de 90 dias (chamada à rota) não é a dos 90: o cron ainda vai fazer.
  const curta = l.state?.etapa === "fim" && l.state.dias !== 90;
  const etapa = typeof l.state?.etapa === "string" && !curta ? l.state.etapa : null;
  return { etapa, parou: l.state?.parou === true, ultimoOk: l.last_ok_at, erro: l.last_error };
}

/** As conversas sem cadastro que `journey_forget` marcou, na janela. */
export async function conversasMarcadasSemCadastro(tenantId: string, janela: JanelaDoReprocesso): Promise<string[]> {
  const ids: string[] = [];
  for (;;) {
    const { data, error } = await getSupabaseAdmin()
      .from("chat_sessions").select("id").eq("tenant_id", tenantId).not("forgotten_at", "is", null).is("capture_id", null)
      .gte("created_at", janela.desde).lte("created_at", janela.ate).order("id", { ascending: true }).range(ids.length, ids.length + PAGINA - 1);
    if (error) throw falha("chat_sessions", error);
    const pagina = (data ?? []) as { id: string }[];
    ids.push(...pagina.map((l) => l.id));
    if (pagina.length < PAGINA) return ids;
  }
}

/** Dos navegadores com estas chaves, a pessoa de cada um. Para a varredura de quem foi esquecida no meio de um lote. */
export async function visitantesDasChaves(tenantId: string, chaves: string[]): Promise<{ chave: string; pessoaId: string | null }[]> {
  const achados: { chave: string; pessoaId: string | null }[] = [];
  for (let i = 0; i < chaves.length; i += LOTE) {
    const { data, error } = await getSupabaseAdmin()
      .from("journey_visitors").select("visitor_key, person_id").eq("tenant_id", tenantId).in("visitor_key", chaves.slice(i, i + LOTE));
    if (error) throw falha("journey_visitors", error);
    for (const g of (data ?? []) as { visitor_key: string; person_id: string | null }[]) achados.push({ chave: g.visitor_key, pessoaId: g.person_id });
  }
  return achados;
}

/** Só os sem pessoa; a visita vai junto (cascata). Quem tem pessoa sai por `journey_forget`. */
export async function apagarVisitantesSemPessoa(tenantId: string, chaves: string[]): Promise<void> {
  for (let i = 0; i < chaves.length; i += LOTE) {
    const { error } = await getSupabaseAdmin()
      .from("journey_visitors").delete().eq("tenant_id", tenantId).in("visitor_key", chaves.slice(i, i + LOTE)).is("person_id", null);
    if (error) throw falha("journey_visitors", error);
  }
}
