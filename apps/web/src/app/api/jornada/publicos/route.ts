import { recusaForaDoPlano } from "@/lib/billing/fora-do-plano";
import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { metaNosPublicos, publicosDaLoja as ler } from "@/lib/jornada/publicos/ler";
import { MAX_MONTADAS, nomeSimples, pedidoDeNovoPublico } from "@/lib/jornada/publicos/montar";
import { pedidoDePublico, type ConexaoDaMetaNosPublicos } from "@/lib/jornada/publicos/painel";
import { PRONTOS } from "@/lib/jornada/publicos/regra";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { conexaoDaLoja } from "@/lib/stores/googleads-conexoes";
import { escolherContaDosPublicos } from "@/lib/stores/jornada-gasto-meta";
import { criarPublico, ligarPublico, nomesDasListas } from "@/lib/stores/jornada-publicos";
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

/** POST /api/jornada/publicos { nome, regra, uso }: uma lista montada pela loja. Nasce desligada em toda plataforma. */
export async function POST(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  try {
    const recusado = await recusaForaDoPlano(loja.tenantId, "audiences");
    if (recusado) return recusado;
  } catch (e) {
    return erroDaJornada("publicos", loja.tenantId, e, "Não deu para criar o público.");
  }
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
    if (ligado) {
      // Só ligar consulta o plano: desligar sempre passa.
      const recusado = await recusaForaDoPlano(loja.tenantId, "audiences");
      if (recusado) return recusado;
      const esta = (await nomesDasListas(loja.tenantId)).find((l) => l.id === id);
      if (!esta) return recusa("Público não encontrado.", 404);
      if (!esta.ativa) return recusa("Essa lista está parada. Volte a atualizar antes de ligar.");
    }
    if (ligado && plataforma === "meta") {
      const falta = await faltaNaMeta(loja.tenantId, (await lerSite(loja.tenantId)).aviso);
      if (falta) return recusa(falta);
    } else if (ligado) {
      const { aviso } = await lerSite(loja.tenantId);
      if (!aviso.termos_google_em) return recusa("Antes de ligar, aceite os termos do Google para listas de clientes.");
      if (!aviso.declarado_em) return recusa("Antes de ligar, declare que a loja pode usar a lista de clientes em anúncios.");
      const conexao = await conexaoDaLoja(loja.tenantId);
      if (conexao?.status !== "ativa") return recusa("O Google Ads não está conectado. Conecte em Chat do site e tente de novo.");
      if (!conexao.customerId) return recusa("Escolha a conta do Google Ads em Chat do site e tente de novo.");
    }
    const { actorUserId } = await getRouteTenantContext(req, { allowEngine: false });
    if (!(await ligarPublico(loja.tenantId, id, plataforma, ligado, actorUserId))) return recusa("Público não encontrado.", 404);
    return resposta(await ler(loja.tenantId, true, { planoOpcional: !ligado }), 200);
  } catch (e) {
    return erroDaJornada("publicos", loja.tenantId, e, "Não deu para mudar o público.");
  }
}
