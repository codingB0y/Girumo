import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { metaNosPublicos, publicosDaLoja as ler } from "@/lib/jornada/publicos/ler";
import { pedidoDePublico, type ConexaoDaMetaNosPublicos } from "@/lib/jornada/publicos/painel";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { conexaoDaLoja } from "@/lib/stores/googleads-conexoes";
import { escolherContaDosPublicos } from "@/lib/stores/jornada-gasto-meta";
import { ligarPublico } from "@/lib/stores/jornada-publicos";
import { lerSite, type AvisoDaLoja } from "@/lib/stores/jornada-sites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MUDANCAS_POR_MINUTO = 10;

const FALTA_NA_META: Record<Exclude<ConexaoDaMetaNosPublicos, "pronta">, string> = {
  nao_liberada: "Os anúncios da Meta não estão liberados para esta loja. Fale com o suporte.",
  sem_conexao: "A Meta não está conectada. Conecte e tente de novo.",
  so_leitura: "Conecte a Meta de novo para ligar públicos: a conexão de hoje só lê o gasto.",
  reconectar: "A Meta pediu para conectar de novo. Conecte e tente outra vez.",
  sem_conta: "Escolha a conta de anúncios da Meta que recebe os públicos.",
};

/** O que falta para ligar na Meta, ou `null`. Com uma conta só, ela é a escolhida. */
async function faltaNaMeta(tenantId: string, aviso: AvisoDaLoja): Promise<string | null> {
  if (!aviso.termos_meta_em) return "Antes de ligar, aceite os termos de Públicos Personalizados da Meta.";
  if (!aviso.declarado_em) return "Antes de ligar, declare que a loja pode usar a lista de clientes em anúncios.";
  const { conexao, contas } = await metaNosPublicos(tenantId);
  if (conexao === "sem_conta" && contas.length === 1 && (await escolherContaDosPublicos(tenantId, contas[0].id))) return null;
  return conexao === "pronta" ? null : FALTA_NA_META[conexao];
}

/** GET /api/jornada/publicos: as listas da loja, contadas uma vez por dia, e a situação de cada uma no Google e na Meta. Só números. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  try {
    const { role } = await getRouteTenantContext(req, { allowEngine: false });
    return resposta(await ler(loja.tenantId, !!role && hasPermission(role, "settings:connection")), 200);
  } catch (e) {
    return erroDaJornada("publicos", loja.tenantId, e, "Não deu para ler os públicos.");
  }
}

/**
 * PATCH /api/jornada/publicos { id, plataforma, ligado }: liga ou desliga uma lista. Nada sai daqui: a rodada da hora
 * é que cria a lista e manda. Desligada, ninguém mais entra, e quem deixa de cumprir a regra ou de permitir ainda sai.
 */
export async function PATCH(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const limitado = await limiteDaLoja("jornada-publicos", loja.tenantId, MUDANCAS_POR_MINUTO);
  if (limitado) return limitado;
  const lido = pedidoDePublico.safeParse(await req.json().catch(() => null));
  if (!lido.success) return recusa("Pedido inválido.");
  const { id, plataforma, ligado } = lido.data;
  try {
    if (ligado && plataforma === "meta") {
      const falta = await faltaNaMeta(loja.tenantId, (await lerSite(loja.tenantId)).aviso);
      if (falta) return recusa(falta);
    } else if (ligado) {
      const { aviso } = await lerSite(loja.tenantId);
      if (!aviso.termos_google_em) return recusa("Antes de ligar, aceite os termos do Google para listas de clientes.");
      const conexao = await conexaoDaLoja(loja.tenantId);
      if (conexao?.status !== "ativa") return recusa("O Google Ads não está conectado. Conecte em Integrações e tente de novo.");
      if (!conexao.customerId) return recusa("Escolha a conta do Google Ads em Integrações e tente de novo.");
    }
    const { authUserId } = await getRouteTenantContext(req, { allowEngine: false });
    if (!(await ligarPublico(loja.tenantId, id, plataforma, ligado, authUserId))) return recusa("Público não encontrado.", 404);
    return resposta(await ler(loja.tenantId, true), 200);
  } catch (e) {
    return erroDaJornada("publicos", loja.tenantId, e, "Não deu para mudar o público.");
  }
}
