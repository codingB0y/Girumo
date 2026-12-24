import "server-only";

import type { AnuncioLido, CodigoDeAnuncio, Plataforma, VendasDoCodigo } from "@/lib/jornada/anuncio-codigo";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * `journey_ad_codes`: o código fixo de cada anúncio que abre o WhatsApp. Service-role passa por cima do RLS: o
 * `.eq("tenant_id")` de cada consulta é a proteção real. Nunca se apaga um código. Erro do banco sobe só com o código.
 */

const TABELA = "journey_ad_codes";
const COLUNAS = "code, platform, campaign, adset, ad, ad_id, message, created_at, archived_at";
const PAGINA = 1000;
const LOTE = 100;
const DIA_MS = 24 * 3_600_000;
const ANUNCIOS_LIDOS_MAX = 5_000;

export type CamposDoCodigo = {
  platform: Plataforma;
  campaign: string;
  adset: string | null;
  ad: string | null;
  ad_id: string | null;
  message: string | null;
};

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

/** O anúncio deste código nesta loja, também o arquivado: a mensagem com ele continua chegando. */
export async function codigoDoAnuncio(tenantId: string, codigo: string): Promise<CodigoDeAnuncio | null> {
  const { data, error } = await getSupabaseAdmin().from(TABELA).select(COLUNAS).eq("tenant_id", tenantId).eq("code", codigo).limit(1);
  if (error) throw falha(TABELA, error);
  return (data as CodigoDeAnuncio[] | null)?.[0] ?? null;
}

/** Os anúncios destes códigos nesta loja, também os arquivados: o que `codigoDoAnuncio` faz, para vários de uma vez. */
export async function anunciosDosCodigos(tenantId: string, codigos: readonly string[]): Promise<Map<string, CodigoDeAnuncio>> {
  if (codigos.length === 0) return new Map();
  const { data, error } = await getSupabaseAdmin().from(TABELA).select(COLUNAS).eq("tenant_id", tenantId).in("code", [...codigos]).limit(PAGINA);
  if (error) throw falha(TABELA, error);
  return new Map(((data ?? []) as CodigoDeAnuncio[]).map((c) => [c.code, c]));
}

/** Os códigos da loja, do mais novo para o mais antigo. O teto por loja cabe numa página. */
export async function codigosDaLoja(tenantId: string): Promise<CodigoDeAnuncio[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .select(COLUNAS)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .order("code", { ascending: true })
    .limit(PAGINA);
  if (error) throw falha(TABELA, error);
  return (data ?? []) as CodigoDeAnuncio[];
}

/** O código já é de um navegador desta loja? Então não serve para um anúncio. */
export async function codigoDeVisitante(tenantId: string, codigo: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from("journey_visitors").select("id").eq("tenant_id", tenantId).eq("code", codigo).limit(1);
  if (error) throw falha("journey_visitors", error);
  return (data ?? []).length > 0;
}

/** `false`: o código já existe (a loja sorteou o mesmo duas vezes). */
export async function inserirCodigo(tenantId: string, codigo: string, campos: CamposDoCodigo, userId: string | null): Promise<boolean> {
  const { error } = await getSupabaseAdmin().from(TABELA).insert({ tenant_id: tenantId, code: codigo, created_by: userId, ...campos });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw falha(TABELA, error);
}

/** Muda só o que veio. `false`: a loja não tem este código. */
export async function mudarCodigo(
  tenantId: string,
  codigo: string,
  campos: Partial<CamposDoCodigo> & { archived_at?: string | null },
): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({ ...campos, updated_at: new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("code", codigo)
    .select("code");
  if (error) throw falha(TABELA, error);
  return (data ?? []).length > 0;
}

/** Devolve à fila do crédito as vendas deste código: o anúncio delas mudou. */
export async function recreditarDoCodigo(tenantId: string, codigo: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("journey_sales")
    .update({ credited_at: null, updated_at: new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("ad_code", codigo)
    .is("forgotten_at", null);
  if (error) throw falha("journey_sales", error);
}

type VendaDoCodigo = {
  id: string;
  ad_code: string;
  status: string;
  sold_at: string;
  value: number | string;
  bling_order_id: number | null;
  yampi_order_id: string | null;
  orders: { value: number | string; created_at: string } | null;
};

/**
 * Vendas pagas dos últimos 30 e 90 dias com cada código. A mesma conta dos relatórios: quem está em `orders` é venda
 * paga, com o valor e a data de lá; o que só a Jornada conhece conta se está pago, sem Bling ligado.
 */
export async function vendasDosCodigos(tenantId: string, agora: Date): Promise<Map<string, VendasDoCodigo>> {
  const desde = (dias: number) => agora.getTime() - dias * DIA_MS;
  const linhas: VendaDoCodigo[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await getSupabaseAdmin()
      .from("journey_sales")
      .select("id, ad_code, status, sold_at, value, bling_order_id, yampi_order_id, orders(value, created_at)")
      .eq("tenant_id", tenantId)
      .not("ad_code", "is", null)
      // `orders.created_at` é a data que vale; `sold_at` segue de perto, com folga de um mês na leitura.
      .gte("sold_at", new Date(desde(120)).toISOString())
      .order("sold_at", { ascending: true })
      .order("id", { ascending: true })
      .range(de, de + PAGINA - 1);
    if (error) throw falha("journey_sales", error);
    const pagina = (data ?? []) as unknown as VendaDoCodigo[];
    linhas.push(...pagina);
    if (pagina.length < PAGINA) break;
  }
  if (linhas.length === 0) return new Map();
  const { data: bling, error } = await getSupabaseAdmin()
    .from("bling_connections")
    .select("tenant_id")
    .eq("tenant_id", tenantId)
    .eq("status", "ativa")
    .limit(1);
  if (error) throw falha("bling_connections", error);
  const comBling = (bling ?? []).length > 0;

  const totais = new Map<string, VendasDoCodigo>();
  for (const l of linhas) {
    // Sem `orders`, só a da Yampi: venda lançada à mão e apagada deixa a linha sem pedido nenhum.
    const paga = l.orders !== null || (l.status === "paga" && l.bling_order_id === null && l.yampi_order_id !== null && !comBling);
    if (!paga) continue;
    const em = Date.parse(l.orders?.created_at ?? l.sold_at);
    if (em < desde(90)) continue;
    const valor = Number(l.orders?.value ?? l.value);
    const t = totais.get(l.ad_code) ?? { vendas30: 0, valor30: 0, vendas90: 0, valor90: 0 };
    t.vendas90 += 1;
    t.valor90 += valor;
    if (em >= desde(30)) {
      t.vendas30 += 1;
      t.valor30 += valor;
    }
    totais.set(l.ad_code, t);
  }
  return totais;
}

type Entidade = { platform: "google" | "meta"; external_id: string; parent_id: string | null; name: string | null };

async function entidades(tenantId: string, tipo: "conjunto" | "campanha", ids: string[]): Promise<Map<string, Entidade>> {
  const achadas = new Map<string, Entidade>();
  for (let i = 0; i < ids.length; i += LOTE) {
    const { data, error } = await getSupabaseAdmin()
      .from("ad_entities")
      .select("platform, external_id, parent_id, name")
      .eq("tenant_id", tenantId)
      .eq("kind", tipo)
      .in("external_id", ids.slice(i, i + LOTE));
    if (error) throw falha("ad_entities", error);
    for (const e of (data ?? []) as Entidade[]) achadas.set(`${e.platform}:${e.external_id}`, e);
  }
  return achadas;
}

/** Os nomes de um anúncio da Meta pelo número dele; `null` enquanto a loja não leu esse anúncio (conta não ligada, anúncio de hoje). */
export async function anuncioDaMeta(tenantId: string, adId: string): Promise<{ campanha: string | null; conjunto: string | null; anuncio: string | null } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("ad_entities")
    .select("platform, external_id, parent_id, name")
    .eq("tenant_id", tenantId)
    .eq("platform", "meta")
    .eq("kind", "anuncio")
    .eq("external_id", adId)
    .limit(1);
  if (error) throw falha("ad_entities", error);
  const anuncio = (data as Entidade[] | null)?.[0];
  if (!anuncio) return null;
  const conjunto = anuncio.parent_id ? (await entidades(tenantId, "conjunto", [anuncio.parent_id])).get(`meta:${anuncio.parent_id}`) : undefined;
  const campanha = conjunto?.parent_id ? (await entidades(tenantId, "campanha", [conjunto.parent_id])).get(`meta:${conjunto.parent_id}`) : undefined;
  return { campanha: campanha?.name ?? null, conjunto: conjunto?.name ?? null, anuncio: anuncio.name };
}

/** Só cresce nas duas plataformas, e não há data de criação guardada: o id maior é o mais novo (número, e não texto). */
const maisNovoPrimeiro = (a: Entidade, b: Entidade) =>
  b.external_id.length - a.external_id.length || b.external_id.localeCompare(a.external_id) || a.platform.localeCompare(b.platform);

/** Os anúncios que a loja já leu da plataforma, os mais novos primeiro, com busca pelo nome. */
export async function anunciosLidos(tenantId: string, busca: string, limite: number): Promise<AnuncioLido[]> {
  const lidos: Entidade[] = [];
  // O PostgREST não ordena por tamanho: a ordem é feita aqui, com todos na mão.
  for (let de = 0; de < ANUNCIOS_LIDOS_MAX; de += PAGINA) {
    let consulta = getSupabaseAdmin().from("ad_entities").select("platform, external_id, parent_id, name").eq("tenant_id", tenantId).eq("kind", "anuncio");
    // `%`, `_` e `\` da busca valem como letra.
    if (busca) consulta = consulta.ilike("name", `%${busca.replace(/[\\%_]/g, "\\$&")}%`);
    const { data, error } = await consulta.order("external_id", { ascending: true }).order("platform", { ascending: true }).range(de, de + PAGINA - 1);
    if (error) throw falha("ad_entities", error);
    const pagina = (data ?? []) as Entidade[];
    lidos.push(...pagina);
    if (pagina.length < PAGINA) break;
  }
  const anuncios = lidos.sort(maisNovoPrimeiro).slice(0, limite);
  const ids = (linhas: Iterable<Entidade>) => [...new Set([...linhas].flatMap((e) => (e.parent_id ? [e.parent_id] : [])))];
  const conjuntos = await entidades(tenantId, "conjunto", ids(anuncios));
  const campanhas = await entidades(tenantId, "campanha", ids(conjuntos.values()));
  return anuncios.flatMap((a) => {
    const conjunto = conjuntos.get(`${a.platform}:${a.parent_id}`);
    const campanha = conjunto && campanhas.get(`${a.platform}:${conjunto.parent_id}`);
    if (!conjunto || !campanha?.name || !a.name) return [];
    return [{
      plataforma: a.platform,
      campanha: campanha.name, conjunto: conjunto.name, anuncio: a.name, anuncioId: a.external_id,
    }];
  });
}
