import "server-only";

import { APARENCIA_PADRAO, ID_PUBLICO_RE, ajustesSchema, aparenciaSchema, roteiroSchema } from "@/lib/chat/schema";
import type { Ajustes, Aparencia, ChatFlow } from "@/lib/chat/tipos";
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
