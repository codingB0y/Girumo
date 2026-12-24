import "server-only";

import { revalidateTag, unstable_cache } from "next/cache";

import { listarItensDoCarrinho, listarProdutosDaPagina, type ItemDoCarrinho } from "@/lib/stores/store-products";

import { caminhoValido } from "./caminho";
import { UUID_RE } from "./campos";
import { fonteDoSite, type AjustesDaLoja, type MapaDoSite, type PaginaLida } from "./leitura";
import type { ProdutoNaPagina } from "./tipos";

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
/** Preço e estoque da página. A sacola não passa por aqui: confere na tabela a cada abertura. */
const REVALIDATE_DOS_PRODUTOS = 60;

export const tagDoEndereco = (endereco: string): string => `site-endereco:${endereco}`;
export const tagDaLoja = (tenantId: string): string => `site-loja:${tenantId}`;
export const tagDaPagina = (tenantId: string, caminho: string): string => `site-pagina:${tenantId}:${caminho}`;

export const tagDoMapa = (tenantId: string): string => `site-mapa:${tenantId}`;

export function tagsDaPagina(tenantId: string, caminhos: readonly string[]): string[] {
  return [tagDoMapa(tenantId), ...new Set(caminhos.filter(caminhoValido).map((c) => tagDaPagina(tenantId, c)))];
}

function guardado<T>(chave: string[], tags: string[], ler: () => Promise<T>, revalidate = REVALIDATE): Promise<T> {
  return unstable_cache(ler, ["site", ...chave], { revalidate, tags })();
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
  return guardado(["mapa", tenantId], [tagDaLoja(tenantId), tagDoMapa(tenantId)], () => fonteDoSite.mapa(tenantId));
}

export function medidorDaLoja(tenantId: string): Promise<{ chave: string } | null> {
  return guardado(["medidor", tenantId], [tagDaLoja(tenantId)], () => fonteDoSite.medidor(tenantId));
}

export type ProdutosDaLoja = { produtos: ProdutoNaPagina[]; itens: ItemDoCarrinho[] };

/**
 * O `unstable_cache` entrega o que venceu e renova por trás: em página parada, a primeira visita do dia veria o preço, o
 * link e o produto escondido de ontem. Passou da idade, lê agora.
 */
export async function naIdade<T>(guardada: () => Promise<T & { em: number }>, ler: () => Promise<T>, agora = Date.now()): Promise<T> {
  const g = await guardada();
  return agora - g.em <= REVALIDATE_DOS_PRODUTOS * 1000 ? g : ler();
}

/** Os produtos escolhidos na página: o que ela mostra e o que monta o link de pagamento. */
export function produtosDaLoja(tenantId: string, skus: readonly string[]): Promise<ProdutosDaLoja> {
  const ler = async (): Promise<ProdutosDaLoja> => {
    const [produtos, itens] = await Promise.all([listarProdutosDaPagina(tenantId, skus), listarItensDoCarrinho(tenantId, skus)]);
    return { produtos, itens };
  };
  const guardada = () =>
    guardado(["produtos", tenantId, skus.join()], [tagDaLoja(tenantId)], async () => ({ ...(await ler()), em: Date.now() }), REVALIDATE_DOS_PRODUTOS);
  return naIdade(guardada, ler);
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
