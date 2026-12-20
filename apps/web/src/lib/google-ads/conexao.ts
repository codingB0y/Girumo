import "server-only";

import { randomBytes, timingSafeEqual } from "node:crypto";

import { hasPermission, type TenantRole } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { abrir, chaveDeIntegracoes, selar } from "@/lib/security/secret-box";
import { chatDaLoja } from "@/lib/stores/chat-flows";
import { hashDoEstado } from "@/lib/stores/bling-oauth-states";
import { apagarConexao, conexaoDaLoja, contextoDoRefreshGoogle, salvarConexao } from "@/lib/stores/googleads-conexoes";
import {
  consumirEstadoOAuthGoogle,
  cookieDoEstadoGoogle,
  criarEstadoOAuthGoogle,
} from "@/lib/stores/googleads-oauth-states";
import { getChatEnabled } from "@/lib/stores/tenant-settings";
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

/**
 * Começar, concluir e desfazer a conexão com o Google Ads (molde: `lib/melhor-envio/conexao.ts`). As rotas são
 * finas; a regra mora aqui, com as dependências injetáveis. Nada de token, code, state, cookie ou segredo em
 * log ou resposta.
 */

export type MotivoDoRetorno = "conectado" | "recusado" | "faltou_permissao" | "sessao" | "erro" | "indisponivel";

/** Entre o clique e o retorno vem o login no Google: 10 min, como o do Bling. */
const VALIDADE_S = 600;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mesmo corpo de `CHAT_DISABLED` (lib/chat/painel-api); aqui literal para não puxar o contexto de rota (next/headers) para a lib. */
export const CHAT_DESLIGADO = { error: "O Chat do site não está liberado para esta loja.", code: "chat_disabled" };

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
  ligado: getChatEnabled,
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
  if (!credenciais || !deps.chave()) return { status: 503, corpo: { error: "indisponivel" } };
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

export type ResultadoDoRetorno = { motivo: MotivoDoRetorno; flowId: string | null };

/**
 * Ordem do retorno: env → error → state+cookie → consome o state → chat liberado → papel → code → troca →
 * escopos → refresh token → e-mail → selar e salvar. Token que não chega a ser gravado é só descartado.
 */
export async function concluirRetorno(url: URL, cookie: string | null, deps: DepsConexao = DEPS): Promise<ResultadoDoRetorno> {
  const credenciais = deps.credenciais();
  const chave = deps.chave();
  if (!credenciais || !chave) return { motivo: "indisponivel", flowId: null };
  const params = url.searchParams;
  if (params.has("error")) return { motivo: "recusado", flowId: null };

  const state = params.get("state");
  if (!state || !cookie) return { motivo: "sessao", flowId: null };
  const hash = hashDoEstado(state);
  // Tempo constante sobre os hashes (mesmo tamanho); só então consome, para o state valer um uso.
  if (!timingSafeEqual(Buffer.from(hashDoEstado(cookie), "hex"), Buffer.from(hash, "hex"))) return { motivo: "sessao", flowId: null };
  const pedido = await deps.consumirEstado(hash, deps.agora());
  if (!pedido) return { motivo: "sessao", flowId: null };

  const { tenantId, userId, flowId } = pedido;
  const fim = (motivo: MotivoDoRetorno): ResultadoDoRetorno => ({ motivo, flowId });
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
    // recebido é revogado (melhor esforço) para não ficar autorização solta na conta da pessoa.
    const aRevogar = tokens.refreshToken ?? tokens.accessToken;
    if (faltaEscopo(tokens.scope)) {
      await revogarSemLancar(deps, aRevogar);
      return fim("faltou_permissao");
    }
    if (!tokens.refreshToken) {
      await revogarSemLancar(deps, aRevogar);
      return fim("erro");
    }

    try {
      await deps.salvar(tenantId, {
        refreshTokenEnc: selar(tokens.refreshToken, contextoDoRefreshGoogle(tenantId), chave),
        email: emailDoIdToken(tokens.idToken, credenciais.clientId),
        conectadaPor: userId,
      });
    } catch (e) {
      // Não gravou: o token recém-emitido não pode ficar vivo na conta da pessoa.
      await revogarSemLancar(deps, aRevogar);
      throw e;
    }
    return fim("conectado");
  } catch (e) {
    // Só o tipo do erro: a mensagem de store ou de fornecedor não é auditada contra vazamento.
    console.error(`[google-ads/retorno] ${e instanceof Error ? e.name : "erro"}`);
    return fim("erro");
  }
}

async function revogarSemLancar(deps: DepsConexao, token: string): Promise<void> {
  try {
    await deps.revogar(token);
  } catch {
    // melhor esforço
  }
}

/** Revoga no Google (melhor esforço) e apaga a linha. Falha na revogação não impede apagar. */
export async function desconectar(tenantId: string, deps: DepsConexao = DEPS): Promise<void> {
  try {
    const atual = await deps.ler(tenantId);
    const chave = deps.chave();
    if (atual && chave) {
      await revogarSemLancar(deps, abrir(atual.refreshTokenEnc, contextoDoRefreshGoogle(tenantId), chave));
    }
  } catch {
    // Selo ilegível (chave trocada) ou leitura falhando: apagar é o que importa.
  }
  await deps.apagar(tenantId);
}

export type EstadoDaConexao = {
  disponivel: boolean;
  conexao: null | {
    status: "ativa" | "reautorizar";
    email: string | null;
    conta: { id: string; nome: string | null } | null;
    conectadaPorMim: boolean;
  };
};

/** O que a tela pode ver. Nunca token. */
export async function estadoDaConexao(tenantId: string, userId: string | null, deps: DepsConexao = DEPS): Promise<EstadoDaConexao> {
  const disponivel = !!deps.credenciais() && !!deps.chave();
  const c = await deps.ler(tenantId);
  if (!c) return { disponivel, conexao: null };
  return {
    disponivel,
    conexao: {
      status: c.status,
      email: c.email,
      conta: c.customerId ? { id: c.customerId, nome: c.customerName } : null,
      conectadaPorMim: userId !== null && c.conectadaPor === userId,
    },
  };
}
