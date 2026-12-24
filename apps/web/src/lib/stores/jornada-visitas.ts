import "server-only";

import { randomBytes } from "node:crypto";

import { JANELA_VENDA_MS } from "@/lib/integracoes/situacao-do-cadastro";
import { CODIGO_DE_NINGUEM } from "@/lib/jornada/anuncio-codigo";
import { novaChave } from "@/lib/jornada/codigo";
import type { Aparelho, ChaveDePessoa, Consentimento, FunilPronto, Superficie, TipoDaEntrada, TipoDeEvento, ViaDaLigacao } from "@/lib/jornada/tipos";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { variantesDoTelefone } from "@/lib/vendas/telefone";

/**
 * Visitas da Jornada: gravar, identificar e achar. Service-role passa por cima do RLS: o `tenant_id` explícito é a
 * proteção real. Nenhuma destas funções olha `journey_enabled`: quem confere é quem chama.
 *
 * Erro do banco sobe só com o código: a mensagem dele pode trazer a linha inteira.
 */

const DIA_MS = 24 * 3_600_000;
/** As datas da visita vêm do relógio do navegador, que o coletor aceita até 5 min adiantado. */
const FOLGA_DO_RELOGIO_MS = 5 * 60_000;
const CODIGO_RE = /^[0-9A-HJKMNP-TV-Z]{5}$/;
/** Visitantes com o mesmo código: na loja, um ou dois. O teto é para código forjado em massa. */
const MAX_DO_CODIGO = 50;

/** O corpo de `journey_ingest` (índice, "Banco do rastro"). As chaves têm o nome das colunas. */
export type CorpoDaIngestao = {
  visitor_key: string;
  visit_key: string;
  /** ISO, como todas as datas daqui. */
  at: string;
  /** `null` = quem chama não sabe (o envio de contato): o banco mantém o que tinha. */
  device: Aparelho | null;
  consent: Consentimento;
  consent_version: number | null;
  /** Quando a pessoa respondeu ao aviso. Sem ela, vale `at`; no futuro, vale agora. */
  consent_at?: string;
  origin: "etiqueta" | "servidor" | "retroativo";
  surface: Superficie;
  /** Repetida só completa campo vazio; nula não apaga; com origem, troca inteira a que era `direto`. */
  entry: null | {
    /** Nulos quando só se sabe a campanha (aviso da Yampi sem página). */
    landing_host: string | null;
    landing_path: string | null;
    referrer_host: string | null;
    utm_source: string | null;
    utm_medium: string | null;
    utm_campaign: string | null;
    utm_term: string | null;
    utm_content: string | null;
    channel: string;
    kind: TipoDaEntrada;
    campaign: string | null;
    adset: string | null;
    ad: string | null;
    ad_id: string | null;
    keyword: string | null;
    fbclid: string | null;
    gclid: string | null;
    gbraid: string | null;
    wbraid: string | null;
    ttclid: string | null;
    fbc: string | null;
    fbp: string | null;
  };
  city: string | null;
  region: string | null;
  events: {
    event_key: string;
    kind: TipoDeEvento;
    at: string;
    host: string;
    path: string;
    label: string | null;
    product: string | null;
    value: number | null;
  }[];
  pages: { host: string; path: string; funnel: FunilPronto | null; source: "auto" | "modelo" }[];
};
/** Tudo nulo: a visita já é de outro visitante, e nada foi gravado. */
export type VisitaGravada = { visitaId: string | null; visitanteId: string | null; pessoaId: string | null };
export type Identificacao = {
  /** Chave do visitante; `null` quando o contato não tem navegador (Bling). */
  visitante: string | null;
  /** Chave da visita. */
  visita: string | null;
  chaves: ChaveDePessoa[];
  via: ViaDaLigacao;
  leadId: string | null;
  quando: Date;
};
/** `visitante` e `visita` são as chaves, como `identificar` recebe. */
export type VisitanteAchado = { visitanteId: string; visitante: string; visitaId: string; visita: string; pessoaId: string | null };
export type OrigemParaCadastro = {
  pagina: string | null;
  referrer: string | null;
  utm: { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null };
  fbclid: string | null;
  fbc: string | null;
  fbp: string | null;
};

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

// --- Gravar -------------------------------------------------------------------------------------

export async function gravarPacote(tenantId: string, corpo: CorpoDaIngestao): Promise<VisitaGravada> {
  const { data, error } = await getSupabaseAdmin().rpc("journey_ingest", { p_tenant: tenantId, p_corpo: corpo });
  if (error) throw falha("journey_ingest", error);
  const linha = (data as { visit_id: string | null; visitor_id: string | null; person_id: string | null }[] | null)?.[0];
  return { visitaId: linha?.visit_id ?? null, visitanteId: linha?.visitor_id ?? null, pessoaId: linha?.person_id ?? null };
}

/** A pessoa que ficou, ou `null` quando nenhuma chave serve (só o telefone da própria loja, só chave repartida). */
export async function identificar(tenantId: string, i: Identificacao): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().rpc("journey_identify", {
    p_tenant: tenantId,
    p_visitante: i.visitante,
    p_visita: i.visita,
    p_chaves: i.chaves,
    p_via: i.via,
    p_lead: i.leadId,
    p_quando: i.quando.toISOString(),
  });
  if (error) throw falha("journey_identify", error);
  return (data as string | null) ?? null;
}

export async function esquecer(tenantId: string, pessoaId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().rpc("journey_forget", { p_tenant: tenantId, p_pessoa: pessoaId });
  if (error) throw falha("journey_forget", error);
  return data === true;
}

/** O que o visitante respondeu ao aviso, como está guardado: "só medir" dito antes vale mais que o silêncio de agora. */
export async function respostaDoVisitante(tenantId: string, visitante: string, versaoAtual?: number): Promise<Consentimento> {
  const navegador = await navegadorPelaChave(tenantId, visitante);
  if (!navegador) return "sem_resposta";
  // Com a versão, "pode" a um texto antigo não vale. "Só medir" vale sempre.
  return versaoAtual !== undefined && navegador.resposta === "pode" && navegador.versao !== versaoAtual ? "sem_resposta" : navegador.resposta;
}

export async function navegadorPelaChave(tenantId: string, visitante: string): Promise<{ resposta: Consentimento; versao: number | null; pessoaId: string | null } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("journey_visitors")
    .select("consent, consent_version, person_id")
    .eq("tenant_id", tenantId)
    .eq("visitor_key", visitante)
    .limit(1);
  if (error) throw falha("journey_visitors", error);
  const linha = (data as { consent: Consentimento; consent_version: number | null; person_id: string | null }[] | null)?.[0];
  return linha ? { resposta: linha.consent, versao: linha.consent_version, pessoaId: linha.person_id } : null;
}

/**
 * O que a pessoa disse (ou deixou de dizer) ao aviso, quando não há visita a que juntar: vira um navegador dela sem visita, que
 * não conta em relatório nenhum e é lido por quem decide o que sai. Já dito, não repete. "Pode" só de quem conferiu o cookie.
 */
export async function guardarResposta(tenantId: string, pessoaId: string, r: { resposta: Consentimento; versao: number | null; quando: Date; /** Só do "pode": quando foi dito, e em que navegador. */ dita?: Date; visitante?: string | null }): Promise<void> {
  const consent = r.resposta;
  const disse = consent !== "sem_resposta";
  const db = getSupabaseAdmin();
  const dita = (r.dita ?? r.quando).toISOString();
  // O navegador é conhecido e ainda não tem resposta: é nele que ela fica, sem criar outro.
  if (consent === "pode" && r.visitante) {
    const { data: dele, error: falhou } = await db.from("journey_visitors").update({ consent, consent_at: dita, consent_version: r.versao })
      .eq("tenant_id", tenantId).eq("visitor_key", r.visitante).eq("person_id", pessoaId).eq("consent", "sem_resposta").select("id");
    if (falhou) throw falha("journey_visitors", falhou);
    if ((dele ?? []).length > 0) return;
  }
  const base = db.from("journey_visitors").select("id").eq("tenant_id", tenantId).eq("person_id", pessoaId);
  const { data, error } = await (consent === "pode" ? base.eq("consent", consent).eq("consent_version", r.versao ?? 0) : disse ? base.eq("consent", consent) : base).limit(1);
  if (error) throw falha("journey_visitors", error);
  if ((data ?? []).length > 0) return;
  const em = r.quando.toISOString();
  const { error: erro } = await db.from("journey_visitors").insert({
    tenant_id: tenantId, visitor_key: novaChave(randomBytes), person_id: pessoaId, person_via: "formulario", person_at: em, consent,
    consent_at: disse ? dita : null, consent_version: disse ? r.versao : null, first_seen_at: em, last_seen_at: em,
  });
  if (erro) throw falha("journey_visitors", erro);
}

// --- Achar --------------------------------------------------------------------------------------

const COLUNAS_DA_VISITA = "id, visit_key, visitor_id, person_id";
type LinhaDaVisita = { id: string; visit_key: string; visitor_id: string; person_id: string | null };

function achado(v: LinhaDaVisita, chaves: Map<string, string>): VisitanteAchado | null {
  const visitante = chaves.get(v.visitor_id);
  return visitante ? { visitanteId: v.visitor_id, visitante, visitaId: v.id, visita: v.visit_key, pessoaId: v.person_id } : null;
}

/**
 * Nos 30 dias antes de `ate`: primeiro quem tocou no WhatsApp, depois a visita mais recente. Dois visitantes no mesmo
 * degrau: `null`. O código é curto, repete por acaso e dá para imitar; empate não serve de prova.
 */
export async function visitantePeloCodigo(tenantId: string, codigo: string, ate: Date): Promise<VisitanteAchado | null> {
  const code = codigo.toUpperCase();
  if (!CODIGO_RE.test(code) || code === CODIGO_DE_NINGUEM) return null;
  const db = getSupabaseAdmin();
  const de = new Date(ate.getTime() - 30 * DIA_MS).toISOString();
  const fim = new Date(ate.getTime() + FOLGA_DO_RELOGIO_MS).toISOString();
  const { data, error } = await db
    .from("journey_visitors")
    .select("id, visitor_key")
    .eq("tenant_id", tenantId)
    .eq("code", code)
    .gte("last_seen_at", de)
    .lte("first_seen_at", fim)
    .order("last_seen_at", { ascending: false })
    .limit(MAX_DO_CODIGO);
  if (error) throw falha("journey_visitors", error);
  const chaves = new Map(((data ?? []) as { id: string; visitor_key: string }[]).map((g) => [g.id, g.visitor_key]));
  if (chaves.size === 0) return null;

  const visitas = () => db.from("journey_visits").select(COLUNAS_DA_VISITA).eq("tenant_id", tenantId).in("visitor_id", [...chaves.keys()]);
  const tocaram = () => visitas().gte("whatsapp_at", de).lte("whatsapp_at", fim).order("whatsapp_at", { ascending: false }).limit(1);
  const vieram = () => visitas().gte("last_at", de).lte("started_at", fim).order("last_at", { ascending: false }).limit(1);
  for (const degrau of [tocaram, vieram]) {
    const primeira = await degrau();
    if (primeira.error) throw falha("journey_visits", primeira.error);
    const visita = (primeira.data as LinhaDaVisita[] | null)?.[0];
    if (!visita) continue;
    const outro = await degrau().neq("visitor_id", visita.visitor_id);
    if (outro.error) throw falha("journey_visits", outro.error);
    return (outro.data ?? []).length > 0 ? null : achado(visita, chaves);
  }
  return null;
}

/** O visitante com este `_fbp` nas 24 horas antes de `em`; dois, o mais recente. */
export async function visitantePeloFbp(tenantId: string, fbp: string, em: Date): Promise<VisitanteAchado | null> {
  if (!fbp) return null;
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("journey_visits")
    .select(COLUNAS_DA_VISITA)
    .eq("tenant_id", tenantId)
    .eq("fbp", fbp)
    .gte("last_at", new Date(em.getTime() - DIA_MS).toISOString())
    .lte("started_at", new Date(em.getTime() + FOLGA_DO_RELOGIO_MS).toISOString())
    .order("last_at", { ascending: false })
    .limit(1);
  if (error) throw falha("journey_visits", error);
  const visita = (data as LinhaDaVisita[] | null)?.[0];
  if (!visita) return null;
  const dono = await db.from("journey_visitors").select("id, visitor_key").eq("tenant_id", tenantId).eq("id", visita.visitor_id).limit(1);
  if (dono.error) throw falha("journey_visitors", dono.error);
  return achado(visita, new Map(((dono.data ?? []) as { id: string; visitor_key: string }[]).map((g) => [g.id, g.visitor_key])));
}

// --- A origem do cadastro -----------------------------------------------------------------------

type Utms = { utm_source: string | null; utm_medium: string | null; utm_campaign: string | null; utm_content: string | null; utm_term: string | null };
const UTMS = "utm_source, utm_medium, utm_campaign, utm_content, utm_term";

function utmDe(l: Utms): OrigemParaCadastro["utm"] {
  return { source: l.utm_source, medium: l.utm_medium, campaign: l.utm_campaign, content: l.utm_content, term: l.utm_term };
}

async function daUltimaVisita(tenantId: string, visitante: string): Promise<OrigemParaCadastro | null> {
  const db = getSupabaseAdmin();
  const dono = await db.from("journey_visitors").select("id").eq("tenant_id", tenantId).eq("visitor_key", visitante).limit(1);
  if (dono.error) throw falha("journey_visitors", dono.error);
  const id = (dono.data as { id: string }[] | null)?.[0]?.id;
  if (!id) return null;
  const { data, error } = await db
    .from("journey_visits")
    .select(`landing_host, landing_path, referrer_host, ${UTMS}, gclid, fbclid, fbc, fbp`)
    .eq("tenant_id", tenantId)
    .eq("visitor_id", id)
    // Visita sem origem lida ainda tem `kind` nulo e fica de fora também.
    .neq("kind", "direto")
    .order("started_at", { ascending: false })
    .limit(1);
  if (error) throw falha("journey_visits", error);
  type Visita = Utms & { landing_host: string | null; landing_path: string | null; referrer_host: string | null; gclid: string | null } & Pick<OrigemParaCadastro, "fbclid" | "fbc" | "fbp">;
  const v = (data as unknown as Visita[] | null)?.[0];
  if (!v) return null;
  // `site_captures` não tem coluna de `gclid`: a tela de hoje o lê da `page_url`.
  const clique = v.gclid ? `?gclid=${encodeURIComponent(v.gclid)}` : "";
  return {
    pagina: v.landing_host ? `https://${v.landing_host}${v.landing_path ?? "/"}${clique}` : null,
    referrer: v.referrer_host ? `https://${v.referrer_host}` : null,
    utm: utmDe(v),
    fbclid: v.fbclid,
    fbc: v.fbc,
    fbp: v.fbp,
  };
}

type Anterior = { em: number; origem: OrigemParaCadastro };

async function doCadastroDoSite(tenantId: string, coluna: "phone_key" | "email_hash", chave: string, de: string): Promise<Anterior | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("site_captures")
    .select(`created_at, page_url, referrer, ${UTMS}, fbclid, fbc, fbp`)
    .eq("tenant_id", tenantId)
    .eq(coluna, chave)
    .is("forgotten_at", null)
    .gte("created_at", de)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1);
  if (error) throw falha("site_captures", error);
  type Linha = Utms & { created_at: string; page_url: string | null } & Pick<OrigemParaCadastro, "referrer" | "fbclid" | "fbc" | "fbp">;
  const l = (data as unknown as Linha[] | null)?.[0];
  if (!l) return null;
  const origem = { pagina: l.page_url, referrer: l.referrer, utm: utmDe(l), fbclid: l.fbclid, fbc: l.fbc, fbp: l.fbp };
  return { em: Date.parse(l.created_at), origem };
}

/** `attribution_report` também conta o cadastro feito em página da Girumo (`lp_captures`). */
async function doCadastroDaPagina(tenantId: string, whatsapp: string, de: string): Promise<Anterior | null> {
  // `lp_contacts.whatsapp` é E.164: das variantes, só as com o 55, com e sem o nono dígito.
  const numeros = (variantesDoTelefone(whatsapp) ?? []).filter((v) => v.length >= 12).map((v) => `+${v}`);
  if (numeros.length === 0) return null;
  const db = getSupabaseAdmin();
  const contatos = await db.from("lp_contacts").select("id").eq("tenant_id", tenantId).in("whatsapp", numeros).limit(numeros.length);
  if (contatos.error) throw falha("lp_contacts", contatos.error);
  const ids = ((contatos.data ?? []) as { id: string }[]).map((c) => c.id);
  if (ids.length === 0) return null;
  const { data, error } = await db
    .from("lp_captures")
    .select(`created_at, referrer, ${UTMS}, fbclid`)
    .eq("tenant_id", tenantId)
    .in("contact_id", ids)
    .is("forgotten_at", null)
    .gte("created_at", de)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1);
  if (error) throw falha("lp_captures", error);
  type Linha = Utms & { created_at: string } & Pick<OrigemParaCadastro, "referrer" | "fbclid">;
  const l = (data as unknown as Linha[] | null)?.[0];
  if (!l) return null;
  return { em: Date.parse(l.created_at), origem: { pagina: null, referrer: l.referrer, utm: utmDe(l), fbclid: l.fbclid, fbc: null, fbp: null } };
}

/** O e-mail digitado pode ser de outra pessoa: do cadastro achado só por ele passa a campanha, nunca clique ou cookie. */
function soCampanha(a: Anterior | null): Anterior | null {
  return a && { em: a.em, origem: { pagina: null, referrer: null, utm: a.origem.utm, fbclid: null, fbc: null, fbp: null } };
}

/** O mais novo; empate fica com o primeiro da lista. */
function maisNovo(lista: (Anterior | null)[]): Anterior | null {
  return lista.reduce((a, b) => (b && (!a || b.em > a.em) ? b : a), null);
}

/**
 * UTM, cliques e página da última visita não direta do visitante, para a linha nova de `site_captures`.
 *
 * Os relatórios de hoje (`attribution_report`, `origemDaVenda`) usam o cadastro mais novo da pessoa, pelo telefone ou
 * pelo e-mail: uma linha nova sem campanha apagaria o anúncio que trouxe a cliente. Por isso, com `pessoa`, visita que
 * não traz campanha (ou nenhuma) cede a vez ao último cadastro dela, se ele tiver campanha, na janela da venda. Toda
 * porta que grava a linha deve passar a pessoa.
 */
export async function origemParaCadastro(
  tenantId: string,
  visitante: string,
  pessoa?: { whatsapp: string; emailHash?: string | null },
): Promise<OrigemParaCadastro | null> {
  const chave = pessoa ? chaveDoTelefone(pessoa.whatsapp) : null;
  if (!pessoa || !chave) return daUltimaVisita(tenantId, visitante);
  const de = new Date(Date.now() - JANELA_VENDA_MS).toISOString();
  const [visita, porTelefone, porEmail, pagina] = await Promise.all([
    daUltimaVisita(tenantId, visitante),
    doCadastroDoSite(tenantId, "phone_key", chave, de),
    pessoa.emailHash ? doCadastroDoSite(tenantId, "email_hash", pessoa.emailHash, de) : null,
    doCadastroDaPagina(tenantId, pessoa.whatsapp, de),
  ]);
  const site = porTelefone?.origem;
  const anterior = maisNovo([porTelefone, soCampanha(porEmail), pagina])?.origem ?? null;
  const origem = visita && (visita.utm.campaign || !anterior?.utm.campaign) ? visita : anterior;
  if (!origem) return null;
  // Os cookies do Meta são do navegador, e o Purchase do Bling os lê do cadastro mais novo. O `fbc` é de um clique: o
  // antigo não vale para um clique novo.
  return { ...origem, fbc: origem.fbc ?? (origem.fbclid ? null : (site?.fbc ?? null)), fbp: origem.fbp ?? site?.fbp ?? null };
}

export type CadastroDoFormulario = {
  /** O id do envio: repetir não cria outra linha. */
  eventId: string;
  /** E.164. */
  whatsapp: string;
  /** A página do formulário, para quando a origem não traz a de entrada. */
  pagina: string;
  origem: OrigemParaCadastro | null;
};

/** Uma linha de `site_captures` com `source = 'form'`. Nunca recebe IP, user-agent, nome nem e-mail. */
export async function gravarCadastroDoFormulario(tenantId: string, c: CadastroDoFormulario): Promise<void> {
  const o = c.origem;
  const { error } = await getSupabaseAdmin()
    .from("site_captures")
    .upsert(
      {
        tenant_id: tenantId,
        source: "form",
        event_id: c.eventId,
        whatsapp: c.whatsapp,
        page_url: o?.pagina ?? c.pagina,
        referrer: o?.referrer ?? null,
        utm_source: o?.utm.source ?? null,
        utm_medium: o?.utm.medium ?? null,
        utm_campaign: o?.utm.campaign ?? null,
        utm_content: o?.utm.content ?? null,
        utm_term: o?.utm.term ?? null,
        fbclid: o?.fbclid ?? null,
        fbc: o?.fbc ?? null,
        fbp: o?.fbp ?? null,
      },
      { onConflict: "tenant_id,event_id", ignoreDuplicates: true },
    );
  if (error) throw falha("site_captures", error);
}

const REPETIDO_MS = 30 * 60_000;

type LinhaRepetida = Utms & { id: string; source: string; page_url: string | null; referrer: string | null; fbclid: string | null };

const temCliqueNaPagina = (l: LinhaRepetida): boolean => /[?&](gclid|fbclid)=/.test(l.page_url ?? "");
const temOrigem = (l: LinhaRepetida): boolean => !!(l.utm_source || l.utm_campaign || l.fbclid || l.referrer || temCliqueNaPagina(l));

/** A página do anúncio, com o `gclid`; o `fbclid` depende da resposta ao aviso e não passa de uma linha para a outra. */
function semFbclid(pagina: string | null): string | null {
  try {
    const u = new URL(pagina ?? "");
    if (!u.searchParams.has("fbclid")) return pagina;
    u.searchParams.delete("fbclid");
    return u.href;
  } catch {
    return pagina;
  }
}

/**
 * O mesmo telefone pelas duas portas em 30 minutos: o servidor da loja (`POST /api/integracoes/cadastro`) e o formulário
 * do site. Fica a linha do servidor, que tem o link do grupo e o `cid`. A origem do formulário passa para ela em bloco
 * (UTM, página e referrer) quando só ele tem campanha, ou quando ela não trouxe origem nenhuma; clique e cookie, nunca.
 *
 * As duas portas gravam primeiro e chamam isto depois. O normal é as duas chegarem juntas: quem termina por último já vê
 * as duas linhas, sem trava. Por isso `tirarCliques` é uma pergunta, feita só depois de ver a linha do formulário: a essa
 * altura a resposta do contato já está gravada. Com `true`, a linha que fica perde o que iria à Meta.
 */
export async function juntarCadastroRepetido(tenantId: string, whatsapp: string, tirarCliques: () => Promise<boolean>): Promise<void> {
  const chave = chaveDoTelefone(whatsapp);
  if (!chave) return;
  const db = getSupabaseAdmin();
  const de = new Date(Date.now() - REPETIDO_MS).toISOString();
  const { data, error } = await db
    .from("site_captures")
    .select(`id, source, ${UTMS}, page_url, referrer, fbclid`)
    .eq("tenant_id", tenantId)
    .eq("phone_key", chave)
    .in("source", ["site", "form"])
    .gte("created_at", de)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);
  if (error) throw falha("site_captures", error);
  const linhas = (data ?? []) as unknown as LinhaRepetida[];
  const doSite = linhas.find((l) => l.source === "site");
  const doFormulario = linhas.filter((l) => l.source === "form");
  if (!doSite || doFormulario.length === 0) return;

  const comCampanha = doSite.utm_campaign ? undefined : doFormulario.find((l) => l.utm_campaign);
  const melhor = comCampanha ?? (temOrigem(doSite) ? undefined : doFormulario.find(temOrigem));
  const muda: Record<string, string | null> = {};
  if (melhor) {
    const { utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer } = melhor;
    Object.assign(muda, { utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer, page_url: semFbclid(melhor.page_url) });
  }
  if (await tirarCliques()) {
    const pagina = melhor ? melhor.page_url : doSite.page_url;
    Object.assign(muda, { fbclid: null, fbc: null, fbp: null, page_url: pagina?.split(/[?#]/, 1)[0] ?? null });
  }
  // Antes de apagar: se cair no meio, a origem ainda está numa das duas.
  if (Object.keys(muda).length > 0) {
    const { error: erro } = await db.from("site_captures").update(muda).eq("tenant_id", tenantId).eq("id", doSite.id);
    if (erro) throw falha("site_captures", erro);
  }
  const { error: erroAoApagar } = await db
    .from("site_captures")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("source", "form")
    .in("id", doFormulario.map((l) => l.id));
  if (erroAoApagar) throw falha("site_captures", erroAoApagar);
}
