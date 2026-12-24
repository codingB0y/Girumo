import "server-only";

import { urlDaImagem } from "@/lib/bio/render/partes";
import { getPublicSiteUrl } from "@/lib/brand";
import { hostnameFromHostHeader, isFirstPartyHost, RAIZ_DOMINIO, SITE_DOMINIO } from "@/lib/custom-domains/host";
import { avisoDaLoja, permissaoDaPagina } from "@/lib/jornada/servidor";
import { getActiveDomainTenant } from "@/lib/stores/custom-domains";
import { chatPublicado } from "@/lib/stores/chat-flows";
import { marcaDaLoja } from "@/lib/stores/jornada-sites";
import { podeIndexar } from "@/lib/stores/site-paginas";
import {
  lerProdutoPorSlug, listarCatalogo, listarItensDoCarrinho, listarProdutosDaCategoria, listarProdutosDaPagina,
  type ItemDoCarrinho,
} from "@/lib/stores/store-products";

import { ajustesDaLoja, lojaDoEndereco, mapaDaLoja, medidorDaLoja, paginaPublicada } from "./cache";
import { caminhoValido, enderecoNoLugar, PEDACO_RE, slugDaCategoria, type Lugar } from "./caminho";
import { chatsDoModelo, conteudoSeguro, skusDoModelo, urlHttps } from "./campos";
import { nomeDoProduto } from "./catalogo/produtos";
import { caminhoNoAr, montarContexto, trocarLoja } from "./contexto";
import { comHexMaiusculo } from "./enderecos-antigos";
import type { AjustesDaLoja, MapaDoSite, PaginaLida } from "./leitura";
import { lerMarca } from "./marca";
import { buscaPadrao } from "./publicar";
import { conteudoNaVersao, modeloPronto } from "./registro";
import { renderNaoEncontrada, renderPagina } from "./render";
import { conferirSacola } from "./sacola/conferir";
import type { Busca, Conteudo, Marca, Modelo, ProdutoNaPagina, VendaDaPagina } from "./tipos";

/**
 * `GET|HEAD /s/<loja>/<caminho>` na Girumo e, no domínio de links, `/s/<caminho>` (o middleware reescreve para
 * `/s/_dominio/<caminho>`). Ordem: a página do caminho; o endereço antigo; a página do caminho de cima, se o modelo dela
 * tem `filhos`; o 404 com a cara da loja. O endereço antigo vem antes da de cima porque ela atende qualquer slug: depois
 * dela, o produto que mudou de slug nunca levaria ao novo. A CSP sai do middleware e o 308 de `app.`/apex do next.config.
 * O domínio do site da loja é da `rota-do-dominio.ts`, que usa as mesmas peças daqui.
 *
 * Cache, banco e modelos entram por parâmetro para o teste trocá-los sem rede.
 */
export const DEPS = {
  lojaDoEndereco,
  donoDoHost: getActiveDomainTenant,
  ajustes: ajustesDaLoja,
  pagina: paginaPublicada,
  mapa: mapaDaLoja,
  medidor: medidorDaLoja,
  aviso: avisoDaLoja,
  modelo: modeloPronto,
  produtos: listarProdutosDaPagina,
  /** Dos ids pedidos, os chats no ar DESTA loja. */
  chats: async (tenantId: string, ids: readonly string[]): Promise<string[]> => {
    const lidos = await Promise.all(ids.map((id) => chatPublicado(id)));
    return lidos.flatMap((c) => (c && c.tenantId === tenantId ? [c.publicId] : []));
  },
  catalogo: listarCatalogo,
  itens: listarItensDoCarrinho,
  produtoPorSlug: lerProdutoPorSlug,
  daCategoria: listarProdutosDaCategoria,
};
export type DepsDoSite = typeof DEPS;
/** O que desenhar uma página pede, venha a loja de onde vier. */
export type DepsDaPagina = Omit<DepsDoSite, "lojaDoEndereco" | "donoDoHost" | "ajustes" | "mapa">;

const HTML = {
  "content-type": "text/html; charset=utf-8",
  // O HTML leva o nonce desta request: guardado num cache compartilhado, valeria para todo mundo.
  "cache-control": "private, no-store",
  // Girumo e domínio de links nunca vão para a busca; no domínio do site, só a página (`naBusca`).
  "x-robots-tag": "noindex",
};
/** O teto de `site_redirects.from_path`. */
export const PEDIDO_MAX = 300;

export type Loja = {
  tenantId: string;
  ajustes: AjustesDaLoja;
  marca: Marca;
  lugar: Lugar;
  mapa: MapaDoSite;
  /** O domínio do site, quando a visita está nele: só ali a página pode ir para a busca. */
  dominio: string | null;
};

export async function responderSite(req: Request, segmentos: readonly string[], deps: DepsDoSite = DEPS): Promise<Response> {
  const [primeiro, ...resto] = segmentos;
  const caminho = caminhoPedido(req, resto.length);
  if (!primeiro || caminho.length > PEDIDO_MAX) return seco();
  try {
    const loja = await acharLoja(req, primeiro, caminho, deps);
    if (!loja) return seco();
    const situacao = doMapa(loja.mapa.paginas, caminho);
    if (situacao === "pausada") return seco();
    const propria = situacao ? await deps.pagina(loja.tenantId, caminho) : null;
    if (propria) return await pagina(req, loja, caminho, propria, null, deps);
    return await semPaginaPropria(req, loja, caminho, deps);
  } catch (e) {
    return foraDoAr(e);
  }
}

/** O caminho não tem página no ar: endereço antigo, página de cima com `filhos`, 404 com a cara da loja. */
export async function semPaginaPropria(req: Request, loja: Loja, caminho: string, deps: DepsDaPagina): Promise<Response> {
  const novo = doMapa(loja.mapa.redirecionamentos, caminho) ?? doMapa(loja.mapa.redirecionamentos, comHexMaiusculo(caminho));
  // O destino vem do banco e vira Location: fora do formato (`//evil.com`) seria redirecionamento aberto.
  if (caminhoValido(novo) && novo !== caminho) return paraOCaminhoNovo(req, loja, novo);
  const deCima = await paginaDeCima(loja, caminho, deps);
  if (deCima === "pausada") return loja.dominio ? naoEncontrada(req, loja) : seco();
  if (deCima) return pagina(req, loja, caminho, deCima.pagina, deCima.filho, deps);
  const doFilho = await filhoNoEnderecoNovo(loja, caminho, deps);
  return doFilho ? paraOCaminhoNovo(req, loja, doFilho) : naoEncontrada(req, loja);
}

export function foraDoAr(e: unknown): Response {
  // Sem o endereço pedido: a query e o caminho são texto de quem visita.
  console.error("[site] a página não abriu:", e instanceof Error ? e.message : "erro");
  return new Response("Não conseguimos abrir agora. Tente de novo em instantes.", {
    status: 503,
    headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex", "cache-control": "no-store" },
  });
}

/** O caminho vem de fora: `/constructor` não pode achar o que o objeto herda. */
export function doMapa<T>(mapa: Record<string, T>, caminho: string): T | null {
  return Object.hasOwn(mapa, caminho) ? mapa[caminho] : null;
}

/**
 * O caminho dentro da loja, letra por letra como veio na URL: é assim que `site_redirects.from_path` guarda, e página só
 * tem letra, número e hífen. `params` do Next chega decodificado, então daqui sai só QUANTOS pedaços são; eles são sempre
 * os últimos do `req.url`, com ou sem o `/_dominio` que o middleware põe.
 */
export function caminhoPedido(req: Request, pedacos: number): string {
  return `/${pedacos ? new URL(req.url).pathname.split("/").slice(-pedacos).join("/") : ""}`;
}

/**
 * Na Girumo, a loja vem do endereço; no domínio de lojista, só do host. Nenhum dos dois aceita o outro: `/s/<loja>` num
 * domínio de lojista mostraria a loja B no endereço da A. `_dominio` é o domínio de links, e `_raiz`, o do site: o mesmo
 * caminho não vale nos dois.
 */
export async function acharLoja(req: Request, primeiro: string, caminho: string, deps: Pick<DepsDoSite, "lojaDoEndereco" | "donoDoHost" | "ajustes" | "mapa">): Promise<Loja | null> {
  const host = hostnameFromHostHeader(req.headers.get("host"));
  const naGirumo = isFirstPartyHost(host);
  if (naGirumo === (primeiro === SITE_DOMINIO || primeiro === RAIZ_DOMINIO)) return null;
  if (primeiro === RAIZ_DOMINIO) {
    const dono = await deps.donoDoHost(host, "site");
    return dono ? lerLoja(dono, "principal", host, deps) : null;
  }
  // Fora do formato nem consulta: endereço inventado não vira chave de cache. No domínio de links, `/s` é de campanha.
  if (naGirumo ? !PEDACO_RE.test(primeiro) || primeiro.length > 40 : caminho === "/") return null;
  const tenantId = naGirumo ? await deps.lojaDoEndereco(primeiro) : await deps.donoDoHost(host, "links");
  const loja = tenantId ? await lerLoja(tenantId, naGirumo ? "girumo" : "links", null, deps) : null;
  // O endereço em cache pode ser um que a loja já largou.
  return loja && naGirumo && loja.ajustes.endereco !== primeiro ? null : loja;
}

/** Quem é a loja já foi decidido (pelo endereço ou pelo host). null = páginas prontas desligadas ou sem os dados do site. */
export async function lerLoja(tenantId: string, uso: Lugar["uso"], dominio: string | null, deps: Pick<DepsDoSite, "ajustes" | "mapa">): Promise<Loja | null> {
  const ajustes = await deps.ajustes(tenantId);
  if (!ajustes) return null;
  return { tenantId, ajustes, marca: lerMarca(ajustes.marca), lugar: { uso, loja: ajustes.endereco }, mapa: await deps.mapa(tenantId), dominio };
}

/** `/produto/<slug>` pela página de `/produto`; a de cima pausada tira os filhos do ar junto. null = nada disso. */
export async function paginaDeCima(
  loja: Loja, caminho: string, deps: Pick<DepsDoSite, "pagina" | "modelo">,
): Promise<{ pagina: PaginaLida; filho: string } | "pausada" | null> {
  const corte = caminho.lastIndexOf("/");
  if (corte <= 0 || !caminhoValido(caminho)) return null;
  const deCima = caminho.slice(0, corte);
  const situacao = doMapa(loja.mapa.paginas, deCima);
  if (situacao === "pausada") return situacao;
  const p = situacao ? await deps.pagina(loja.tenantId, deCima) : null;
  return p && deps.modelo(p.modelo)?.modelo.filhos ? { pagina: p, filho: caminho.slice(corte + 1) } : null;
}

/**
 * `/catalogo-velho/conjuntos` depois que a página mudou de endereço: o redirecionamento guarda só o dela, e os filhos vão
 * junto. null = o de cima não mudou, ou quem está lá não tem filhos.
 */
async function filhoNoEnderecoNovo(
  loja: Loja, caminho: string, deps: Pick<DepsDoSite, "pagina" | "modelo">,
): Promise<string | null> {
  const corte = caminho.lastIndexOf("/");
  if (corte <= 0 || !caminhoValido(caminho)) return null;
  const novo = doMapa(loja.mapa.redirecionamentos, caminho.slice(0, corte));
  if (!caminhoValido(novo) || doMapa(loja.mapa.paginas, novo) !== "no_ar") return null;
  const destino = `${novo === "/" ? "" : novo}${caminho.slice(corte)}`;
  const p = await deps.pagina(loja.tenantId, novo);
  return p && deps.modelo(p.modelo)?.modelo.filhos && destino !== caminho ? destino : null;
}

/** O endereço inteiro da página. `host` já conferido: na Girumo vale o público; no da loja, é dela (`acharLoja`). */
export function urlDaPagina(lugar: Lugar, host: string, caminho: string): string {
  const base = lugar.uso === "girumo" ? getPublicSiteUrl() : `https://${hostnameFromHostHeader(host)}`;
  return new URL(enderecoNoLugar(lugar, caminho), base).href;
}

/** O que a loja não escreveu sai do conteúdo da página. */
function lerBusca(
  bruto: Record<string, unknown>, modelo: Modelo, conteudo: Conteudo, marca: Marca, escondidas: readonly string[],
): Busca {
  const linha = (v: unknown, max: number) => (typeof v === "string" ? trocarLoja(v.trim(), marca).slice(0, max) : "");
  const padrao = buscaPadrao({ modelo, conteudo, marca, escondidas });
  const imagem = urlDaImagem(linha(bruto.imagem, 200) || (padrao.imagem ?? ""), 1200);
  return {
    titulo: linha(bruto.titulo, 120) || padrao.titulo,
    descricao: linha(bruto.descricao, 300) || padrao.descricao,
    imagem: imagem ? `${getPublicSiteUrl()}${imagem}` : null,
    // `seo.indexar` só vale no domínio do site: quem sabe é `naBusca`.
    indexar: false,
    canonica: null,
  };
}

function vendaDaPagina(loja: Loja, url: string, itens: readonly ItemDoCarrinho[]): VendaDaPagina {
  const links = itens.flatMap(({ sku }) => conferirSacola([{ sku, quantidade: 1 }], itens, url).pagamentos.map((g) => [sku, g.url] as const));
  // No host da Girumo, o mesmo para todas as lojas, o nome leva a marca da loja, como os da etiqueta.
  return {
    sacola: `girumo_sacola${loja.lugar.uso === "girumo" ? `_${marcaDaLoja(loja.tenantId)}` : ""}`,
    links: Object.fromEntries(links),
    conjunto: (pedido) => conferirSacola(pedido, itens, url),
  };
}

/** No domínio do site a página entra na busca, com o endereço dela lá como o único. */
function naBusca(busca: Busca, bruto: Record<string, unknown>, loja: Loja, caminho: string): Busca {
  return loja.dominio && podeIndexar(bruto) ? { ...busca, indexar: true, canonica: `https://${loja.dominio}${caminho}` } : busca;
}

/** Desenha a página lida. `caminho` é o do pedido. */
export async function pagina(req: Request, loja: Loja, caminho: string, p: PaginaLida, filho: string | null, deps: DepsDaPagina): Promise<Response> {
  const pronto = deps.modelo(p.modelo);
  const conteudo = pronto && conteudoNaVersao(pronto, p.publicada.conteudo, p.publicada.versaoDoModelo);
  if (!pronto || !conteudo) throw new Error(`modelo ${p.modelo} v${p.publicada.versaoDoModelo} sem como desenhar`);
  const deProdutos = pronto.modelo.filhos === "produto";
  if (deProdutos && filho === null) return paraAVitrine(req, loja);
  // Antes do resto: slug inventado não lê mais nada. Leitura que falha lança (503), e nunca vira 404.
  const doSlug = deProdutos && filho !== null ? await deps.produtoPorSlug(loja.tenantId, filho) : null;
  if (deProdutos && !doSlug) return naoEncontrada(req, loja);
  const [medidor, aviso] = await Promise.all([
    deps.medidor(loja.tenantId).catch(() => {
      console.error("[site] medidor da Jornada não lido");
      return null;
    }),
    deps.aviso(loja.tenantId),
  ]);
  // O preço, o estoque e o link vêm do catálogo, nunca do conteúdo. Catálogo fora não derruba a página.
  const porCategoria = pronto.modelo.filhos === "categoria";
  const { produtos, itens, categorias } = doSlug
    ? await lerDoProduto(loja, pronto.modelo, conteudo, doSlug.skus, deps)
    : await lerProdutos(loja, pronto.modelo, conteudo, deps);
  const daPagina = filho === null ? caminho : caminho.slice(0, caminho.lastIndexOf("/"));
  // Chat pausado, apagado ou de outra loja vira botão de WhatsApp. Leitura fora não derruba a página.
  const pedidos = chatsDoModelo(pronto.modelo, conteudoSeguro(pronto.modelo, conteudo), p.publicada.escondidas);
  const chats = pedidos.length
    ? await deps.chats(loja.tenantId, pedidos).catch(() => {
        console.error("[site] chat da página não lido");
        return [];
      })
    : [];
  const contexto = montarContexto({
    mapa: { ...loja.mapa, produto: paginaDeProdutoDaLoja(loja.mapa, deps.modelo) },
    modelo: pronto.modelo,
    modo: "publica",
    conteudo,
    marca: loja.marca,
    lugar: loja.lugar,
    escondidas: p.publicada.escondidas,
    grupos: p.grupos,
    venda: vendaDaPagina(loja, urlDaPagina(loja.lugar, req.headers.get("host") ?? "", caminho), itens),
    filho,
    produtos,
    chats,
    caminho: daPagina,
  });
  let busca = naBusca(
    lerBusca(p.busca, pronto.modelo, contexto.conteudo, loja.marca, p.publicada.escondidas), p.busca, loja, caminho,
  );
  if (porCategoria) {
    busca = { ...busca, canonica: urlDaPagina(loja.lugar, req.headers.get("host") ?? "", caminho) };
    // Sem o catálogo não se sabe o que existe: a página abre vazia, e nunca vira 404 nem redirecionamento.
    const doFilho = filho !== null && categorias ? pronto.modelo.resolverFilho?.(contexto, categorias) : undefined;
    if (doFilho === "nao_existe") return naoEncontrada(req, loja);
    if (doFilho === "vazio") return paraAGeral(req, loja.lugar, daPagina);
    if (doFilho) {
      busca.titulo = `${doFilho.titulo} · ${busca.titulo}`.slice(0, 120);
      busca.descricao = doFilho.descricao.slice(0, 300) || busca.descricao;
    }
  }
  if (doSlug) {
    busca = buscaDoProduto(busca, doSlug.skus, loja.marca, urlDaPagina(loja.lugar, req.headers.get("host") ?? "", caminho));
    // Saiu do catálogo: a página abre ("acabou" e os parecidos), fora da busca. Só esgotado continua nela.
    if (doSlug.saiuDoCatalogo) busca.indexar = false;
  }
  const html = renderPagina(
    { modelo: pronto.modelo, contexto, busca, medidor, rastreio: loja.ajustes.rastreio, aviso: permissaoDaPagina(req, loja.tenantId, aviso) },
    { modo: "publica", nonce: req.headers.get("x-nonce") },
  );
  return new Response(html, { status: 200, headers: busca.indexar ? semNoindex(HTML) : HTML });
}

const semNoindex = (headers: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(headers).filter(([nome]) => nome !== "x-robots-tag"));

/** O título, a descrição e a imagem são do produto: os da página valeriam para todos. */
function buscaDoProduto(busca: Busca, skus: readonly ProdutoNaPagina[], marca: Marca, canonica: string): Busca {
  const nome = nomeDoProduto(skus.map((s) => s.nome));
  const loja = marca.nome || "nossa loja";
  const resumo = skus.map((s) => s.vitrine.resumo).find(Boolean);
  return {
    ...busca,
    titulo: `${nome} · ${loja}`.slice(0, 120),
    descricao: (resumo || `${nome}: fotos, preço e como comprar na ${loja}.`).slice(0, 300),
    imagem: urlHttps(skus.flatMap((s) => s.fotos)[0]?.url) ?? busca.imagem,
    canonica,
  };
}

/**
 * Os SKUs do produto, os parecidos (mesma categoria, à venda) e o que o conteúdo cita; a venda é só a dos primeiros. O
 * que não for o produto pode faltar sem derrubar a página.
 */
async function lerDoProduto(
  loja: Loja, modelo: Modelo, conteudo: Record<string, unknown>, skus: ProdutoNaPagina[], deps: DepsDaPagina,
) {
  const ou = <T>(leitura: Promise<T[]>): Promise<T[]> =>
    leitura.catch(() => {
      console.error("[site] produtos da página não lidos");
      return [];
    });
  const { categoria, slug } = skus[0];
  const citados = skusDoModelo(modelo, conteudoSeguro(modelo, conteudo));
  const [daCategoria, doConteudo, itens] = await Promise.all([
    categoria ? ou(deps.daCategoria(loja.tenantId, slugDaCategoria(categoria))) : [],
    citados.length ? ou(deps.produtos(loja.tenantId, citados)) : [],
    ou(deps.itens(loja.tenantId, skus.map((s) => s.sku))),
  ]);
  const parecidos = daCategoria.filter((p) => p.temEstoque && p.slug !== slug);
  // Sem repetir: o produto costuma estar também no conteúdo, e valem as linhas dele.
  const vistos = new Set<string>();
  const produtos = [...skus, ...parecidos, ...doConteudo].filter((p) => !vistos.has(p.sku) && vistos.add(p.sku));
  return { produtos, itens, categorias: null };
}

/** `categorias` só na página de categorias; null = não lidas. Ela não vende pela sacola, então não tem `itens`. */
async function lerProdutos(loja: Loja, modelo: Modelo, conteudo: Record<string, unknown>, deps: DepsDaPagina) {
  const nada = { produtos: [], itens: [], categorias: null };
  const falhou = () => {
    console.error("[site] produtos da página não lidos");
    return nada;
  };
  if (modelo.filhos === "categoria") {
    return deps.catalogo(loja.tenantId).then((c) => ({ ...c, itens: [] }), falhou);
  }
  const skus = skusDoModelo(modelo, conteudoSeguro(modelo, conteudo));
  if (!skus.length) return nada;
  return Promise.all([deps.produtos(loja.tenantId, skus), deps.itens(loja.tenantId, skus)])
    .then(([produtos, itens]) => ({ produtos, itens, categorias: null }), falhou);
}

/** `/produto`, ou para onde ela mudou, se quem está lá no ar é um modelo de produto. */
export function paginaDeProdutoDaLoja(mapa: MapaDoSite, modelo: DepsDoSite["modelo"]): string | null {
  const caminho = caminhoNoAr(mapa, "/produto");
  // A página inicial não atende filhos.
  return caminho && caminho !== "/" && modelo(doMapa(mapa.modelos, caminho) ?? "")?.modelo.filhos === "produto" ? caminho : null;
}

/** `<caminho>` sem produto leva à Loja; sem ela, ao Catálogo. 302 sem cache: a loja ainda pode pôr a outra no ar. */
function paraAVitrine(req: Request, loja: Loja): Response {
  const { paginas, modelos } = loja.mapa;
  for (const modelo of ["loja", "catalogo"]) {
    const [caminho] = Object.keys(paginas)
      .filter((c) => paginas[c] === "no_ar" && doMapa(modelos, c) === modelo)
      .sort((a, b) => a.length - b.length || a.localeCompare(b));
    if (caminho) return paraAGeral(req, loja.lugar, caminho);
  }
  return naoEncontrada(req, loja);
}

/** Categoria que ficou vazia. 302 sem cache: o produto pode voltar. */
function paraAGeral(req: Request, lugar: Lugar, caminho: string): Response {
  return new Response(null, {
    status: 302,
    headers: { location: `${enderecoNoLugar(lugar, caminho)}${new URL(req.url).search}`, "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

/** `no-store`: a loja pode voltar ao caminho antigo, e um 301 guardado no navegador viraria laço. */
function paraOCaminhoNovo(req: Request, { lugar, dominio }: Loja, novo: string): Response {
  const headers = { location: `${enderecoNoLugar(lugar, novo)}${new URL(req.url).search}`, "cache-control": "no-store", "x-robots-tag": "noindex" };
  // No domínio do site o 301 é para a busca seguir e levar junto o que o endereço antigo valia.
  return new Response(null, { status: 301, headers: dominio ? semNoindex(headers) : headers });
}

function naoEncontrada(req: Request, loja: Loja): Response {
  const temInicio = doMapa(loja.mapa.paginas, "/") === "no_ar";
  const html = renderNaoEncontrada({
    marca: loja.marca,
    inicio: temInicio ? enderecoNoLugar(loja.lugar, "/") : null,
    nonce: req.headers.get("x-nonce"),
  });
  return new Response(html, { status: 404, headers: HTML });
}

/** Sem dizer se a loja existe, está desligada ou pausou a página. */
export function seco(): Response {
  return new Response("Página não encontrada.", { status: 404, headers: { ...HTML, "content-type": "text/plain; charset=utf-8" } });
}
