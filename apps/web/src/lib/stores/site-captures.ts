import "server-only";

import { createHash } from "node:crypto";

import type { CadastroDoSite } from "@/lib/integracoes/cadastro-do-site";
import type { ContatoGuardado } from "@/lib/stores/bling-contatos";
import { JANELA_VENDA_MS } from "@/lib/integracoes/situacao-do-cadastro";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABLE = "site_captures";
const UNIQUE_VIOLATION = "23505";

type Achado = { id: string; source?: string; whatsapp?: string };

/** O mesmo `event_id` na mesma loja: devolve a linha que já está lá. */
async function inserir(
  tenantId: string,
  trackedLinkId: string | null,
  cadastro: CadastroDoSite,
  porta: "site" | "pagina",
  etiquetas: readonly string[] = [],
): Promise<{ id: string } | { ja: Achado }> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from(TABLE)
    .insert({
      tenant_id: tenantId,
      tracked_link_id: trackedLinkId,
      whatsapp: cadastro.whatsapp,
      event_id: cadastro.eventId,
      page_url: cadastro.pageUrl,
      utm_source: cadastro.utm.source,
      utm_medium: cadastro.utm.medium,
      utm_campaign: cadastro.utm.campaign,
      utm_content: cadastro.utm.content,
      utm_term: cadastro.utm.term,
      fbclid: cadastro.fbclid,
      fbc: cadastro.fbc,
      fbp: cadastro.fbp,
      // Só cita a coluna com valor: no merge o deploy e o migrate-prod correm em paralelo.
      ...(cadastro.referrer ? { referrer: cadastro.referrer } : {}),
      ...(etiquetas.length ? { tags: etiquetas } : {}),
      // 'site' é o padrão da coluna.
      ...(porta === "pagina" ? { source: porta } : {}),
    })
    .select("id")
    .single();
  if (!error) return { id: (data as { id: string }).id };
  if (error.code !== UNIQUE_VIOLATION) throw new Error(error.message);

  const { data: existente, error: erroLeitura } = await supabase
    .from(TABLE)
    .select(porta === "pagina" ? "id, source, whatsapp" : "id")
    .eq("tenant_id", tenantId)
    .eq("event_id", cadastro.eventId)
    .limit(1);
  if (erroLeitura) throw new Error(erroLeitura.message);
  const ja = (existente as unknown as Achado[] | null)?.[0];
  if (!ja) throw new Error("cadastro duplicado sumiu entre o insert e a leitura");
  return { ja };
}

/**
 * Grava o cadastro do site. O mesmo `event_id` na mesma loja (o site reenvia no
 * segundo toque) devolve o cadastro que já existe, com `novo = false`.
 * Nunca recebe nem grava IP ou user-agent (spec §7).
 */
export async function gravarCadastro(
  tenantId: string,
  trackedLinkId: string,
  cadastro: CadastroDoSite,
): Promise<{ id: string; novo: boolean }> {
  const r = await inserir(tenantId, trackedLinkId, cadastro, "site");
  return "id" in r ? { id: r.id, novo: true } : { id: r.ja.id, novo: false };
}

/**
 * O cadastro de uma página-modelo (`source = 'pagina'`). O `event_id` vem do navegador: repetido só vale para o mesmo
 * número na mesma porta. Se for de outro, grava com um id derivado: o `cid` de uma pessoa nunca é entregue a outra.
 * `trackedLinkId` null = a página não tem campanha (quiz).
 */
export async function gravarCadastroDaPagina(
  tenantId: string,
  trackedLinkId: string | null,
  cadastro: CadastroDoSite,
  etiquetas: readonly string[] = [],
): Promise<{ id: string; novo: boolean; eventId: string }> {
  const derivado = createHash("sha256").update(`${cadastro.eventId}|${cadastro.whatsapp}`).digest("hex").slice(0, 32);
  for (const eventId of [cadastro.eventId, derivado]) {
    const r = await inserir(tenantId, trackedLinkId, { ...cadastro, eventId }, "pagina", etiquetas);
    if ("id" in r) return { id: r.id, novo: true, eventId };
    if (r.ja.source === "pagina" && r.ja.whatsapp === cadastro.whatsapp) return { id: r.ja.id, novo: false, eventId };
  }
  throw new Error("event_id já usado");
}

export type CadastroDaVenda = { utmCampaign: string | null; utmContent: string | null; fbc: string | null; fbp: string | null };
type LinhaDoCadastro = {
  id: string;
  created_at: string;
  utm_campaign: string | null;
  utm_content: string | null;
  fbc: string | null;
  fbp: string | null;
};

/**
 * A pessoa do pedido para o funil: a chave do telefone e os e-mails em hash do
 * contato do Bling (`meta_hashes.em`). Basta um dos dois.
 */
export type PessoaDoCadastro = { phoneKey: string | null; emailHashes: readonly string[] };

/** Quantos e-mails de um contato entram na busca. O Bling guarda 2 por contato (e-mail e o da nota). */
export const TETO_DE_EMAILS = 5;
const HASH_DE_EMAIL = /^[0-9a-f]{64}$/;
const COLUNAS_DO_CADASTRO = "id, created_at, utm_campaign, utm_content, fbc, fbp";

/** A pessoa do contato guardado do Bling; `null` quando não há telefone nem e-mail para procurar. */
export function pessoaDoContato(contato: Pick<ContatoGuardado, "phoneKey" | "metaHashes"> | null): PessoaDoCadastro | null {
  if (!contato) return null;
  const emailHashes = contato.metaHashes.em ?? [];
  return contato.phoneKey || emailHashes.length > 0 ? { phoneKey: contato.phoneKey, emailHashes } : null;
}

/** Só hash inteiro (64 hex minúsculos), sem repetição, no máximo `TETO_DE_EMAILS`: nada de fora vira filtro. */
function hashesDaBusca(hashes: readonly string[]): string[] {
  return [...new Set(hashes.filter((h) => HASH_DE_EMAIL.test(h)))].slice(0, TETO_DE_EMAILS);
}

function paraVenda(linha: LinhaDoCadastro): CadastroDaVenda {
  return { utmCampaign: linha.utm_campaign, utmContent: linha.utm_content, fbc: linha.fbc, fbp: linha.fbp };
}

/**
 * Cadastro mais recente da pessoa até `ate`, nos 90 dias antes (bordas inclusivas, a
 * janela de venda do funil): mesma chave de telefone OU `email_hash` entre os e-mails
 * da pessoa. Empate de data fica com o do telefone, como em `attribution_report`.
 * Duas consultas por igualdade (cada uma no seu índice) em vez de um `.or()` montado
 * com texto. Dá o fbc/fbp do Purchase e a origem "anúncio" da venda do Bling.
 */
export async function ultimoCadastroDaPessoa(
  tenantId: string,
  pessoa: PessoaDoCadastro,
  ate: Date,
): Promise<CadastroDaVenda | null> {
  const de = new Date(ate.getTime() - JANELA_VENDA_MS).toISOString();
  const hashes = hashesDaBusca(pessoa.emailHashes);
  const base = () =>
    getSupabaseAdmin()
      .from(TABLE)
      .select(COLUNAS_DO_CADASTRO)
      .eq("tenant_id", tenantId)
      .is("forgotten_at", null)
      .gte("created_at", de)
      .lte("created_at", ate.toISOString());
  let telefone: LinhaDoCadastro | null = null;
  if (pessoa.phoneKey) {
    const { data, error } = await base()
      .eq("phone_key", pessoa.phoneKey)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    telefone = (data as LinhaDoCadastro[] | null)?.[0] ?? null;
  }
  let email: LinhaDoCadastro | null = null;
  if (hashes.length > 0) {
    const { data, error } = await base()
      .in("email_hash", hashes)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    email = (data as LinhaDoCadastro[] | null)?.[0] ?? null;
  }
  if (telefone && (!email || Date.parse(telefone.created_at) >= Date.parse(email.created_at))) return paraVenda(telefone);
  return email ? paraVenda(email) : null;
}

/** O telefone que ficou gravado; `null` = não é desta loja, ou foi apagado. */
export async function telefoneDoCadastro(tenantId: string, id: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("whatsapp").eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  if (error) throw new Error(`site_captures: ${error.code || "sem código"}`);
  return (data as { whatsapp: string } | null)?.whatsapp ?? null;
}

/**
 * A porta (`source`), o link e a data do cadastro que existe E é desta loja; null se não for. O /r/ só aceita `cid`
 * que passa aqui, e o de `pagina` já teve o Lead mandado pelo cadastro.
 */
export async function portaDoCadastro(
  tenantId: string,
  id: string,
): Promise<{ porta: string; linkId: string | null; criadoEm: string | null } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("source, tracked_link_id, created_at")
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .limit(1);
  if (error) throw new Error(error.message);
  const linha = (data as { source?: string | null; tracked_link_id?: string | null; created_at?: string | null }[] | null)?.[0];
  return linha ? { porta: linha.source ?? "site", linkId: linha.tracked_link_id ?? null, criadoEm: linha.created_at ?? null } : null;
}
