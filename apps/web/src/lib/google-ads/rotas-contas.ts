import "server-only";

import { z } from "zod";

import { checkRateLimit } from "@/lib/security/rate-limit";
import { escolherConta, marcarReautorizar } from "@/lib/stores/googleads-conexoes";

import { ErroGoogleAds, ID_DE_CONTA } from "./api";
import { CHAT_DESLIGADO, googleAdsLiberado } from "./conexao";
import { conferirConta, contasDoLogin } from "./contas";
import type { RespostaDaConta, RespostaDasContas } from "./contrato";
import { recusaDaApi, recusaDoGoogleAds, recusaDoToken, type RecusaDoGoogleAds } from "./erros";
import { DEPS_ROTAS, lojaDoDono, resposta, type DepsRotas } from "./rotas";
import { tokenDaLoja, type TokenDaLoja } from "./token";

/**
 * `GET …/google-ads/contas` e `PUT …/google-ads/conta`. Além de dono/admin com o chat ou a Jornada liberados, só quem
 * conectou o Google passa: um login de agência alcança contas de outros clientes.
 */

export const DEPS_ROTAS_DE_CONTAS = {
  contexto: DEPS_ROTAS.contexto as DepsRotas["contexto"],
  ligado: (tenantId: string): Promise<boolean> => googleAdsLiberado(tenantId),
  limite: (chave: string, max: number): Promise<boolean> => checkRateLimit(chave, max, 60_000),
  token: (tenantId: string): Promise<TokenDaLoja> => tokenDaLoja(tenantId),
  contas: (token: string) => contasDoLogin(token),
  conferir: (token: string, p: { conta: string; viaGerente: string | null }) => conferirConta(token, p),
  escolher: escolherConta,
  marcarReautorizar,
};
export type DepsRotasDeContas = typeof DEPS_ROTAS_DE_CONTAS;

const CORPO_MAXIMO = 1_000;

const pedidoDeConta = z.object({
  conta: z.string().regex(ID_DE_CONTA),
  viaGerente: z.string().regex(ID_DE_CONTA).nullable().optional(),
});

const recusar = (r: RecusaDoGoogleAds): Response => resposta(r.corpo, r.status);

/** As guardas das duas rotas; devolve a loja e o token dela, ou a resposta de recusa. */
async function entrar(
  req: Request,
  deps: DepsRotasDeContas,
  limite: { chave: string; max: number },
): Promise<{ tenantId: string; token: string; selo: string } | Response> {
  const loja = await lojaDoDono(req, deps);
  if (loja instanceof Response) return loja;
  const { tenantId, userId } = loja;
  if (!(await deps.ligado(tenantId))) return resposta(CHAT_DESLIGADO, 403);
  if (await deps.limite(`${limite.chave}:${tenantId}`, limite.max)) {
    return resposta({ error: "Muitas tentativas. Espere um minuto." }, 429);
  }
  const token = await deps.token(tenantId);
  if (!token.ok) return recusar(recusaDoToken(token.motivo));
  if (token.conexao.conectadaPor !== userId) return recusar(recusaDoGoogleAds("outra_pessoa"));
  return { tenantId, token: token.token, selo: token.conexao.refreshTokenEnc };
}

type Loja = { tenantId: string; selo: string } | null;

async function falha(e: unknown, loja: Loja, deps: DepsRotasDeContas, mensagem: string): Promise<Response> {
  if (e instanceof Response) return e;
  const tenantId = loja?.tenantId ?? "-";
  if (e instanceof ErroGoogleAds) {
    const marcar = loja && (() => deps.marcarReautorizar(tenantId, "api_401", loja.selo));
    return recusar(await recusaDaApi(e, tenantId, "google-ads/contas", marcar));
  }
  console.error(`[google-ads/contas] ${tenantId}: ${e instanceof Error ? e.name : "erro"}`);
  return resposta({ error: mensagem }, 500);
}

export async function listarContasDaRota(req: Request, deps: DepsRotasDeContas = DEPS_ROTAS_DE_CONTAS): Promise<Response> {
  const mensagem = "Não foi possível listar as contas do Google Ads.";
  let usada: Loja = null;
  try {
    const loja = await entrar(req, deps, { chave: "googleads-contas", max: 6 });
    if (loja instanceof Response) return loja;
    usada = loja;
    return resposta((await deps.contas(loja.token)) satisfies RespostaDasContas, 200);
  } catch (e) {
    return falha(e, usada, deps, mensagem);
  }
}

function lerPedido(texto: string) {
  if (texto.length > CORPO_MAXIMO) return null;
  try {
    const lido = pedidoDeConta.safeParse(JSON.parse(texto));
    return lido.success ? lido.data : null;
  } catch {
    return null;
  }
}

export async function escolherContaDaRota(req: Request, deps: DepsRotasDeContas = DEPS_ROTAS_DE_CONTAS): Promise<Response> {
  const mensagem = "Não foi possível escolher a conta do Google Ads.";
  let usada: Loja = null;
  try {
    const loja = await entrar(req, deps, { chave: "googleads-conta", max: 10 });
    if (loja instanceof Response) return loja;
    usada = loja;
    const pedido = lerPedido(await req.text());
    if (!pedido) return resposta({ error: "Pedido inválido." }, 400);
    const viaGerente = pedido.viaGerente ?? null;
    // Quem diz se o login alcança a conta é o Google, não o corpo do pedido.
    const conta = await deps.conferir(loja.token, { conta: pedido.conta, viaGerente });
    if (!conta) return recusar(recusaDoGoogleAds("conta_invalida"));
    const gravou = await deps.escolher(
      loja.tenantId,
      { customerId: conta.id, loginCustomerId: viaGerente, customerName: conta.nome },
      loja.selo,
    );
    // Reconectaram ou desconectaram enquanto o Google conferia: a escolha não vale para a conexão nova.
    if (!gravou) return recusar(recusaDoGoogleAds("outra_pessoa"));
    return resposta({ conta } satisfies RespostaDaConta, 200);
  } catch (e) {
    return falha(e, usada, deps, mensagem);
  }
}
