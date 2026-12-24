import { corpoDosAjustes, lerTelefones, type CorpoDosAjustes } from "@/lib/jornada/ajustes";
import { lerDominio } from "@/lib/jornada/dominio";
import { erroDaJornada, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { dominioDeOutraLoja, lerAjustes } from "@/lib/stores/jornada-ajustes";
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

/**
 * Lista de endereços colados → hosts limpos, sem repetir, ou a recusa. A posição vai no lugar do texto: a mensagem não
 * repete o que foi digitado. O que a loja já tinha salvo não é conferido de novo.
 */
async function hosts(tenantId: string, rotulo: string, brutos: string[], jaTinha: string[]): Promise<string[] | Response> {
  const limpos: string[] = [];
  for (const [i, bruto] of brutos.entries()) {
    const recusado = (motivo: string) => recusa(`O ${i + 1}º ${rotulo} não serve. ${motivo}`);
    const lido = lerDominio(bruto);
    if (!lido.ok) return recusado(lido.motivo);
    if (limpos.includes(lido.host)) continue;
    if (!jaTinha.includes(lido.host) && (await dominioDeOutraLoja(tenantId, lido.host))) {
      return recusado("Esse endereço já está em outra loja. Se é seu, fale com o suporte.");
    }
    limpos.push(lido.host);
  }
  return limpos;
}

async function mudancaDe(tenantId: string, c: CorpoDosAjustes): Promise<MudancaDoSite | Response> {
  const site = await lerSite(tenantId);
  const muda: MudancaDoSite = {};
  if (c.dominios) {
    const lista = await hosts(tenantId, "site", c.dominios, site.dominios);
    if (lista instanceof Response) return lista;
    muda.dominios = lista;
  }
  if (c.checkout) {
    const lista = await hosts(tenantId, "endereço de pagamento", c.checkout, site.checkout);
    if (lista instanceof Response) return lista;
    muda.checkout = lista;
  }
  if (c.telefones) {
    const lido = lerTelefones(c.telefones);
    if (!lido.ok) return recusa(`O ${lido.posicao}º número não é um telefone com DDD.`);
    muda.telefonesDaLoja = lido.chaves;
  }
  if (c.funis) muda.funis = c.funis;
  return muda;
}

/** PATCH /api/jornada/ajustes { dominios?, checkout?, telefones?, funis? } — cada lista enviada substitui a salva. */
export async function PATCH(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const lido = corpoDosAjustes.safeParse(await req.json().catch(() => null));
  if (!lido.success) return recusa("Pedido inválido. Confira o tamanho das listas e o nome dos funis.");
  try {
    const muda = await mudancaDe(loja.tenantId, lido.data);
    if (muda instanceof Response) return muda;
    await salvarSite(loja.tenantId, muda);
    return resposta(await lerAjustes(loja.tenantId, true), 200);
  } catch (e) {
    return erroDaJornada("ajustes", loja.tenantId, e, "Não deu para salvar os ajustes.");
  }
}
