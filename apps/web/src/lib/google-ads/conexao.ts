import "server-only";

import { randomBytes, timingSafeEqual } from "node:crypto";

import { hasPermission, type TenantRole } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { abrir, chaveDeIntegracoes, selar } from "@/lib/security/secret-box";
import { chatDaLoja } from "@/lib/stores/chat-flows";
import { hashDoEstado } from "@/lib/stores/bling-oauth-states";
import {
  apagarConexao,
  conexaoDaLoja,
  contextoDoRefreshGoogle,
  outraLojaUsaOLogin,
  salvarConexao,
} from "@/lib/stores/googleads-conexoes";
import {
  consumirEstadoOAuthGoogle,
  cookieDoEstadoGoogle,
  criarEstadoOAuthGoogle,
} from "@/lib/stores/googleads-oauth-states";
import { contasComLista } from "@/lib/stores/jornada-publicos";
import { getChatEnabled, getJourneyEnabled } from "@/lib/stores/tenant-settings";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  credenciaisGoogle,
  emailDoIdToken,
  ErroOAuthGoogle,
  faltaEscopo,
  revogarToken,
  trocarCodigo,
  urlDeAutorizacao,
} from "./oauth";
import type { EstadoDoGoogleAds, ErroDoGoogleAds, MotivoDoRetornoGoogle } from "./contrato";
import { TEXTO_DO_ERRO_DO_GOOGLE_ADS } from "./textos";

/**
 * Começar, concluir e desfazer a conexão com o Google Ads (molde: `lib/melhor-envio/conexao.ts`). As rotas são
 * finas; a regra mora aqui, com as dependências injetáveis. Nada de token, code, state, cookie ou segredo em
 * log ou resposta.
 */

/** Entre o clique e o retorno vem o login no Google: 10 min, como o do Bling. */
const VALIDADE_S = 600;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mesmo corpo de `CHAT_DISABLED` (lib/chat/painel-api); aqui literal para não puxar o contexto de rota (next/headers) para a lib. */
export const CHAT_DESLIGADO = { error: "O Chat do site não está liberado para esta loja.", code: "chat_disabled" };

/** O Google Ads serve ao Chat do site e à Jornada: basta um dos dois liberado. */
export async function googleAdsLiberado(
  tenantId: string,
  deps: { chat: typeof getChatEnabled; jornada: typeof getJourneyEnabled } = { chat: getChatEnabled, jornada: getJourneyEnabled },
): Promise<boolean> {
  return (await deps.chat(tenantId)) || (await deps.jornada(tenantId));
}

/** Entre o clique e o retorno a pessoa pode ter perdido o papel ou saído da loja. */
async function papelNaLoja(tenantId: string, userId: string): Promise<TenantRole | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("memberships")
    .select("role")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .not("accepted_at", "is", null)
    .limit(1);
  if (error) throw new Error(error.message);
  return (data as Array<{ role: TenantRole }> | null)?.[0]?.role ?? null;
}

export const DEPS = {
  credenciais: credenciaisGoogle,
  chave: chaveDeIntegracoes,
  ligado: (tenantId: string): Promise<boolean> => googleAdsLiberado(tenantId),
  // Também limita os states vivos por loja: 10 por janela de 10 min, que é a validade do state.
  limite: (tenantId: string): Promise<boolean> => checkRateLimit(`googleads-conectar:${tenantId}`, 10, 600_000),
  chatDaLoja: async (tenantId: string, id: string): Promise<boolean> => (await chatDaLoja(tenantId, id)) !== null,
  criarEstado: criarEstadoOAuthGoogle,
  consumirEstado: consumirEstadoOAuthGoogle,
  papel: papelNaLoja,
  trocar: trocarCodigo,
  revogar: revogarToken,
  salvar: salvarConexao,
  ler: conexaoDaLoja,
  apagar: apagarConexao,
  outraLojaUsaOLogin,
  jornada: getJourneyEnabled,
  contasComListas: (tenantId: string): Promise<string[]> => contasComLista(tenantId, "google"),
  agora: () => new Date(),
};
export type DepsConexao = typeof DEPS;

type Resposta = { status: number; corpo: unknown; cookie?: string };

export async function iniciarConexao(
  ctx: { tenantId: string; userId: string; flowId: string | null },
  deps: DepsConexao = DEPS,
): Promise<Resposta> {
  if (!(await deps.ligado(ctx.tenantId))) return { status: 403, corpo: CHAT_DESLIGADO };
  const credenciais = deps.credenciais();
  if (!credenciais || !deps.chave()) {
    const corpo: ErroDoGoogleAds = { error: TEXTO_DO_ERRO_DO_GOOGLE_ADS.indisponivel, code: "indisponivel" };
    return { status: 503, corpo };
  }
  if (await deps.limite(ctx.tenantId)) {
    return { status: 429, corpo: { error: "Muitas tentativas. Tente de novo em alguns minutos." } };
  }
  // O chat de volta tem de ser desta loja: o id vai para o banco e depois vira destino do redirecionamento.
  if (ctx.flowId !== null && (!UUID.test(ctx.flowId) || !(await deps.chatDaLoja(ctx.tenantId, ctx.flowId)))) {
    return { status: 404, corpo: { error: "Chat não encontrado." } };
  }

  const state = randomBytes(32).toString("base64url");
  await deps.criarEstado({
    stateHash: hashDoEstado(state),
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    flowId: ctx.flowId,
    expiraEm: new Date(deps.agora().getTime() + VALIDADE_S * 1000),
  });
  return { status: 200, corpo: { url: urlDeAutorizacao(credenciais.clientId, state) }, cookie: cookieDoEstadoGoogle(state, VALIDADE_S) };
}

export type ResultadoDoRetorno = { motivo: MotivoDoRetornoGoogle; flowId: string | null };

/**
 * Ordem do retorno: env → error → state+cookie → consome o state → chat ou Jornada liberados → papel → code → troca →
 * escopos → refresh token → e-mail → selar e salvar. Token que não chega a ser gravado é só descartado.
 */
export async function concluirRetorno(url: URL, cookie: string | null, deps: DepsConexao = DEPS): Promise<ResultadoDoRetorno> {
  const credenciais = deps.credenciais();
  const chave = deps.chave();
  if (!credenciais || !chave) return { motivo: "indisponivel", flowId: null };
  const params = url.searchParams;
  const state = params.get("state");
  // Tempo constante sobre os hashes (mesmo tamanho).
  const hash =
    state && cookie && timingSafeEqual(Buffer.from(hashDoEstado(cookie), "hex"), Buffer.from(hashDoEstado(state), "hex"))
      ? hashDoEstado(state)
      : null;
  if (params.has("error")) return { motivo: "recusado", flowId: hash ? await chatDeVolta(hash, deps) : null };

  if (!hash) return { motivo: "sessao", flowId: null };
  // Só depois de conferir consome, para o state valer um uso.
  const pedido = await deps.consumirEstado(hash, deps.agora());
  if (!pedido) return { motivo: "sessao", flowId: null };

  const { tenantId, userId, flowId } = pedido;
  const fim = (motivo: MotivoDoRetornoGoogle): ResultadoDoRetorno => ({ motivo, flowId });
  try {
    // O módulo pode ter sido desligado entre o clique e o retorno.
    if (!(await deps.ligado(tenantId))) return fim("indisponivel");
    const papel = await deps.papel(tenantId, userId);
    if (!papel || !hasPermission(papel, "settings:connection")) return fim("sessao");

    const code = params.get("code");
    if (!code) return fim("erro");

    let tokens;
    try {
      tokens = await deps.trocar(code, credenciais);
    } catch (e) {
      if (!(e instanceof ErroOAuthGoogle)) throw e;
      console.error(`[google-ads/retorno] troca do code recusada: ${e.tipo}`);
      return fim("erro");
    }

    // O refresh token do Google só vem aqui: sem ele não há conexão. Em qualquer saída sem gravar, o token
    // recebido é revogado (melhor esforço) para não ficar autorização solta na conta da pessoa, a não ser
    // que o mesmo login sustente outra conexão (`revogarSeSolto`).
    const aRevogar = tokens.refreshToken ?? tokens.accessToken;
    const email = emailDoIdToken(tokens.idToken, credenciais.clientId);
    if (faltaEscopo(tokens.scope)) {
      await revogarSeSolto(deps, tenantId, email, aRevogar);
      return fim("faltou_permissao");
    }
    if (!tokens.refreshToken) {
      await revogarSeSolto(deps, tenantId, email, aRevogar);
      return fim("erro");
    }

    try {
      await deps.salvar(tenantId, {
        refreshTokenEnc: selar(tokens.refreshToken, contextoDoRefreshGoogle(tenantId), chave),
        email,
        conectadaPor: userId,
      });
    } catch (e) {
      // Não gravou: o token recém-emitido não pode ficar vivo na conta da pessoa.
      await revogarSeSolto(deps, tenantId, email, aRevogar);
      throw e;
    }
    return fim("conectado");
  } catch (e) {
    // Só o tipo do erro: a mensagem de store ou de fornecedor não é auditada contra vazamento.
    console.error(`[google-ads/retorno] ${e instanceof Error ? e.name : "erro"}`);
    return fim("erro");
  }
}

/** O chat de onde a pessoa saiu, quando ela recusa na tela do Google. Falha aqui só perde o destino. */
async function chatDeVolta(hash: string, deps: DepsConexao): Promise<string | null> {
  try {
    return (await deps.consumirEstado(hash, deps.agora()))?.flowId ?? null;
  } catch (e) {
    console.error(`[google-ads/retorno] ${e instanceof Error ? e.name : "erro"}`);
    return null;
  }
}

/**
 * Revogar um token derruba a autorização INTEIRA daquele login para o app. Então só revoga o token recebido
 * se nenhuma conexão (de outra loja, ou a que esta loja já tem) usa o mesmo login. Sem saber, não revoga.
 */
async function revogarSeSolto(deps: DepsConexao, tenantId: string, email: string | null, token: string): Promise<void> {
  try {
    if (await deps.outraLojaUsaOLogin(tenantId, email)) return;
    const atual = await deps.ler(tenantId);
    if (atual && (!email || !atual.email || atual.email.toLowerCase() === email.toLowerCase())) return;
  } catch {
    return;
  }
  await revogarSemLancar(deps, token);
}

async function revogarSemLancar(deps: DepsConexao, token: string): Promise<void> {
  try {
    await deps.revogar(token);
  } catch {
    // melhor esforço
  }
}

/**
 * Apaga a linha e, se nenhuma outra loja usa o mesmo login, revoga no Google (melhor esforço). Falha na
 * conferência ou na revogação não impede apagar. Falso = o acesso pode ter ficado liberado lá.
 */
export async function desconectar(tenantId: string, deps: DepsConexao = DEPS): Promise<boolean> {
  let saiu = false;
  try {
    const atual = await deps.ler(tenantId);
    const chave = deps.chave();
    if (!atual || (await deps.outraLojaUsaOLogin(tenantId, atual.email))) saiu = true;
    else if (chave) saiu = await deps.revogar(abrir(atual.refreshTokenEnc, contextoDoRefreshGoogle(tenantId), chave));
  } catch {
    // Selo ilegível (chave trocada), leitura, conferência ou revogação falhando: apagar é o que importa.
  }
  await deps.apagar(tenantId);
  return saiu;
}

/** O que a tela pode ver. Nunca token. */
export async function estadoDaConexao(tenantId: string, userId: string | null, deps: DepsConexao = DEPS): Promise<EstadoDoGoogleAds> {
  const disponivel = !!deps.credenciais() && !!deps.chave();
  const c = await deps.ler(tenantId);
  if (!c) return { disponivel, conexao: null };
  // Estes dois só alimentam os avisos da tela: a falha deles não esconde a conexão.
  const [leGasto, contasComListas] = await Promise.all([
    c.customerId ? deps.jornada(tenantId).catch(() => false) : false,
    deps.contasComListas(tenantId).catch(() => null),
  ]);
  return {
    disponivel,
    conexao: {
      status: c.status,
      email: c.email,
      conta: c.customerId ? { id: c.customerId, nome: c.customerName } : null,
      conectadaPorMim: userId !== null && c.conectadaPor === userId,
      leGasto,
      contasComListas,
    },
  };
}
