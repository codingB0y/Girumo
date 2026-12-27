import "server-only";

import { revalidateTag, unstable_cache } from "next/cache";

import { enderecosDaLoja, lerSite } from "@/lib/stores/jornada-sites";
import { listarProdutosParaABusca } from "@/lib/stores/store-products";

import { caminhoValido } from "./caminho";
import { UUID_RE } from "./campos";
import { fonteDoSite, type AjustesDaLoja, type BlogDaLoja, type MapaDoSite, type PaginaLida } from "./leitura";
import type { LojaNoAr } from "./tipos";

/**
 * Dado da página pública em cache (5 min); o HTML é montado a cada request, porque o nonce muda. Molde: `lib/bio/cache`.
 *
 * Dois passos: as tags de um `unstable_cache` são fixas ANTES de a função rodar, e a loja só se conhece depois do
 * endereço. O passo 1 acha a loja (tag do endereço); o passo 2 lê o que é dela, já com a tag da loja.
 *
 * O mapa da loja diz quais caminhos existem, numa chave só. Sem ele, cada caminho que alguém inventa seria uma leitura no
 * banco e uma entrada nova, e o caminho (que pode ter o e-mail de alguém) iria para o log do Next quando ela falha.
 *
 * O que vai para o cache é o dado cru do banco: ele sobrevive a um deploy, e quem confere é o código de agora. Erro de
 * banco lança, e o que lança não fica guardado.
 */

const REVALIDATE = 300;

export const tagDoEndereco = (endereco: string): string => `site-endereco:${endereco}`;
export const tagDaLoja = (tenantId: string): string => `site-loja:${tenantId}`;
export const tagDaPagina = (tenantId: string, caminho: string): string => `site-pagina:${tenantId}:${caminho}`;

export const tagDoMapa = (tenantId: string): string => `site-mapa:${tenantId}`;

export function tagsDaPagina(tenantId: string, caminhos: readonly string[]): string[] {
  return [tagDoMapa(tenantId), ...new Set(caminhos.filter(caminhoValido).map((c) => tagDaPagina(tenantId, c)))];
}

function guardado<T>(chave: string[], tags: string[], ler: () => Promise<T>): Promise<T> {
  return unstable_cache(ler, ["site", ...chave], { revalidate: REVALIDATE, tags })();
}

/** Os ids de campanha do conteúdo: campo `campanha` e link de grupo, onde estiverem. */
export function campanhasDoConteudo(conteudo: unknown): string[] {
  const ids = new Set<string>();
  const anda = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(anda);
    if (typeof v !== "object" || v === null) return;
    const o = v as Record<string, unknown>;
    if (typeof o.campanha === "string" && UUID_RE.test(o.campanha) && (o.tipo === undefined || o.tipo === "grupo")) ids.add(o.campanha);
    Object.values(o).forEach(anda);
  };
  anda(conteudo);
  return [...ids];
}

export function lojaDoEndereco(endereco: string): Promise<string | null> {
  return guardado(["endereco", endereco], [tagDoEndereco(endereco)], () => fonteDoSite.lojaDoEndereco(endereco));
}

export function ajustesDaLoja(tenantId: string): Promise<AjustesDaLoja | null> {
  return guardado(["ajustes", tenantId], [tagDaLoja(tenantId)], () => fonteDoSite.ajustes(tenantId));
}

/** Só para caminho que o mapa tem. */
export function paginaPublicada(tenantId: string, caminho: string): Promise<PaginaLida | null> {
  return guardado(["pagina", tenantId, caminho], [tagDaLoja(tenantId), tagDaPagina(tenantId, caminho)], async () => {
    const p = await fonteDoSite.pagina(tenantId, caminho);
    if (!p) return null;
    const campanhas = campanhasDoConteudo(p.publicada.conteudo);
    return { ...p, grupos: campanhas.length ? await fonteDoSite.slugsDosGrupos(tenantId, campanhas) : {} };
  });
}

export function mapaDaLoja(tenantId: string): Promise<MapaDoSite> {
  // `mapa3`: o que ficou guardado sem `mantidos` traz o endereço mantido como redirecionamento comum até vencer.
  return guardado(["mapa3", tenantId], [tagDaLoja(tenantId), tagDoMapa(tenantId)], () => fonteDoSite.mapa(tenantId));
}

/**
 * Os resumos dos artigos (não o texto deles: a entrada do cache tem teto) e a moldura. Mesmas tags do mapa, então
 * publicar, pausar e mudar de endereço derrubam.
 */
export function blogDaLoja(tenantId: string): Promise<BlogDaLoja & { grupos: Record<string, string> }> {
  return guardado(["blog", tenantId], [tagDaLoja(tenantId), tagDoMapa(tenantId)], async () => {
    const blog = await fonteDoSite.blog(tenantId);
    const campanhas = campanhasDoConteudo(blog.moldura?.conteudo);
    return { ...blog, grupos: campanhas.length ? await fonteDoSite.slugsDosGrupos(tenantId, campanhas) : {} };
  });
}

/** As do mapa: publicar, pausar e tirar do ar qualquer página derrubam. */
export const tagsDaLojaNoAr = (tenantId: string): string[] => [tagDaLoja(tenantId), tagDoMapa(tenantId)];

export function lojaPublicada(tenantId: string): Promise<LojaNoAr | null> {
  return guardado(["loja-no-ar", tenantId], tagsDaLojaNoAr(tenantId), () => fonteDoSite.loja(tenantId));
}

/** Mesmas tags do mapa: publicar, pausar e mudar a busca derrubam os dois. */
export function paginasDaBusca(tenantId: string): Promise<{ caminho: string; publicadaEm: string | null }[]> {
  return guardado(["busca", tenantId], [tagDaLoja(tenantId), tagDoMapa(tenantId)], () => fonteDoSite.paraABusca(tenantId));
}

/** Os endereços de produto do `sitemap.xml`, com as tags das páginas. */
export function produtosDaBusca(tenantId: string): Promise<{ slug: string; atualizadoEm: string }[]> {
  return guardado(["busca-produtos", tenantId], [tagDaLoja(tenantId), tagDoMapa(tenantId)], () => listarProdutosParaABusca(tenantId));
}

export function medidorDaLoja(tenantId: string): Promise<{ chave: string } | null> {
  return guardado(["medidor", tenantId], [tagDaLoja(tenantId)], () => fonteDoSite.medidor(tenantId));
}

/** Onde o cookie do visitante pode valer. Só o teste A/B pede, em domínio de lojista. */
export function hostsDaLoja(tenantId: string): Promise<string[]> {
  return guardado(["hosts", tenantId], [tagDaLoja(tenantId)], async () => (await enderecosDaLoja(await lerSite(tenantId))).dominios);
}

/** Publicar, pausar, voltar versão, trocar título ou caminho: `caminhos` = o de agora e o de antes. */
export function invalidarPaginaDoSite(tenantId: string, caminhos: readonly string[]): void {
  for (const tag of tagsDaPagina(tenantId, caminhos)) revalidateTag(tag);
}

/**
 * Tudo da loja: ligar e desligar, marca, rastreio, redirecionamento, campanha que mudou de link. `enderecos` = o `<loja>`
 * novo e o antigo, quando ele muda (ou nasce).
 */
export function invalidarSiteDaLoja(tenantId: string, enderecos: readonly string[] = []): void {
  revalidateTag(tagDaLoja(tenantId));
  for (const e of new Set(enderecos)) if (e) revalidateTag(tagDoEndereco(e));
}
