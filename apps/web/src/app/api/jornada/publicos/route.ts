import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { publicosDaLoja as ler } from "@/lib/jornada/publicos/ler";
import { MAX_MONTADAS, nomeSimples, pedidoDeNovoPublico } from "@/lib/jornada/publicos/montar";
import { pedidoDePublico } from "@/lib/jornada/publicos/painel";
import { PRONTOS } from "@/lib/jornada/publicos/regra";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { conexaoDaLoja } from "@/lib/stores/googleads-conexoes";
import { criarPublico, ligarPublico, nomesDasListas } from "@/lib/stores/jornada-publicos";
import { lerSite } from "@/lib/stores/jornada-sites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MUDANCAS_POR_MINUTO = 10;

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

/** POST /api/jornada/publicos { nome, regra, uso }: uma lista montada pela loja. Nasce desligada em toda plataforma. */
export async function POST(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const limitado = await limiteDaLoja("jornada-publicos-listas", loja.tenantId, MUDANCAS_POR_MINUTO);
  if (limitado) return limitado;
  const lido = pedidoDeNovoPublico.safeParse(await req.json().catch(() => null));
  if (!lido.success) return recusa("Pedido inválido. Dê um nome de até 80 letras e confira a regra.");
  try {
    const listas = await nomesDasListas(loja.tenantId);
    const nome = nomeSimples(lido.data.nome);
    // As prontas contam mesmo antes de a rodada as criar.
    if ([...listas, ...PRONTOS].some((l) => nomeSimples(l.nome) === nome)) return recusa("Já existe um público com esse nome.", 409);
    if (listas.filter((l) => l.pronta === null).length >= MAX_MONTADAS) {
      return recusa(`A loja já tem ${MAX_MONTADAS} públicos montados. Apague um que não usa.`);
    }
    await criarPublico(loja.tenantId, lido.data);
    return resposta(await ler(loja.tenantId, true), 201);
  } catch (e) {
    return erroDaJornada("publicos", loja.tenantId, e, "Não deu para criar o público.");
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
      const esta = (await nomesDasListas(loja.tenantId)).find((l) => l.id === id);
      if (!esta) return recusa("Público não encontrado.", 404);
      if (!esta.ativa) return recusa("Essa lista está parada. Volte a atualizar antes de ligar.");
      const { aviso } = await lerSite(loja.tenantId);
      if (!aviso.termos_google_em) return recusa("Antes de ligar, aceite os termos do Google para listas de clientes.");
      if (!aviso.declarado_em) return recusa("Antes de ligar, declare que a loja pode usar a lista de clientes em anúncios.");
      const conexao = await conexaoDaLoja(loja.tenantId);
      if (conexao?.status !== "ativa") return recusa("O Google Ads não está conectado. Conecte em Chat do site e tente de novo.");
      if (!conexao.customerId) return recusa("Escolha a conta do Google Ads em Chat do site e tente de novo.");
    }
    const { authUserId } = await getRouteTenantContext(req, { allowEngine: false });
    if (!(await ligarPublico(loja.tenantId, id, plataforma, ligado, authUserId))) return recusa("Público não encontrado.", 404);
    return resposta(await ler(loja.tenantId, true), 200);
  } catch (e) {
    return erroDaJornada("publicos", loja.tenantId, e, "Não deu para mudar o público.");
  }
}
