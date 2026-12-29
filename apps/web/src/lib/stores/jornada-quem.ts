import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * As leituras de "Quem é essa pessoa?" e "Para chamar hoje". Service-role passa por cima do RLS: o `.eq("tenant_id")` de
 * cada consulta é a proteção real. Tudo em lote (nenhuma consulta por pessoa), `.in()` de 100 em 100 e páginas de 1.000
 * com ordem estável, que o PostgREST corta sem avisar. Erro do banco sobe só com o código.
 */

/** 100 UUIDs numa URL dão ~4 KB; o servidor aceita ~8 KB. */
const LOTE = 100;
const PAGINA = 1000;

export type VisitaLida = {
  visitor_id: string; person_id: string | null; started_at: string; origin: string; surface: string;
  kind: "pago" | "organico" | "grupo" | "direto" | "indefinido" | null; channel: string | null; ad: string | null;
  landing_host: string | null; landing_path: string | null; products: string[] | null; did: string[] | null;
  cart_at: string | null; checkout_at: string | null; utm_source: string | null; utm_medium: string | null;
};
export type Toque = { visitor_id: string; person_id: string | null; whatsapp_at: string };
export type Navegador = { id: string; visitor_key: string; code: string; person_id: string | null };
export type VendaLida = {
  person_id: string | null; visitor_id: string | null; order_id: string | null; bling_order_id: number | string | null;
  yampi_order_id: string | null; status: string; sold_at: string;
};
export type Cadastro = { id: string; phone_key: string; tags: string[] | null; created_at: string };
export type Conversa = { flow_id: string; flow_version: number; answers: Record<string, unknown> | null };
export type VersaoDoFluxo = { flow_id: string; version: number; flow: unknown };

/** Sem telefone, e-mail, id de clique nem cidade: nada disso pode chegar à tela. */
const COLUNAS_DA_VISITA =
  "visitor_id, person_id, started_at, origin, surface, kind, channel, ad, landing_host, landing_path, products, did, cart_at, checkout_at, utm_source, utm_medium";
const COLUNAS_DO_NAVEGADOR = "id, visitor_key, code, person_id";
const COLUNAS_DA_VENDA = "person_id, visitor_id, order_id, bling_order_id, yampi_order_id, status, sold_at";

type Resultado = PromiseLike<{ data: unknown; error: { code?: string } | null }>;

async function todas<T>(tabela: string, pagina: (de: number, ate: number) => Resultado): Promise<T[]> {
  const linhas: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await pagina(de, de + PAGINA - 1);
    if (error) throw new Error(`${tabela}: ${error.code || "sem código"}`);
    const lidas = (data ?? []) as T[];
    linhas.push(...lidas);
    if (lidas.length < PAGINA) return linhas;
  }
}

async function emLotes<T>(ids: readonly string[], ler: (lote: string[]) => Promise<T[]>): Promise<T[]> {
  const lotes = Array.from({ length: Math.ceil(ids.length / LOTE) }, (_, i) => ids.slice(i * LOTE, (i + 1) * LOTE));
  return (await Promise.all(lotes.map(ler))).flat();
}

const de = (tabela: string, colunas: string, tenantId: string) =>
  getSupabaseAdmin().from(tabela).select(colunas).eq("tenant_id", tenantId);

/** Quem tocou no WhatsApp desde `desde`, numa visita medida de verdade. */
export function toquesNoWhatsapp(tenantId: string, desde: string): Promise<Toque[]> {
  return todas("journey_visits", (ini, fim) =>
    de("journey_visits", "visitor_id, person_id, whatsapp_at", tenantId)
      .gte("whatsapp_at", desde).neq("origin", "retroativo").order("whatsapp_at").order("id").range(ini, fim));
}

export function navegadoresPorId(tenantId: string, ids: readonly string[]): Promise<Navegador[]> {
  return emLotes(ids, (lote) => todas("journey_visitors", (ini, fim) =>
    de("journey_visitors", COLUNAS_DO_NAVEGADOR, tenantId).in("id", lote).order("id").range(ini, fim)));
}

export function navegadoresDasPessoas(tenantId: string, pessoas: readonly string[]): Promise<Navegador[]> {
  return emLotes(pessoas, (lote) => todas("journey_visitors", (ini, fim) =>
    de("journey_visitors", COLUNAS_DO_NAVEGADOR, tenantId).in("person_id", lote).order("id").range(ini, fim)));
}

export function visitasDasPessoas(tenantId: string, pessoas: readonly string[], desde: string): Promise<VisitaLida[]> {
  return emLotes(pessoas, (lote) => todas("journey_visits", (ini, fim) =>
    de("journey_visits", COLUNAS_DA_VISITA, tenantId)
      .in("person_id", lote).gte("started_at", desde).order("started_at", { ascending: false }).order("id").range(ini, fim)));
}

/** As visitas sem pessoa destes navegadores; `desde` nulo traz todas. */
export function visitasAnonimas(tenantId: string, navegadores: readonly string[], desde: string | null): Promise<VisitaLida[]> {
  return emLotes(navegadores, (lote) => todas("journey_visits", (ini, fim) => {
    const base = de("journey_visits", COLUNAS_DA_VISITA, tenantId).in("visitor_id", lote).is("person_id", null);
    return (desde === null ? base : base.gte("started_at", desde))
      .order("started_at", { ascending: false }).order("id").range(ini, fim);
  }));
}

export type Prova = { visitor_id: string; person_id: string };

/** Com que pessoas cada navegador aparece, em visita ou venda (celular de casa: mais de uma). */
export async function provasNosNavegadores(tenantId: string, navegadores: readonly string[]): Promise<Prova[]> {
  const ler = (tabela: "journey_visits" | "journey_sales") => emLotes(navegadores, (lote) => todas<Prova>(tabela, (ini, fim) => {
    const base = de(tabela, "visitor_id, person_id", tenantId).in("visitor_id", lote).not("person_id", "is", null);
    return (tabela === "journey_sales" ? base.is("forgotten_at", null) : base).order("id").range(ini, fim);
  }));
  return (await Promise.all([ler("journey_visits"), ler("journey_sales")])).flat();
}

/**
 * As vendas destas pessoas e destes navegadores (a mesma pode vir duas vezes, o que não muda a conta). Venda de quem
 * foi esquecida não entra.
 */
export async function vendasDe(tenantId: string, pessoas: readonly string[], navegadores: readonly string[]): Promise<VendaLida[]> {
  const base = () => de("journey_sales", COLUNAS_DA_VENDA, tenantId).is("forgotten_at", null);
  const [dasPessoas, dosNavegadores] = await Promise.all([
    emLotes(pessoas, (lote) => todas<VendaLida>("journey_sales", (ini, fim) =>
      base().in("person_id", lote).order("sold_at").order("id").range(ini, fim))),
    emLotes(navegadores, (lote) => todas<VendaLida>("journey_sales", (ini, fim) =>
      base().in("visitor_id", lote).order("sold_at").order("id").range(ini, fim))),
  ]);
  return [...dasPessoas, ...dosNavegadores];
}

export async function temBlingAtivo(tenantId: string): Promise<boolean> {
  const { data, error } = await de("bling_connections", "tenant_id", tenantId).eq("status", "ativa").limit(1);
  if (error) throw new Error(`bling_connections: ${error.code || "sem código"}`);
  return (data ?? []).length > 0;
}

/** Uma consulta só: telefone desconhecido e telefone de outra loja fazem o mesmo caminho. */
export async function pessoaDoTelefone(tenantId: string, chave: string): Promise<string | null> {
  const { data, error } = await de("journey_keys", "person_id", tenantId)
    .eq("kind", "telefone").eq("value", chave).eq("shared", false).limit(1);
  if (error) throw new Error(`journey_keys: ${error.code || "sem código"}`);
  return (data as unknown as { person_id: string }[] | null)?.[0]?.person_id ?? null;
}

/** Os telefones que são só destas pessoas. */
export function telefonesDasPessoas(tenantId: string, pessoas: readonly string[]): Promise<{ person_id: string; value: string }[]> {
  return emLotes(pessoas, (lote) => todas("journey_keys", (ini, fim) =>
    de("journey_keys", "person_id, value", tenantId)
      .eq("kind", "telefone").eq("shared", false).in("person_id", lote).order("value").range(ini, fim)));
}

/** Desde quando a Girumo conhece cada pessoa. */
export function inicioDasPessoas(tenantId: string, pessoas: readonly string[]): Promise<{ id: string; first_seen_at: string }[]> {
  return emLotes(pessoas, (lote) => todas("journey_people", (ini, fim) =>
    de("journey_people", "id, first_seen_at", tenantId).in("id", lote).order("id").range(ini, fim)));
}

/** Os cadastros com etiqueta de quiz (`soComQuiz`) ou todos os destes telefones. */
export function cadastrosDosTelefones(tenantId: string, chaves: readonly string[], soComQuiz: boolean): Promise<Cadastro[]> {
  return emLotes(chaves, (lote) => todas("site_captures", (ini, fim) => {
    const base = de("site_captures", "id, phone_key, tags, created_at", tenantId).in("phone_key", lote);
    return (soComQuiz ? base.not("tags", "eq", "{}") : base).order("id").range(ini, fim);
  }));
}

/** Da mais nova para a mais velha. */
export function conversasDosCadastros(tenantId: string, cadastros: readonly string[]): Promise<Conversa[]> {
  return emLotes(cadastros, (lote) => todas("chat_sessions", (ini, fim) =>
    de("chat_sessions", "flow_id, flow_version, answers", tenantId)
      .in("capture_id", lote).order("created_at", { ascending: false }).order("id").range(ini, fim)));
}

export function versoesDosFluxos(tenantId: string, fluxos: readonly string[], versoes: readonly number[]): Promise<VersaoDoFluxo[]> {
  return emLotes(fluxos, (lote) => todas("chat_flow_versions", (ini, fim) =>
    de("chat_flow_versions", "flow_id, version, flow", tenantId)
      .in("flow_id", lote).in("version", [...versoes]).order("flow_id").order("version").range(ini, fim)));
}
