import { corpoDosAjustes, lerTelefones, mudarAviso, type CorpoDosAjustes } from "@/lib/jornada/ajustes";
import { conferirConversoes } from "@/lib/jornada/conversoes/conferir";
import { lerDominio } from "@/lib/jornada/dominio";
import { erroDaJornada, limiteDaLoja, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { dominioDeOutraLoja, lerAjustes } from "@/lib/stores/jornada-ajustes";
import { salvarConversoes } from "@/lib/stores/jornada-conversoes";
import { calarAviso } from "@/lib/stores/jornada-prejuizo";
import { lerSite, salvarSite, type MudancaDoSite } from "@/lib/stores/jornada-sites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/jornada/ajustes — domínios, pagamento, telefones da loja, funis próprios e a instalação. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  try {
    const { role } = await getRouteTenantContext(req, { allowEngine: false });
    return resposta(await lerAjustes(loja.tenantId, !!role && hasPermission(role, "settings:connection")), 200);
  } catch (e) {
    return erroDaJornada("ajustes", loja.tenantId, e, "Não deu para ler os ajustes.");
  }
}

/** O PATCH consulta as outras lojas a cada endereço novo: tem teto próprio, menor que o da Jornada. */
const MUDANCAS_POR_MINUTO = 10;

type Lista = { rotulo: string; hosts: string[] };
const recusaDoEndereco = (i: number, rotulo: string, motivo: string) => recusa(`O ${i + 1}º ${rotulo} não serve. ${motivo}`);

/**
 * Lista de endereços colados → hosts limpos, ou a recusa, sem ir ao banco. A posição vai no lugar do texto: a mensagem
 * não repete o que foi digitado.
 */
function limpar(rotulo: string, brutos: string[]): Lista | Response {
  const hosts: string[] = [];
  for (const [i, bruto] of brutos.entries()) {
    const lido = lerDominio(bruto);
    if (!lido.ok) return recusaDoEndereco(i, rotulo, lido.motivo);
    hosts.push(lido.host);
  }
  return { rotulo, hosts };
}

/** Sem repetir, e nenhum de outra loja. O que a loja já tinha salvo não é conferido de novo. */
async function daLoja(tenantId: string, { rotulo, hosts }: Lista, jaTinha: string[]): Promise<string[] | Response> {
  const aceitos: string[] = [];
  for (const [i, host] of hosts.entries()) {
    if (aceitos.includes(host)) continue;
    if (!jaTinha.includes(host) && (await dominioDeOutraLoja(tenantId, host))) {
      return recusaDoEndereco(i, rotulo, "Esse endereço já está em outra loja. Se é seu, fale com o suporte.");
    }
    aceitos.push(host);
  }
  return aceitos;
}

async function mudancaDe(tenantId: string, usuarioId: string | null, c: CorpoDosAjustes): Promise<MudancaDoSite | Response> {
  // Primeiro a forma de tudo: entrada torta não custa consulta.
  const dominios = c.dominios && limpar("site", c.dominios);
  if (dominios instanceof Response) return dominios;
  const checkout = c.checkout && limpar("endereço de pagamento", c.checkout);
  if (checkout instanceof Response) return checkout;
  const site = await lerSite(tenantId);
  const muda: MudancaDoSite = {};
  if (dominios) {
    const lista = await daLoja(tenantId, dominios, site.dominios);
    if (lista instanceof Response) return lista;
    muda.dominios = lista;
  }
  if (checkout) {
    const lista = await daLoja(tenantId, checkout, site.checkout);
    if (lista instanceof Response) return lista;
    muda.checkout = lista;
  }
  if (c.telefones) {
    const lido = lerTelefones(c.telefones);
    if (!lido.ok) return recusa(`O ${lido.posicao}º número não é um telefone com DDD.`);
    muda.telefonesDaLoja = lido.chaves;
  }
  if (c.funis) muda.funis = c.funis;
  if (c.aviso) {
    const lido = mudarAviso(site.aviso, c.aviso, { id: usuarioId, agora: new Date().toISOString() });
    if (!lido.ok) return recusa(lido.erro);
    muda.aviso = lido.aviso;
  }
  return muda;
}

/**
 * PATCH /api/jornada/ajustes { dominios?, checkout?, telefones?, funis?, aviso?, conversoes? } — cada lista enviada substitui a salva.
 * { calar: <id do aviso> } — cala por 7 dias o que o aviso cita e o tira do sino.
 */
export async function PATCH(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const limitado = await limiteDaLoja("jornada-ajustes", loja.tenantId, MUDANCAS_POR_MINUTO);
  if (limitado) return limitado;
  const lido = corpoDosAjustes.safeParse(await req.json().catch(() => null));
  if (!lido.success) return recusa("Pedido inválido. Confira o tamanho das listas e o nome dos funis.");
  try {
    if (lido.data.calar) {
      const feito = await calarAviso(loja.tenantId, lido.data.calar, loja.veGasto);
      if (feito === "nao_achado") return recusa("Aviso não encontrado.", 404);
      if (feito === "sem_permissao") return recusa("Sem permissão para esta ação.", 403);
      return resposta({ ok: true }, 200);
    }
    const { actorUserId } = await getRouteTenantContext(req, { allowEngine: false });
    const muda = await mudancaDe(loja.tenantId, actorUserId, lido.data);
    if (muda instanceof Response) return muda;
    const { conversoes } = lido.data;
    const naoServe = conversoes ? await conferirConversoes(loja.tenantId, conversoes) : null;
    if (naoServe) return recusa(naoServe);
    await salvarSite(loja.tenantId, muda);
    if (conversoes !== undefined) await salvarConversoes(loja.tenantId, conversoes);
    return resposta(await lerAjustes(loja.tenantId, true), 200);
  } catch (e) {
    return erroDaJornada("ajustes", loja.tenantId, e, "Não deu para salvar os ajustes.");
  }
}
