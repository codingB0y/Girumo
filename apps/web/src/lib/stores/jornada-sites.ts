import "server-only";

import { randomBytes } from "node:crypto";

import { ancestraisDoChat, normalizarDominio } from "@/lib/chat/dominios";
import { ID_PUBLICO_RE } from "@/lib/chat/schema";
import { getPublicSiteUrl } from "@/lib/brand";
import { avisoDeLojaNova, politicaDaMarca } from "@/lib/jornada/aviso-inicial";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { lerMarca } from "@/lib/modelos/marca";
import { enderecoPublico } from "@/lib/modelos/publicar";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { ajustesDoSite } from "@/lib/stores/site-ajustes";
import { listarPaginas } from "@/lib/stores/site-paginas";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Configuração da Jornada por loja (`journey_sites`) e o que o coletor precisa saber dela. Service-role passa por cima
 * do RLS: o filtro `tenant_id` é a proteção real. As únicas leituras sem loja são as duas por chave pública (`gs_`,
 * `gw_`): a chave é única no banco, e o `tenant_id` achado vale dali em diante.
 *
 * Erro do banco sobe só com o código: a mensagem dele pode trazer a linha inteira.
 */

const TABELA = "journey_sites";
const COLUNAS =
  "tenant_id, site_key, allowed_domains, checkout_hosts, consent, own_keys, window_days, custom_funnels, muted_alerts";
const CHAVE_DO_SITE_RE = /^gs_[a-z0-9]{16}$/;
const UNIQUE_VIOLATION = "23505";
const TENTATIVAS_DE_CHAVE = 5;
const CACHE_MS = 5 * 60_000;
const MAX_ENTRADAS = 1000;
/** Teto de páginas por loja no banco (`journey_ingest`). */
const MAX_PAGINAS = 500;

/** O `consent` como está no banco (índice, "Banco do rastro"). */
export type AvisoDaLoja = {
  modo: "sem_aviso" | "aviso";
  versao: number;
  texto: string | null;
  link: string | null;
  sem_visita: boolean;
  declarado_em: string | null;
  declarado_por: string | null;
  /** Quem aceitou, pela loja, os termos do Google para listas de clientes. Ausente = ninguém. */
  termos_google_em?: string | null;
  termos_google_por?: string | null;
  /** O mesmo para os termos de Públicos Personalizados da Meta. */
  termos_meta_em?: string | null;
  termos_meta_por?: string | null;
};
export type SiteDaJornada = {
  tenantId: string;
  /** `gs_…`: vai na etiqueta e não é segredo. */
  chave: string;
  dominios: string[];
  /** Hosts do pagamento. */
  checkout: string[];
  aviso: AvisoDaLoja;
  /** Chaves de telefone da própria loja: nunca viram pessoa. */
  telefonesDaLoja: string[];
  janelaDias: number;
  funis: unknown[];
  avisosCalados: Record<string, unknown>;
};
export type MudancaDoSite = Partial<Omit<SiteDaJornada, "tenantId" | "chave">>;
/** `dominios` são os hosts da loja, já com o par `www.`; inclui o host público da Girumo. */
export type EnderecosDaLoja = { dominios: string[]; checkout: string[] };

type Linha = {
  tenant_id: string;
  site_key: string;
  allowed_domains: string[];
  checkout_hosts: string[];
  consent: AvisoDaLoja;
  own_keys: string[];
  window_days: number;
  custom_funnels: unknown[];
  muted_alerts: Record<string, unknown>;
};

function paraSite(l: Linha): SiteDaJornada {
  return {
    tenantId: l.tenant_id,
    chave: l.site_key,
    dominios: l.allowed_domains,
    checkout: l.checkout_hosts,
    aviso: l.consent,
    telefonesDaLoja: l.own_keys,
    janelaDias: l.window_days,
    funis: l.custom_funnels,
    avisosCalados: l.muted_alerts,
  };
}

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

// --- Cache em memória, por instância ------------------------------------------------------------

type Guardado<V> = { ate: number; valor: V };
/** Achados e não achados em mapas separados: chave inventada em massa não expulsa loja de verdade. */
const porChave = new Map<string, Guardado<SiteDaJornada>>();
const semLoja = new Map<string, Guardado<null>>();
const ligadas = new Map<string, Guardado<boolean>>();
const enderecos = new Map<string, Guardado<EnderecosDaLoja>>();
const situacoes = new Map<string, Guardado<SituacaoDaLoja>>();

function lembrar<V>(mapa: Map<string, Guardado<V>>, chave: string): Guardado<V> | null {
  const g = mapa.get(chave);
  return g && g.ate > Date.now() ? g : null;
}

function guardar<V>(mapa: Map<string, Guardado<V>>, chave: string, valor: V): V {
  if (!mapa.has(chave) && mapa.size >= MAX_ENTRADAS) mapa.delete(mapa.keys().next().value as string);
  mapa.set(chave, { ate: Date.now() + CACHE_MS, valor });
  return valor;
}

/** Quem muda a configuração ou a liberação chama isto; as outras instâncias alcançam em até 5 min. */
export function esquecerJornada(tenantId: string): void {
  ligadas.delete(tenantId);
  enderecos.delete(tenantId);
  situacoes.delete(tenantId);
  for (const [chave, g] of porChave) if (g.valor.tenantId === tenantId) porChave.delete(chave);
  // Loja que acabou de ligar pode estar aqui, e a chave não diz de quem é.
  semLoja.clear();
}

// --- Leitura e escrita --------------------------------------------------------------------------

/** 252 = 7 × 36: byte de 252 a 255 é descartado, para as 36 letras saírem com a mesma chance. */
function novaChaveDoSite(): string {
  const alfabeto = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  while (id.length < 16) {
    for (const b of randomBytes(24)) if (b < 252 && id.length < 16) id += alfabeto[b % 36];
  }
  return `gs_${id}`;
}

async function lerLinha(coluna: "tenant_id" | "site_key", valor: string): Promise<SiteDaJornada | null> {
  const { data, error } = await getSupabaseAdmin().from(TABELA).select(COLUNAS).eq(coluna, valor).maybeSingle();
  if (error) throw falha(TABELA, error);
  return data ? paraSite(data as unknown as Linha) : null;
}

/** Como montar o endereço de uma página pronta da loja ("/privacidade"), e a marca dela. `null` = loja sem site. */
export async function paginasDaLoja(tenantId: string) {
  const ajustes = await ajustesDoSite(tenantId);
  if (!ajustes) return null;
  const [links, site] = await Promise.all([getCustomDomain(tenantId, "links"), getCustomDomain(tenantId, "site")]);
  const ativo = (d: typeof links) => (d?.status === "active" ? d.hostname : null);
  const dominios = { links: ativo(links), site: ativo(site), frente: site?.frontPaths };
  return {
    marca: ajustes.marca,
    endereco: (caminho: string) => enderecoPublico({ site: getPublicSiteUrl(), loja: ajustes.endereco, dominios, caminho }),
  };
}

/**
 * A política dos Dados da loja. Falha de leitura não impede a linha de nascer: nasce sem link. Caminho da própria loja só
 * vale com a página no ar: link para 404 ficaria gravado, e a tela não pediria outro.
 */
async function linkDaPoliticaDaLoja(tenantId: string): Promise<string | null> {
  try {
    const loja = await paginasDaLoja(tenantId);
    if (!loja) return null;
    const noAr = new Set<string>();
    const temCaminho = lerMarca(loja.marca).politicas.some((p) => p.url.startsWith("/"));
    if (temCaminho && (await getSiteEnabled(tenantId))) {
      for (const p of await listarPaginas(tenantId)) if (p.situacao === "no_ar") noAr.add(p.caminho);
    }
    return politicaDaMarca(loja.marca, (caminho) => (noAr.has(caminho) ? loja.endereco(caminho) : ""));
  } catch (e) {
    console.warn(`[jornada] loja ${tenantId}: política não lida: ${e instanceof Error ? e.name : "erro"}`);
    return null;
  }
}

/** Cria na primeira vez. Duas chamadas juntas: a segunda não insere (`tenant_id` é a pk) e lê a linha da primeira. */
export async function lerSite(tenantId: string): Promise<SiteDaJornada> {
  let consent: AvisoDaLoja | null = null;
  for (let i = 0; i < TENTATIVAS_DE_CHAVE; i++) {
    const site = await lerLinha("tenant_id", tenantId);
    if (site) return site;
    consent ??= avisoDeLojaNova(await linkDaPoliticaDaLoja(tenantId));
    const { error } = await getSupabaseAdmin()
      .from(TABELA)
      .upsert({ tenant_id: tenantId, site_key: novaChaveDoSite(), consent }, { onConflict: "tenant_id", ignoreDuplicates: true });
    // `site_key` repetida: sorteia outra.
    if (error && error.code !== UNIQUE_VIOLATION) throw falha(TABELA, error);
  }
  const site = await lerLinha("tenant_id", tenantId);
  if (!site) throw new Error(`${TABELA}: não deu para criar a linha`);
  return site;
}

function limpos(hosts: string[]): string[] {
  return [...new Set(hosts.map(normalizarDominio).filter((h): h is string => h !== null))];
}

/** Grava só o que veio. Endereço passa pela mesma regra do chat do site; o que não é domínio fica de fora. */
export async function salvarSite(tenantId: string, muda: MudancaDoSite): Promise<SiteDaJornada> {
  await lerSite(tenantId);
  const linha: Partial<Linha> & { updated_at: string } = { updated_at: new Date().toISOString() };
  if (muda.dominios) linha.allowed_domains = limpos(muda.dominios);
  if (muda.checkout) linha.checkout_hosts = limpos(muda.checkout);
  if (muda.aviso) linha.consent = muda.aviso;
  if (muda.telefonesDaLoja) linha.own_keys = muda.telefonesDaLoja;
  if (muda.janelaDias !== undefined) linha.window_days = muda.janelaDias;
  if (muda.funis) linha.custom_funnels = muda.funis;
  if (muda.avisosCalados) linha.muted_alerts = muda.avisosCalados;
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .update(linha)
    .eq("tenant_id", tenantId)
    .select(COLUNAS)
    .single();
  if (error) throw falha(TABELA, error);
  esquecerJornada(tenantId);
  return paraSite(data as unknown as Linha);
}

async function lerLigada(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .select("journey_enabled")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw falha("tenant_settings", error);
  return (data as { journey_enabled?: boolean } | null)?.journey_enabled === true;
}

/** A do caminho vivo: cache de 5 min. O painel do admin lê `getJourneyEnabled`, sem cache. */
export async function jornadaLigada(tenantId: string): Promise<boolean> {
  return lembrar(ligadas, tenantId)?.valor ?? guardar(ligadas, tenantId, await lerLigada(tenantId));
}

/** `site` = o que a loja configurou na Jornada, ligada ou não; `null` = nunca teve. */
export type SituacaoDaLoja = { encerrada: boolean; site: { aviso: AvisoDaLoja; telefonesDaLoja: string[] } | null };

/** Uma leitura só, que nunca cria a linha de `journey_sites`. Até 5 min atrasada, como `jornadaLigada`. */
export async function situacaoDaLoja(tenantId: string): Promise<SituacaoDaLoja> {
  const guardada = lembrar(situacoes, tenantId);
  if (guardada) return guardada.valor;
  // `organizations.id` é o `tenant_id`.
  const { data, error } = await getSupabaseAdmin().from("organizations").select("status, journey_sites(consent, own_keys)").eq("id", tenantId).limit(1);
  // A de há pouco, mesmo vencida, diz mais que nada: quem já recusou não volta a sair por um soluço do banco.
  if (error) {
    const velha = situacoes.get(tenantId);
    if (velha) return velha.valor;
    throw falha("organizations", error);
  }
  type Site = Pick<Linha, "consent" | "own_keys">;
  const loja = (data as unknown as { status: string | null; journey_sites: Site | Site[] | null }[] | null)?.[0];
  const site = [loja?.journey_sites ?? []].flat()[0];
  // Sem status é loja de antes da coluna: ativa.
  return guardar(situacoes, tenantId, {
    encerrada: (loja?.status ?? "active") !== "active", site: site ? { aviso: site.consent, telefonesDaLoja: site.own_keys } : null,
  });
}

async function acharLoja(chave: string): Promise<SiteDaJornada | null> {
  if (CHAVE_DO_SITE_RE.test(chave)) {
    const site = await lerLinha("site_key", chave);
    return site && (await lerLigada(site.tenantId)) ? site : null;
  }
  const { data, error } = await getSupabaseAdmin().from("chat_flows").select("tenant_id").eq("public_id", chave).maybeSingle();
  if (error) throw falha("chat_flows", error);
  const tenantId = (data as { tenant_id: string } | null)?.tenant_id;
  // A liberação antes: loja desligada não ganha linha em `journey_sites`.
  return tenantId && (await lerLigada(tenantId)) ? lerSite(tenantId) : null;
}

/**
 * `gs_` ou `gw_`; `null` se torta, desconhecida ou de loja desligada. Cache de 5 min; erro de banco não entra nele.
 * `podeBuscar` só é chamado quando a chave não está no cache: é o teto de quem inventa chave para gastar banco.
 */
export async function lojaPelaChave(chave: string, podeBuscar?: () => Promise<boolean>): Promise<SiteDaJornada | null> {
  if (!CHAVE_DO_SITE_RE.test(chave) && !ID_PUBLICO_RE.test(chave)) return null;
  const guardado = lembrar(porChave, chave) ?? lembrar(semLoja, chave);
  if (guardado) return guardado.valor;
  if (podeBuscar && !(await podeBuscar())) return null;
  const site = await acharLoja(chave);
  return site ? guardar(porChave, chave, site) : guardar(semLoja, chave, null);
}

// --- Endereços da loja --------------------------------------------------------------------------

async function sitesDoChat(tenantId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("chat_flows")
    .select("allowed_domains")
    .eq("tenant_id", tenantId)
    .limit(100);
  if (error) throw falha("chat_flows", error);
  return ((data ?? []) as { allowed_domains: string[] | null }[]).flatMap((l) => l.allowed_domains ?? []);
}

/** O de links e o do site, este com o par `www.`: é nele que a etiqueta mede. */
export async function dominiosProprios(tenantId: string): Promise<string[]> {
  const dominios = await Promise.all([getCustomDomain(tenantId, "links"), getCustomDomain(tenantId, "site")]).catch(() => {
    throw falha("custom_domains", {});
  });
  return dominios
    .flatMap((d) => (d?.status === "active" ? [d.hostname, d.aliasHostname] : []))
    .filter((host): host is string => host !== null);
}

/** Os hosts da loja: sites autorizados aqui e nos chats dela, domínios próprios ativos e o host público da Girumo. */
export async function enderecosDaLoja(site: SiteDaJornada): Promise<EnderecosDaLoja> {
  const guardado = lembrar(enderecos, site.tenantId);
  if (guardado) return guardado.valor;
  const [doChat, proprios] = await Promise.all([sitesDoChat(site.tenantId), dominiosProprios(site.tenantId)]);
  const dominios = ancestraisDoChat([...site.dominios, ...doChat]).map((origem) => origem.slice("https://".length));
  dominios.push(...proprios);
  dominios.push(new URL(getPublicSiteUrl()).hostname);
  return guardar(enderecos, site.tenantId, { dominios: [...new Set(dominios)], checkout: site.checkout });
}

/** O `Origin` do navegador é de um site da loja ou da Girumo? Comparação exata, com esquema e porta. */
export async function origemAutorizadaNaLoja(site: SiteDaJornada, origin: string | null): Promise<boolean> {
  if (!origin) return false;
  if (origin === new URL(getPublicSiteUrl()).origin) return true;
  return (await enderecosDaLoja(site)).dominios.some((host) => origin === `https://${host}`);
}

/** As páginas (`host` + `caminho`) em que a loja ligou a leitura do formulário. */
export async function formulariosLigados(tenantId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("journey_pages")
    .select("host, path")
    .eq("tenant_id", tenantId)
    .eq("form", "ligado")
    .order("host")
    .order("path")
    .limit(MAX_PAGINAS);
  if (error) throw falha("journey_pages", error);
  return ((data ?? []) as { host: string; path: string }[]).map((p) => p.host + p.path);
}

/** O `loja` da configuração pública: separa as lojas no host da Girumo sem dizer o id de nenhuma. */
export function marcaDaLoja(tenantId: string): string {
  return sha256Hex(tenantId).slice(0, 8);
}
