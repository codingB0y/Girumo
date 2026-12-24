import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { pedidoDePublico, publicoNaTela, type PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { conexaoDaLoja } from "@/lib/stores/googleads-conexoes";
import { ligarPublico, listarPublicos } from "@/lib/stores/jornada-publicos";
import { lerSite } from "@/lib/stores/jornada-sites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MUDANCAS_POR_MINUTO = 10;

async function ler(tenantId: string, podeMudar: boolean): Promise<PublicosDaLoja> {
  const [publicos, { aviso }] = await Promise.all([listarPublicos(tenantId), lerSite(tenantId)]);
  return { publicos: publicos.map(publicoNaTela), listaDeclaradaEm: aviso.declarado_em ?? null, termosDoGoogleEm: aviso.termos_google_em ?? null, podeMudar };
}

/** GET /api/jornada/publicos: as listas da loja, contadas uma vez por dia, e a situação de cada uma no Google. Só números. */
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
 * PATCH /api/jornada/publicos { id, plataforma: "google", ligado }: liga ou desliga uma lista. Nada sai daqui: a rodada da hora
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
    if (ligado) {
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
