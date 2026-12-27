// apps/web/src/app/api/site/paginas/[id]/endereco/route.ts
import { z } from "zod";

import { falhou, resposta } from "@/lib/bio/painel-api";
import { getPublicSiteUrl } from "@/lib/brand";
import { conflito, naoAchou, pedidoDeEscrita, recusa, REV_MAX, type RespostaDoEndereco } from "@/lib/modelos/painel-api";
import { avisarDaMudanca, dominiosAtivos, invalidar, registrarNoFunil } from "@/lib/modelos/publicacao";
import { conferirCaminho, dominioDoSiteEm, enderecoPublico } from "@/lib/modelos/publicar";
import { levarTesteAoEndereco } from "@/lib/modelos/teste-ab/no-painel";
import { levarEnderecoNaFrente } from "@/lib/stores/custom-domains";
import { ajustesDoSite } from "@/lib/stores/site-ajustes";
import {
  gravarRedirecionamento, listarPaginas, paginaDaLoja, salvarPagina, type ResultadoDoRedirecionamento,
} from "@/lib/stores/site-paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const corpoDoPut = z.strictObject({ rev: z.number().int().positive().max(REV_MAX), caminho: z.string().max(300) });

type MotivoDoRedirecionamento = Extract<ResultadoDoRedirecionamento, { ok: false }>["motivo"];
const CAMINHO_NAO_SERVE = "Esse endereço não serve. Escolha outro.";

function recusaDoRedirecionamento(motivo: MotivoDoRedirecionamento): Response {
  if (motivo === "limite") {
    return recusa("A loja chegou ao limite de endereços antigos. Não dá para mudar o endereço desta página.", 409);
  }
  if (motivo === "circulo") {
    return recusa("Um endereço antigo faria esse endereço voltar para ele mesmo. Escolha outro.", 409);
  }
  return recusa(CAMINHO_NAO_SERVE, 422, { motivo: "caminho", sugestao: null });
}

/** Desfaz o redirecionamento quando a página não mudou. Melhor esforço: a página no caminho vence o redirecionamento. */
async function desfazer(tenantId: string, novo: string, antigo: string): Promise<void> {
  try {
    const desfeito = await gravarRedirecionamento(tenantId, novo, antigo);
    if (!desfeito.ok) console.error(`[api/site] desfazer endereço ${tenantId}: ${desfeito.motivo}`);
  } catch (e) {
    console.error(`[api/site] desfazer endereço ${tenantId}: ${(e as Error).message}`);
  }
}

/**
 * A página não ficou no `novo`: acerta o redirecionamento com onde ela está. No `antigo`, desfaz. Em outro caminho,
 * alguém mudou junto: apagar o de quem ganhou deixaria o `antigo` em 404. Melhor esforço.
 */
async function acertar(tenantId: string, antigo: string, novo: string, onde: string): Promise<void> {
  if (onde === antigo) return desfazer(tenantId, novo, antigo);
  for (const de of [novo, antigo]) {
    if (de === onde) continue;
    try {
      const feito = await gravarRedirecionamento(tenantId, de, onde);
      if (!feito.ok) console.error(`[api/site] acertar endereço ${tenantId}: ${feito.motivo}`);
    } catch (e) {
      console.error(`[api/site] acertar endereço ${tenantId}: ${(e as Error).message}`);
    }
  }
}

/**
 * Página que já foi publicada: o redirecionamento vai antes do caminho novo, para o endereço velho nunca ficar sem
 * destino. Devolve o `rev` novo ou a recusa.
 */
async function mudar(
  tenantId: string,
  id: string,
  rev: number,
  antigo: string,
  novo: string,
  publicada: boolean,
): Promise<number | Response> {
  if (publicada) {
    const gravado = await gravarRedirecionamento(tenantId, antigo, novo);
    if (!gravado.ok) return recusaDoRedirecionamento(gravado.motivo);
  }
  let salvo;
  try {
    salvo = await salvarPagina(tenantId, id, rev, { caminho: novo });
  } catch (e) {
    // Sem resposta do banco, só relendo para saber se gravou. Se nem isso der, fica como está.
    const agora = await paginaDaLoja(tenantId, id).catch(() => null);
    if (agora?.caminho === novo) return agora.rev;
    if (agora && publicada) await acertar(tenantId, antigo, novo, agora.caminho);
    throw e;
  }
  if (salvo.ok) return salvo.rev;
  if (publicada) {
    // Sem reler, fica como está.
    const agora = await paginaDaLoja(tenantId, id).catch(() => null);
    if (agora) await acertar(tenantId, antigo, novo, agora.caminho);
  }
  return salvo.motivo === "rev" ? conflito() : recusa(CAMINHO_NAO_SERVE, 422, { motivo: "caminho", sugestao: null });
}

/** PUT /api/site/paginas/[id]/endereco — vale na hora; o endereço antigo de página publicada passa a redirecionar. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const pedido = await pedidoDeEscrita(req, id, corpoDoPut, 1024);
  if (pedido instanceof Response) return pedido;
  const { tenantId, corpo } = pedido;
  try {
    const pagina = await paginaDaLoja(tenantId, id);
    if (!pagina) return naoAchou();
    if (pagina.rev !== corpo.rev) return conflito();
    const paginas = await listarPaginas(tenantId);
    const conferido = conferirCaminho(corpo.caminho, paginas.filter((p) => p.id !== id).map((p) => p.caminho));
    if (!conferido.ok) return recusa(conferido.aviso, 422, { motivo: "caminho", sugestao: conferido.sugestao });
    const { caminho } = conferido;
    // O artigo mora debaixo do blog.
    if (pagina.modelo === "artigo" && !caminho.startsWith("/blog/")) {
      const pedaco = caminho.slice(caminho.lastIndexOf("/") + 1) || "artigo";
      const outro = conferirCaminho(`/blog/${pedaco}`, paginas.filter((p) => p.id !== id).map((p) => p.caminho));
      return recusa("O endereço de um artigo começa com /blog/.", 422, {
        motivo: "caminho", sugestao: outro.ok ? outro.caminho : outro.sugestao,
      });
    }
    const publicada = pagina.versao !== null;

    let rev = pagina.rev;
    if (caminho !== pagina.caminho) {
      let mudado;
      try {
        mudado = await mudar(tenantId, id, rev, pagina.caminho, caminho, publicada);
      } finally {
        invalidar(tenantId, [pagina.caminho, caminho]);
      }
      if (mudado instanceof Response) return mudado;
      rev = mudado;
      // Antes do funil e da resposta: os dois perguntam se o site da loja busca o endereço novo.
      if (publicada) await levarEnderecoNaFrente(tenantId, pagina.caminho, caminho);
      if (pagina.situacao === "no_ar") await registrarNoFunil(tenantId, { modelo: pagina.modelo, caminho });
      if (pagina.situacao === "no_ar") avisarDaMudanca(tenantId, pagina, caminho);
      await levarTesteAoEndereco(tenantId, id, caminho);
    }

    // A mudança já foi feita: em rascunho, domínio que não se lê não vira erro.
    const dominios = await (publicada ? dominiosAtivos(tenantId) : dominiosAtivos(tenantId).catch(() => null));
    let url: string | null = null;
    if (publicada && dominios) {
      const ajustes = await ajustesDoSite(tenantId);
      if (ajustes) url = enderecoPublico({ site: getPublicSiteUrl(), loja: ajustes.endereco, dominios, caminho });
    }
    // Só com site na frente o domínio dela depende do caminho: o editor aberto precisa saber o do novo.
    const doSite = dominios?.frente ? { dominioDoSite: dominioDoSiteEm(dominios, caminho) } : {};
    return resposta({ rev, caminho, url, ...doSite } satisfies RespostaDoEndereco, 200);
  } catch (e) {
    return falhou("api/site/paginas/[id]/endereco PUT", tenantId, e, "Não deu pra mudar o endereço.");
  }
}
