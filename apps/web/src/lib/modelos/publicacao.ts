// apps/web/src/lib/modelos/publicacao.ts
import "server-only";

import { campanhasDaLoja, resposta } from "@/lib/bio/painel-api";
import { getPublicSiteUrl } from "@/lib/brand";
import { listarChats } from "@/lib/stores/chat-flows";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { registrarPaginasDoModelo } from "@/lib/stores/jornada-paginas-do-modelo";
import { ajustesDoSite } from "@/lib/stores/site-ajustes";
import {
  listarPaginas, listarRedirecionamentos, paginaDaLoja, publicadaDaPagina, publicarPagina, salvarPagina, type PaginaDoEditor,
} from "@/lib/stores/site-paginas";
import { getChatEnabled } from "@/lib/stores/tenant-settings";

import { ehCaminhoDeRascunho, slugDoTitulo } from "./blog/artigos";
import { invalidarPaginaDoSite } from "./cache";
import { conteudoSeguro } from "./campos";
import { trocarLoja } from "./contexto";
import { garantirEnderecoDaLoja } from "./endereco-da-loja";
import { lerMarca } from "./marca";
import { conflito, naoAchou, recusa, semModelo, type RespostaDaPublicacao } from "./painel-api";
import { enderecoPublico, faltaParaPublicar, mesmaFoto, paginasDoFunil, type DominiosAtivos } from "./publicar";
import { conteudoNaVersao, modeloPronto } from "./registro";

/** Pôr uma página no ar. Publicar e voltar versão passam por aqui. */

/** Os domínios próprios ativos da loja; pendente não conta. */
export async function dominiosAtivos(tenantId: string): Promise<DominiosAtivos> {
  const [links, site] = await Promise.all([getCustomDomain(tenantId, "links"), getCustomDomain(tenantId, "site")]);
  const ativo = (d: typeof links) => (d?.status === "active" ? d.hostname : null);
  return { links: ativo(links), site: ativo(site) };
}

/** O cache alcança em 5 min: falha aqui não desfaz o que já está gravado. */
export function invalidar(tenantId: string, caminhos: readonly string[]): void {
  try {
    invalidarPaginaDoSite(tenantId, caminhos);
  } catch (e) {
    console.error(`[site] invalidar ${tenantId}: ${(e as Error).message}`);
  }
}

/** Os endereços vivos da página entram no funil da Jornada. Nunca derruba quem chamou. */
export async function registrarNoFunil(tenantId: string, pagina: { modelo: string; caminho: string }): Promise<void> {
  try {
    const funil = modeloPronto(pagina.modelo)?.modelo.funil;
    const [ajustes, dominios] = await Promise.all([ajustesDoSite(tenantId), dominiosAtivos(tenantId)]);
    if (!funil || !ajustes) return;
    const enderecos = paginasDoFunil({
      site: getPublicSiteUrl(), loja: ajustes.endereco, dominios, caminho: pagina.caminho,
    });
    await registrarPaginasDoModelo(tenantId, enderecos, funil);
  } catch (e) {
    console.error(`[site] jornada ${tenantId}: ${(e as Error).message}`);
  }
}

/** O que falta, com o que a loja tem agora: marca, campanhas com link, chats que atendem e páginas. */
async function conferir(tenantId: string, pagina: PaginaDoEditor) {
  const pronto = modeloPronto(pagina.modelo);
  const trazido = pronto && conteudoNaVersao(pronto, pagina.rascunho, pagina.versaoDoModelo);
  if (!pronto || !trazido) return null;
  const [ajustes, campanhas, chats, chatLigado, paginas, redirecionamentos] = await Promise.all([
    ajustesDoSite(tenantId),
    campanhasDaLoja(tenantId),
    listarChats(tenantId),
    getChatEnabled(tenantId),
    listarPaginas(tenantId),
    listarRedirecionamentos(tenantId),
  ]);
  const base = {
    modelo: pronto.modelo,
    conteudo: conteudoSeguro(pronto.modelo, trazido),
    escondidas: pagina.escondidas,
    marca: lerMarca(ajustes?.marca),
    grupos: Object.fromEntries(campanhas.flatMap((c) => (c.slug ? [[c.id, c.slug]] : []))),
    chats: chatLigado
      ? chats.filter((c) => c.situacao === "published" && c.versaoPublicada !== null).map((c) => c.publicId)
      : [],
    // Endereço antigo que redireciona também leva a uma página.
    caminhos: [...paginas.map((p) => p.caminho), ...Object.keys(redirecionamentos)],
  };
  return (confirmadas: readonly string[]) => faltaParaPublicar({ ...base, confirmadas });
}

/** Endereços tentados quando dois artigos têm o mesmo título. */
const TENTATIVAS = 20;

/**
 * Antes do primeiro publicar de um artigo: grava o dia em que ele foi ao ar (uma vez só) e, se o endereço ainda é o
 * de rascunho, troca pelo do título. A página nunca esteve no ar, então não há o que redirecionar. null = `rev` velho.
 */
async function estrearArtigo(tenantId: string, pagina: PaginaDoEditor, rev: number): Promise<{ rev: number; caminho: string } | null> {
  const busca = typeof pagina.busca.publicado_em === "string" ? null : { ...pagina.busca, publicado_em: new Date().toISOString() };
  const titulo = pagina.rascunho.titulo;
  const marca = lerMarca((await ajustesDoSite(tenantId))?.marca);
  const slug = ehCaminhoDeRascunho(pagina.caminho) && typeof titulo === "string" ? slugDoTitulo(trocarLoja(titulo, marca)) : "";
  const usados = slug ? new Set((await listarPaginas(tenantId)).map((p) => p.caminho)) : new Set<string>();

  for (let n = 1, tentativas = 0; tentativas < TENTATIVAS; n++) {
    const caminho = !slug ? pagina.caminho : `/blog/${slug}${n === 1 ? "" : `-${n}`}`;
    if (slug && usados.has(caminho)) continue;
    tentativas++;
    if (!busca && caminho === pagina.caminho) return { rev, caminho };
    const salvo = await salvarPagina(tenantId, pagina.id, rev, {
      ...(busca ? { busca } : {}),
      ...(caminho === pagina.caminho ? {} : { caminho }),
    });
    if (salvo.ok) return { rev: salvo.rev, caminho };
    if (salvo.motivo === "rev") return null;
    // Tomado por outra aba no meio do caminho: tenta o próximo.
    if (salvo.motivo !== "caminho_em_uso") throw new Error(`endereço do artigo: ${salvo.motivo}`);
  }
  throw new Error("nenhum endereço livre para o artigo");
}

export async function publicarAPagina(o: {
  tenantId: string;
  userId: string | null;
  id: string;
  rev: number;
  confirmar: readonly string[];
}): Promise<Response> {
  const { tenantId, id } = o;
  const pagina = await paginaDaLoja(tenantId, id);
  if (!pagina) return naoAchou();
  if (pagina.rev !== o.rev) return conflito();
  const faltasCom = await conferir(tenantId, pagina);
  if (!faltasCom) return semModelo();

  // Só entra em `confirmed` a promessa que estava mesmo esperando.
  const novas = faltasCom(pagina.confirmadas).flatMap((f) => (f.confirmar && o.confirmar.includes(f.confirmar) ? [f.confirmar] : []));
  const confirmadas = [...new Set([...pagina.confirmadas, ...novas])];
  const faltas = faltasCom(confirmadas);
  if (faltas.length) return recusa("Ainda falta preencher.", 422, { motivo: "pendencias", faltas, rev: pagina.rev });

  const loja = await garantirEnderecoDaLoja(tenantId);
  const dominios = await dominiosAtivos(tenantId);
  let rev = pagina.rev;
  let caminho = pagina.caminho;
  if (novas.length) {
    const salvo = await salvarPagina(tenantId, id, rev, { confirmadas });
    if (!salvo.ok) return conflito();
    rev = salvo.rev;
  }
  if (pagina.modelo === "artigo" && pagina.versao === null) {
    const estreia = await estrearArtigo(tenantId, pagina, rev);
    if (!estreia) return conflito();
    ({ rev, caminho } = estreia);
  }

  const publicada = pagina.versao === null ? null : await publicadaDaPagina(tenantId, id);
  const rascunho = { conteudo: pagina.rascunho, escondidas: pagina.escondidas, versaoDoModelo: pagina.versaoDoModelo };
  let versao = pagina.versao ?? 0;
  try {
    if (publicada && mesmaFoto(publicada, rascunho)) {
      if (pagina.situacao === "pausada") {
        const religada = await salvarPagina(tenantId, id, rev, { situacao: "no_ar" });
        if (!religada.ok) return conflito();
        rev = religada.rev;
      } else if ((await paginaDaLoja(tenantId, id))?.rev !== rev) {
        // Outra publicação gravou depois da conferência: o `rev` daqui já não vale.
        return conflito();
      }
    } else {
      const feita = await publicarPagina(tenantId, id, rev, o.userId);
      if (!feita.ok) return feita.motivo === "rev" ? conflito() : naoAchou();
      ({ versao, rev } = feita);
    }
  } finally {
    // Mesmo com erro ou conflito: a gravação pode ter acontecido.
    invalidar(tenantId, [pagina.caminho, caminho]);
  }

  await registrarNoFunil(tenantId, { modelo: pagina.modelo, caminho });
  const url = enderecoPublico({ site: getPublicSiteUrl(), loja, dominios, caminho });
  const mudou = caminho === pagina.caminho ? {} : { caminho };
  return resposta({ rev, versao, url, situacao: "no_ar", ...mudou } satisfies RespostaDaPublicacao, 200);
}
