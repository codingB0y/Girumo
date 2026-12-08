import "server-only";

import { gerarIdPublico } from "@/lib/chat/id-publico";
import { contagemDoRoteiro, MAX_CHATS_POR_LOJA, type ChatDoPainel, type ResumoDoChat, type SituacaoDoChat } from "@/lib/chat/painel";
import { AJUSTES_PADRAO, APARENCIA_PADRAO, ID_PUBLICO_RE, ajustesSchema, aparenciaSchema, roteiroSchema } from "@/lib/chat/schema";
import { mesmoRoteiro, pendenciasParaPublicar } from "@/lib/chat/publicar";
import type { Ajustes, Aparencia, ChatFlow, Pendencia } from "@/lib/chat/tipos";
import { podePublicar } from "@/lib/chat/validar";
import { humanizeName } from "@/lib/email/invite-copy";
import { lerPublicadaDaLoja } from "@/lib/stores/bio-pages";
import { getOrganizationProfile } from "@/lib/stores/organization-profile";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Chats do site (`chat_flows`, `chat_flow_versions`). Service-role passa por cima do RLS: o filtro
 * `tenant_id` é a proteção real, e toda query leva o seu. As únicas leituras sem loja são as duas
 * entradas por id público (`chatPublicado`, `chatParaTeste`): o id é único no banco, no máximo uma
 * linha casa, e o `tenant_id` dela passa a valer dali em diante.
 */

const CHATS = "chat_flows";
const VERSOES = "chat_flow_versions";
const COLUNAS = "id, tenant_id, public_id, status, draft, published_version, appearance, settings, allowed_domains, campaign_id";
const CACHE_MS = 60_000;
const MAX_ENTRADAS = 500;

export type ChatPublicado = {
  id: string;
  tenantId: string;
  publicId: string;
  versao: number;
  roteiro: ChatFlow;
  aparencia: Aparencia;
  ajustes: Ajustes;
  dominios: string[];
  campaignId: string | null;
  nomeDaLoja: string;
};

type Linha = {
  id: string;
  tenant_id: string;
  public_id: string;
  status: "draft" | "published" | "paused";
  draft: unknown;
  published_version: number | null;
  appearance: unknown;
  settings: unknown;
  allowed_domains: string[] | null;
  campaign_id: string | null;
};

/** Por id público. Guarda também o "não existe": id inventado não vira uma consulta por pedido. */
const cache = new Map<string, { ate: number; valor: ChatPublicado | null }>();
/** `<loja>:<id do chat>` → id público. O id público nunca muda, então não vence. */
const idsPublicos = new Map<string, string>();

function guardar<V>(mapa: Map<string, V>, chave: string, valor: V): void {
  if (!mapa.has(chave) && mapa.size >= MAX_ENTRADAS) mapa.delete(mapa.keys().next().value as string);
  mapa.set(chave, valor);
}

async function linhaPorIdPublico(publicId: string): Promise<Linha | null> {
  const { data, error } = await getSupabaseAdmin().from(CHATS).select(COLUNAS).eq("public_id", publicId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Linha | null) ?? null;
}

async function chatLigado(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .select("chat_enabled")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.chat_enabled === true;
}

/** Metade das `organizations.name` guarda o e-mail de quem criou a conta: mesma regra de `lib/rastreio/loja.ts`. */
async function nomeDaLoja(tenantId: string): Promise<string> {
  const [perfil, bio] = await Promise.all([getOrganizationProfile(tenantId), lerPublicadaDaLoja(tenantId)]);
  return bio?.documento.perfil.nome.trim() || humanizeName(perfil.storeName) || "Loja";
}

function lerRoteiro(bruto: unknown, onde: string): ChatFlow | null {
  const lido = roteiroSchema.safeParse(bruto);
  if (lido.success) return lido.data as ChatFlow;
  console.error(`[chat] roteiro fora do formato: ${onde}`);
  return null;
}

async function montar(l: Linha, roteiro: ChatFlow, versao: number): Promise<ChatPublicado | null> {
  // Ajustes fora do formato derrubam o chat (o destino mora ali); aparência fora do formato cai no padrão.
  const ajustes = ajustesSchema.safeParse(l.settings ?? {});
  if (!ajustes.success) {
    console.error(`[chat] ajustes fora do formato: chat ${l.id} da loja ${l.tenant_id}`);
    return null;
  }
  const aparencia = aparenciaSchema.safeParse(l.appearance ?? {});
  return {
    id: l.id,
    tenantId: l.tenant_id,
    publicId: l.public_id,
    versao,
    roteiro,
    aparencia: (aparencia.success ? aparencia.data : APARENCIA_PADRAO) as Aparencia,
    ajustes: ajustes.data as Ajustes,
    dominios: l.allowed_domains ?? [],
    campaignId: l.campaign_id,
    nomeDaLoja: await nomeDaLoja(l.tenant_id),
  };
}

async function lerPublicado(publicId: string): Promise<ChatPublicado | null> {
  const l = await linhaPorIdPublico(publicId);
  if (!l || l.status !== "published" || l.published_version === null) return null;
  const [ligado, roteiro] = await Promise.all([
    chatLigado(l.tenant_id),
    roteiroDaVersao(l.tenant_id, l.id, l.published_version),
  ]);
  if (!ligado || !roteiro) return null;
  return montar(l, roteiro, l.published_version);
}

/**
 * Publicado, não pausado, loja com `chat_enabled`. Cache de 60 s em memória, por instância: o painel
 * chama `esquecerChat` ao salvar, e as outras instâncias alcançam em até 60 s. Erro de banco não entra
 * no cache: sobe para quem chamou.
 */
export async function chatPublicado(publicId: string): Promise<ChatPublicado | null> {
  if (!ID_PUBLICO_RE.test(publicId)) return null;
  const guardado = cache.get(publicId);
  if (guardado && guardado.ate > Date.now()) return guardado.valor;
  const valor = await lerPublicado(publicId);
  guardar(cache, publicId, { ate: Date.now() + CACHE_MS, valor });
  return valor;
}

/** Rascunho, para a conversa de teste. `versao` vem 0. Sem cache: o lojista testa o que acabou de salvar. */
export async function chatParaTeste(publicId: string): Promise<ChatPublicado | null> {
  if (!ID_PUBLICO_RE.test(publicId)) return null;
  const l = await linhaPorIdPublico(publicId);
  if (!l || !(await chatLigado(l.tenant_id))) return null;
  const roteiro = lerRoteiro(l.draft, `rascunho do chat ${l.id}`);
  return roteiro ? montar(l, roteiro, 0) : null;
}

/** O roteiro que a visita viu. Versão é imutável (`chat_publicar` só insere). */
export async function roteiroDaVersao(tenantId: string, flowId: string, versao: number): Promise<ChatFlow | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(VERSOES)
    .select("flow")
    .eq("tenant_id", tenantId)
    .eq("flow_id", flowId)
    .eq("version", versao)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? lerRoteiro((data as { flow: unknown }).flow, `versão ${versao} do chat ${flowId}`) : null;
}

/**
 * O chat de uma sessão (`passo` e `concluir`): a sessão guarda o id interno e a loja. Acha o id público
 * com o `tenant_id` e segue por `chatPublicado`, então vale o mesmo cache e a mesma regra (pausado ou
 * loja desligada → `null`).
 */
export async function chatDaSessao(tenantId: string, flowId: string): Promise<ChatPublicado | null> {
  const chave = `${tenantId}:${flowId}`;
  let publicId = idsPublicos.get(chave);
  if (!publicId) {
    const { data, error } = await getSupabaseAdmin()
      .from(CHATS)
      .select("public_id")
      .eq("tenant_id", tenantId)
      .eq("id", flowId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    publicId = (data as { public_id: string }).public_id;
    guardar(idsPublicos, chave, publicId);
  }
  const chat = await chatPublicado(publicId);
  return chat && chat.tenantId === tenantId && chat.id === flowId ? chat : null;
}

/** Toda gravação do painel que muda o que a visita vê chama isto (PR 7 em diante). */
export function esquecerChat(publicId: string): void {
  cache.delete(publicId);
}

// ---------------------------------------------------------------- painel (PR 7)

const COLUNAS_DA_LISTA = "id, public_id, name, status, draft, published_version, allowed_domains, created_at, updated_at";
const COLUNAS_DO_PAINEL =
  "id, public_id, name, status, draft, published_version, appearance, settings, allowed_domains, campaign_id, rev, created_at, updated_at";
const UNIQUE_VIOLATION = "23505";
/** Inserts antes de desistir do id público. Com 36^16 ids, a segunda tentativa já é teoria. */
const TENTATIVAS_DE_ID = 5;

type LinhaDoPainel = {
  id: string;
  public_id: string;
  name: string;
  status: SituacaoDoChat;
  draft: unknown;
  published_version: number | null;
  appearance?: unknown;
  settings?: unknown;
  allowed_domains: string[] | null;
  campaign_id?: string | null;
  rev?: number;
  created_at: string;
  updated_at: string;
};

function paraResumo(l: LinhaDoPainel): ResumoDoChat {
  return {
    id: l.id,
    publicId: l.public_id,
    nome: l.name,
    situacao: l.status,
    versaoPublicada: l.published_version,
    dominios: l.allowed_domains ?? [],
    ...contagemDoRoteiro(l.draft),
    criadoEm: l.created_at,
    atualizadoEm: l.updated_at,
    numeros: null,
  };
}

/**
 * Rascunho fora da forma não abre o editor: o `PATCH` só grava o que passa no `roteiroSchema`, então isso
 * só acontece se a forma apertar depois. Erro com o id no log, nunca um roteiro vazio que o salvar gravaria.
 */
function paraChatDoPainel(l: LinhaDoPainel): ChatDoPainel {
  const rascunho = roteiroSchema.safeParse(l.draft);
  if (!rascunho.success) throw new Error(`rascunho fora do formato: chat ${l.id}`);
  const aparencia = aparenciaSchema.safeParse(l.appearance ?? {});
  const ajustes = ajustesSchema.safeParse(l.settings ?? {});
  return {
    id: l.id,
    publicId: l.public_id,
    nome: l.name,
    situacao: l.status,
    versaoPublicada: l.published_version,
    rev: l.rev ?? 1,
    rascunho: rascunho.data as ChatFlow,
    // Fora do formato cai no padrão: o painel mostra o padrão e o próximo salvar conserta.
    aparencia: (aparencia.success ? aparencia.data : APARENCIA_PADRAO) as Aparencia,
    ajustes: (ajustes.success ? ajustes.data : AJUSTES_PADRAO) as Ajustes,
    dominios: l.allowed_domains ?? [],
    campaignId: l.campaign_id ?? null,
    criadoEm: l.created_at,
    atualizadoEm: l.updated_at,
  };
}

/** "Seus chats": os da loja, do mais novo para o mais velho. `numeros` vem `null` (o PR 10 preenche). */
export async function listarChats(tenantId: string): Promise<ResumoDoChat[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(CHATS)
    .select(COLUNAS_DA_LISTA)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(MAX_CHATS_POR_LOJA);
  if (error) throw new Error(error.message);
  return ((data ?? []) as LinhaDoPainel[]).map(paraResumo);
}

/** Quantos chats a loja tem (o teto de `MAX_CHATS_POR_LOJA` do `POST`). */
export async function contarChats(tenantId: string): Promise<number> {
  const { count, error } = await getSupabaseAdmin()
    .from(CHATS)
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * Rascunho novo. O id público nasce aqui; colisão no unique (`23505` em `chat_flows_public_id_key`) gera
 * outro. `roteiro` tem de ser uma cópia: `MODELOS[i].roteiro` é compartilhado (PR 2).
 */
export async function criarChat(
  tenantId: string,
  n: { nome: string; roteiro: ChatFlow; criadoPor: string | null },
): Promise<{ id: string; publicId: string }> {
  for (let i = 0; i < TENTATIVAS_DE_ID; i++) {
    const publicId = gerarIdPublico();
    const agora = new Date().toISOString();
    const { data, error } = await getSupabaseAdmin()
      .from(CHATS)
      .insert({
        tenant_id: tenantId,
        public_id: publicId,
        name: n.nome,
        status: "draft",
        draft: n.roteiro,
        appearance: APARENCIA_PADRAO,
        settings: AJUSTES_PADRAO,
        created_by: n.criadoPor,
        created_at: agora,
        updated_at: agora,
      })
      .select("id, public_id")
      .single();
    if (!error) {
      const l = data as { id: string; public_id: string };
      return { id: l.id, publicId: l.public_id };
    }
    if (error.code === UNIQUE_VIOLATION && `${error.message} ${error.details ?? ""}`.includes("chat_flows_public_id_key")) continue;
    throw new Error(error.message);
  }
  throw new Error(`id público: ${TENTATIVAS_DE_ID} colisões seguidas`);
}

/** O chat inteiro para o editor. `null` = não existe ou é de outra loja (a rota responde 404 nos dois). */
export async function chatDaLoja(tenantId: string, id: string): Promise<ChatDoPainel | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(CHATS)
    .select(COLUNAS_DO_PAINEL)
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? paraChatDoPainel(data as LinhaDoPainel) : null;
}

/** O que o `PATCH` grava. `situacao` só `published` ↔ `paused` (a rota confere antes). */
export type MudancaDoChat = {
  nome?: string;
  rascunho?: ChatFlow;
  aparencia?: Aparencia;
  ajustes?: Ajustes;
  dominios?: string[];
  campaignId?: string | null;
  situacao?: "published" | "paused";
};

/**
 * Trava otimista: o `UPDATE` leva `rev=eq.<lido>` e grava `rev + 1`; nenhuma linha → `{ ok: false }`
 * (outra pessoa salvou, ou o chat sumiu). Mudar a situação leva também `published_version=not.is.null`:
 * chat nunca publicado não pausa nem "volta" para no ar, nem em corrida com a conferência da rota.
 */
export async function salvarChat(
  tenantId: string,
  id: string,
  rev: number,
  m: MudancaDoChat,
): Promise<{ ok: true; rev: number } | { ok: false }> {
  const campos: Record<string, unknown> = { rev: rev + 1, updated_at: new Date().toISOString() };
  if (m.nome !== undefined) campos.name = m.nome;
  if (m.rascunho !== undefined) campos.draft = m.rascunho;
  if (m.aparencia !== undefined) campos.appearance = m.aparencia;
  if (m.ajustes !== undefined) campos.settings = m.ajustes;
  if (m.dominios !== undefined) campos.allowed_domains = m.dominios;
  if (m.campaignId !== undefined) campos.campaign_id = m.campaignId;
  if (m.situacao !== undefined) campos.status = m.situacao;
  let q = getSupabaseAdmin().from(CHATS).update(campos).eq("tenant_id", tenantId).eq("id", id).eq("rev", rev);
  if (m.situacao !== undefined) q = q.not("published_version", "is", null);
  const { data, error } = await q.select("rev").maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { ok: true, rev: (data as { rev: number }).rev } : { ok: false };
}

/**
 * Apaga só rascunho nunca publicado: o `DELETE` leva `status=eq.draft` e `published_version=is.null` no
 * próprio comando. Chat publicado tem versões e conversas (cascade) e cadastros apontando para elas.
 * `false` = nada apagado (sumiu, é de outra loja ou já foi publicado).
 */
export async function excluirChat(tenantId: string, id: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(CHATS)
    .delete()
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", "draft")
    .is("published_version", null)
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

// ---------------------------------------------------------------- publicar (PR 8)

/** O que a rota `publicar` traduz em 200, 404, 409 e 422. */
export type ResultadoDoPublicar =
  | { tipo: "ok"; versao: number; rev: number; nova: boolean; publicId: string }
  | { tipo: "nao_encontrado" }
  | { tipo: "rev" }
  | { tipo: "pendencias"; pendencias: Pendencia[] };

/**
 * Publicar (PR 8). O `rev` é conferido duas vezes: aqui, com o lido por `chatDaLoja` (resposta rápida, sem
 * ler a versão no ar), e de novo dentro da RPC `chat_publicar` (`p_rev`), sob a trava de linha. É a segunda que
 * vale: um salvar que chegue entre a leitura e a RPC faz a RPC levantar `rev_conflito` sem gravar nada, em vez
 * de publicar o rascunho velho por cima. A RPC grava `rev + 1`. Pendência de erro (roteiro ou ajustes) não chama
 * a RPC. Rascunho igual à versão no ar também não: devolve a versão de agora com `nova: false`, sem gravar.
 * Quem chama faz `esquecerChat(publicId)` só quando `nova` (a rota, como no `PATCH`).
 */
export async function publicarChat(tenantId: string, id: string, rev: number, por: string | null): Promise<ResultadoDoPublicar> {
  const atual = await chatDaLoja(tenantId, id);
  if (!atual) return { tipo: "nao_encontrado" };
  if (atual.rev !== rev) return { tipo: "rev" };
  const pendencias = pendenciasParaPublicar(atual);
  if (!podePublicar(pendencias)) return { tipo: "pendencias", pendencias };
  if (atual.versaoPublicada !== null) {
    const noAr = await roteiroDaVersao(tenantId, id, atual.versaoPublicada);
    if (noAr && mesmoRoteiro(noAr, atual.rascunho)) {
      return { tipo: "ok", versao: atual.versaoPublicada, rev: atual.rev, nova: false, publicId: atual.publicId };
    }
  }
  const { data, error } = await getSupabaseAdmin().rpc("chat_publicar", {
    p_tenant: tenantId,
    p_flow: id,
    p_roteiro: atual.rascunho,
    p_por: por,
    p_rev: rev,
  });
  if (error) {
    if (error.message === "chat_nao_encontrado") return { tipo: "nao_encontrado" };
    if (error.message === "rev_conflito") return { tipo: "rev" };
    throw new Error(error.message);
  }
  const versao = Number(data);
  if (!Number.isInteger(versao) || versao < 1) throw new Error(`chat_publicar devolveu ${String(data)}: chat ${id}`);
  return { tipo: "ok", versao, rev: rev + 1, nova: true, publicId: atual.publicId };
}
