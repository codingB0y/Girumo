import "server-only";

import { urlDaImagem } from "@/lib/bio/render/partes";
import { getPublicSiteUrl } from "@/lib/brand";
import { hostnameFromHostHeader, isFirstPartyHost, RAIZ_DOMINIO, SITE_DOMINIO } from "@/lib/custom-domains/host";
import { avisoDaLoja, permissaoDaPagina } from "@/lib/jornada/servidor";
import { getActiveDomainTenant } from "@/lib/stores/custom-domains";
import { chatPublicado } from "@/lib/stores/chat-flows";
import { marcaDaLoja } from "@/lib/stores/jornada-sites";
import { podeIndexar } from "@/lib/stores/site-paginas";
import { lerBrindeDaLoja } from "@/lib/stores/store-product-sync";
import {
  lerProdutoPorSlug, listarCatalogo, listarItensDoCarrinho, listarParecidos, listarProdutosDaPagina,
  type ItemDoCarrinho,
} from "@/lib/stores/store-products";

import { ajustesDaLoja, blogDaLoja, hostsDaLoja, lojaDoEndereco, lojaPublicada, mapaDaLoja, medidorDaLoja, paginaPublicada } from "./cache";
import { datasDoArtigo } from "./blog/artigos";
import { caminhoDoFeed } from "./blog/feed";
import { caminhoValido, enderecoNoLugar, PEDACO_RE, type Lugar } from "./caminho";
import { chatsDoModelo, conteudoSeguro, skusDoModelo } from "./campos";
import { caminhoNoAr, montarContexto, trocarLojaEMes } from "./contexto";
import { enderecosMantidos } from "./endereco-mantido";
import { comHexMaiusculo } from "./enderecos-antigos";
import type { AjustesDaLoja, MapaDoSite, PaginaLida } from "./leitura";
import { modeloLoja } from "./loja";
import { lerMarca } from "./marca";
import { textoCru } from "./partes";
import { buscaDoProduto } from "./produto/busca";
import { buscaPadrao } from "./publicar";
import { conteudoNaVersao, modeloPronto } from "./registro";
import { renderNaoEncontrada, renderPagina } from "./render";
import { conferirSacola } from "./sacola/conferir";
import type { ArtigoNaLista, Busca, Conteudo, ContextoDaPagina, LojaNoAr, Marca, Modelo, ProdutoNaPagina, VendaDaPagina } from "./tipos";
import { sortearNaPagina } from "./teste-ab/na-pagina";

/**
 * `GET|HEAD /s/<loja>/<caminho>` na Girumo e, no domínio de links, `/s/<caminho>` (o middleware reescreve para
 * `/s/_dominio/<caminho>`). Ordem: a página do caminho; o endereço antigo; a página do caminho de cima, se o modelo dela
 * tem `filhos`; o 404 com a cara da loja. O endereço antigo vem antes da de cima porque ela atende qualquer slug: depois
 * dela, o produto que mudou de slug nunca levaria ao novo. O endereço mantido (`endereco-mantido.ts`) é um filho que abre fora
 * do caminho dele. A CSP sai do middleware e o 308 de `app.`/apex do next.config.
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
  blog: blogDaLoja,
  loja: lojaPublicada,
  aviso: avisoDaLoja,
  modelo: modeloPronto,
  produtos: listarProdutosDaPagina,
  brinde: lerBrindeDaLoja,
  /** Dos ids pedidos, os chats no ar DESTA loja. */
  chats: async (tenantId: string, ids: readonly string[]): Promise<string[]> => {
    const lidos = await Promise.all(ids.map((id) => chatPublicado(id)));
    return lidos.flatMap((c) => (c && c.tenantId === tenantId ? [c.publicId] : []));
  },
  catalogo: listarCatalogo,
  itens: listarItensDoCarrinho,
  produtoPorSlug: lerProdutoPorSlug,
  parecidos: listarParecidos,
  /** Onde o cookie do visitante pode valer. Só lido com teste A/B rodando, em domínio de lojista. */
  hostsDaLoja,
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
  const mantidos = enderecosMantidos(loja.mapa, deps.modelo);
  const mantido = mantidos.leva.get(caminho) ?? (mantidos.abre.has(caminho) ? null : mantidos.visto.get(caminho));
  if (mantido) return paraOCaminhoNovo(req, loja, mantido);
  const novo = doMapa(loja.mapa.redirecionamentos, caminho) ?? doMapa(loja.mapa.redirecionamentos, comHexMaiusculo(caminho));
  // O destino vem do banco e vira Location: fora do formato (`//evil.com`) seria redirecionamento aberto.
  if (caminhoValido(novo) && novo !== caminho) return paraOCaminhoNovo(req, loja, mantidos.destino(novo));
  const deCima = await paginaDeCima(loja, caminho, deps);
  if (deCima === "pausada") return loja.dominio ? naoEncontrada(req, loja) : seco();
  if (deCima) return pagina(req, loja, caminho, deCima.pagina, deCima, deps);
  // Responde como o de baixo responderia, e nunca leva a outro lugar.
  if (mantidos.abre.has(caminho)) return naoEncontrada(req, loja);
  const doFilho = await filhoNoEnderecoNovo(loja, caminho, deps);
  return doFilho ? paraOCaminhoNovo(req, loja, mantidos.destino(doFilho)) : naoEncontrada(req, loja);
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

/**
 * `/produto/<slug>`, ou o endereço mantido dele, pela página de `/produto`; a de cima pausada tira os filhos do ar junto.
 * null = nada disso. `caminho` da resposta = o da página de cima.
 */
export async function paginaDeCima(
  loja: Loja, pedido: string, deps: Pick<DepsDoSite, "pagina" | "modelo">,
): Promise<(DeBaixo & { pagina: PaginaLida }) | "pausada" | null> {
  const caminho = enderecosMantidos(loja.mapa, deps.modelo).abre.get(pedido) ?? pedido;
  const corte = caminho.lastIndexOf("/");
  if (corte <= 0 || !caminhoValido(caminho)) return null;
  const deCima = caminho.slice(0, corte);
  const situacao = doMapa(loja.mapa.paginas, deCima);
  if (situacao === "pausada") return situacao;
  const p = situacao ? await deps.pagina(loja.tenantId, deCima) : null;
  return p && deps.modelo(p.modelo)?.modelo.filhos ? { pagina: p, filho: caminho.slice(corte + 1), caminho: deCima } : null;
}

/** O filho e o caminho da página que o atende. */
type DeBaixo = { filho: string; caminho: string };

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

/** O que a loja não escreveu sai do conteúdo da página. A foto sai no endereço da própria página (`url`). */
export function lerBusca(
  bruto: Record<string, unknown>, modelo: Modelo, conteudo: Conteudo, marca: Marca, escondidas: readonly string[], url: string,
  artigos: readonly ArtigoNaLista[] = [],
): Busca {
  const linha = (v: unknown, max: number) => (typeof v === "string" ? trocarLojaEMes(v.trim(), marca).slice(0, max) : "");
  const padrao = buscaPadrao({ modelo, conteudo, marca, escondidas, artigos });
  const imagem = urlDaImagem(linha(bruto.imagem, 200) || (padrao.imagem ?? ""), 1200);
  return {
    titulo: linha(bruto.titulo, 120) || padrao.titulo,
    descricao: linha(bruto.descricao, 300) || padrao.descricao,
    imagem: imagem ? new URL(imagem, url).href : null,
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

/** Os produtos que uma página desenha e o que o filho muda nela. */
type Lido = {
  produtos: readonly ProdutoNaPagina[];
  itens: readonly ItemDoCarrinho[];
  /** Só em modelo com `filhos`. `busca` já vem com o endereço desta página como canônica. */
  /** `escrita` = o `seo` da página, como foi gravado. */
  busca?(busca: Busca, contexto: ContextoDaPagina, escrita: Record<string, unknown>): Busca | "nao_existe" | "vazio";
};
type PedidoDeLeitura = {
  loja: Loja; modelo: Modelo; conteudo: Record<string, unknown>; filho: string | null; deps: DepsDaPagina;
};
export type EnderecoNaBusca = { caminho: string; publicadaEm: string | null };
type DepsDaBusca = Pick<DepsDoSite, "modelo" | "pagina" | "catalogo"> & {
  produtosDaBusca(tenantId: string): Promise<{ slug: string; atualizadoEm: string }[]>;
};

type Filhos = {
  /**
   * O que ler para `<caminho>/<filho>` (`filho` null = o próprio caminho). `"nao_existe"` = 404 com a cara da loja;
   * `"sem_filho"` = o caminho sozinho não é página e leva à vitrine.
   */
  ler(o: PedidoDeLeitura): Promise<Lido | "nao_existe" | "sem_filho">;
  /** O caminho sozinho não é página: não vai para o `sitemap.xml`, nem para a lista da frente, nem para os avisos. */
  soDeBaixo?: true;
  /** Os endereços de baixo que o `sitemap.xml` lista. `paginas` = as que a busca pode mostrar: sem a de cima, nenhum. */
  naBusca(loja: Loja, paginas: readonly EnderecoNaBusca[], deps: DepsDaBusca): Promise<EnderecoNaBusca[]>;
};

/**
 * Os endereços de baixo como a visita os vê (o mantido, quando há). Sai o que hoje abre outra coisa: uma página só dele, ou
 * outro produto, que já está na lista.
 */
function comoAVisitaVe(loja: Loja, modelo: DepsDoSite["modelo"], dentro: readonly EnderecoNaBusca[]): EnderecoNaBusca[] {
  const { abre, visto } = enderecosMantidos(loja.mapa, modelo);
  return dentro.flatMap((p) => {
    const mantido = visto.get(p.caminho);
    if (mantido) return [{ ...p, caminho: mantido }];
    return abre.has(p.caminho) || doMapa(loja.mapa.paginas, p.caminho) ? [] : [p];
  });
}

/**
 * Cada tipo de `filhos`: o que carregar, quando é 404 ou manda para outro lugar, o que muda na busca e no sitemap. Modelo
 * novo com páginas embaixo entra aqui, e a rota pública e a do domínio não mudam.
 */
export const FILHOS: Readonly<Record<NonNullable<Modelo["filhos"]>, Filhos>> = {
  produto: {
    soDeBaixo: true,
    async ler({ loja, modelo, conteudo, filho, deps }) {
      if (filho === null) return "sem_filho";
      const achado = await deps.produtoPorSlug(loja.tenantId, filho);
      if (!achado) return "nao_existe";
      return {
        ...(await lerDoProduto(loja, modelo, conteudo, achado.skus, deps)),
        busca(busca, contexto, escrita) {
          const doProduto = buscaDoProduto(busca, contexto, escrita);
          // Saiu do catálogo: a página abre ("acabou" e os parecidos), fora da busca. Só esgotado continua nela.
          return achado.saiuDoCatalogo ? { ...doProduto, indexar: false } : doProduto;
        },
      };
    },
    // Um endereço por produto à venda. Catálogo fora deixa o mapa só com as páginas (e nada fica guardado).
    async naBusca(loja, paginas, deps) {
      const deCima = paginaDeProdutoDaLoja(loja.mapa, deps.modelo);
      if (!deCima || !paginas.some((p) => p.caminho === deCima)) return [];
      const produtos = await deps.produtosDaBusca(loja.tenantId).catch(() => {
        console.error("[site] produtos do sitemap não lidos");
        return [];
      });
      return comoAVisitaVe(loja, deps.modelo, produtos.map((p) => ({ caminho: `${deCima}/${p.slug}`, publicadaEm: p.atualizadoEm })));
    },
  },
  categoria: {
    // Ela não vende pela sacola, então não tem `itens`.
    async ler({ loja, modelo, filho, deps }) {
      const catalogo = await deps.catalogo(loja.tenantId).catch(() => {
        console.error("[site] produtos da página não lidos");
        return null;
      });
      return {
        produtos: catalogo?.produtos ?? [],
        itens: [],
        busca(busca, contexto) {
          // Sem o catálogo não se sabe o que existe: a página abre vazia, e nunca vira 404 nem redirecionamento.
          const doFilho = filho !== null && catalogo ? modelo.resolverFilho?.(contexto, catalogo.categorias) : undefined;
          if (!doFilho) return busca;
          if (typeof doFilho === "string") return doFilho;
          return {
            ...busca,
            titulo: doFilho.inteiro ? doFilho.titulo : `${doFilho.titulo} · ${busca.titulo}`.slice(0, 120),
            descricao: doFilho.descricao.slice(0, 300) || busca.descricao,
            imagem: doFilho.imagem ?? busca.imagem,
          };
        },
      };
    },
    // Os produtos com página dentro do catálogo. As categorias são recortes da mesma lista e não entram. O dia é o da
    // publicação do catálogo: o da leitura na Yampi muda várias vezes por dia sem nada ter mudado.
    async naBusca(loja, paginas, deps) {
      const deCima = paginas.flatMap((p) => {
        const pronto = deps.modelo(doMapa(loja.mapa.modelos, p.caminho) ?? "");
        return pronto?.modelo.comPagina ? [{ ...p, pronto }] : [];
      });
      if (!deCima.length) return [];
      try {
        const { produtos } = await deps.catalogo(loja.tenantId);
        const dentro = await Promise.all(deCima.map(async ({ caminho, publicadaEm, pronto }) => {
          const lida = await deps.pagina(loja.tenantId, caminho);
          const conteudo = lida && conteudoNaVersao(pronto, lida.publicada.conteudo, lida.publicada.versaoDoModelo);
          const comPagina = conteudo ? pronto.modelo.comPagina!({ conteudo: conteudoSeguro(pronto.modelo, conteudo), produtos, caminho }) : [];
          return comPagina.map(({ slug }) => ({ caminho: `${caminho}/${slug}`, publicadaEm }));
        }));
        return comoAVisitaVe(loja, deps.modelo, dentro.flat());
      } catch {
        console.error("[site] páginas de produto do sitemap não lidas");
        return [];
      }
    },
  },
};

/** Página sem filhos: os produtos que o conteúdo cita. Catálogo fora não derruba a página. */
async function lerDoConteudo({ loja, modelo, conteudo, deps }: PedidoDeLeitura): Promise<Lido> {
  const nada = { produtos: [], itens: [] };
  const skus = skusDoModelo(modelo, conteudoSeguro(modelo, conteudo), { semDados: true });
  if (!skus.length && !modelo.catalogoInteiro) return nada;
  const falhou = (oQue: string) => () => {
    console.error(`[site] ${oQue} da página não lidos`);
    return null;
  };
  const [catalogo, produtos, itens] = await Promise.all([
    modelo.catalogoInteiro ? deps.catalogo(loja.tenantId).then((c) => c.produtos, falhou("catálogo")) : null,
    skus.length ? deps.produtos(loja.tenantId, skus).catch(falhou("produtos")) : null,
    skus.length ? deps.itens(loja.tenantId, skus).catch(falhou("itens")) : null,
  ]);
  // Sem um dos dois, o escolhido não se vende: fica o que o catálogo já trouxe.
  if (!produtos || !itens) return { ...nada, produtos: catalogo ?? [] };
  // A ordem é a do catálogo (a da prévia); o escolhido entra no lugar dele com o que a leitura direta trouxe.
  const frescos = new Map(produtos.map((p) => [p.sku, p]));
  const noCatalogo = new Set((catalogo ?? []).map((p) => p.sku));
  const juntos = catalogo ? [...catalogo.map((p) => frescos.get(p.sku) ?? p), ...produtos.filter((p) => !noCatalogo.has(p.sku))] : produtos;
  return { produtos: juntos, itens };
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
  const citados = skusDoModelo(modelo, conteudoSeguro(modelo, conteudo), { semDados: true });
  const [parecidos, doConteudo, itens] = await Promise.all([
    categoria ? ou(deps.parecidos(loja.tenantId, categoria, slug)) : [],
    citados.length ? ou(deps.produtos(loja.tenantId, citados)) : [],
    ou(deps.itens(loja.tenantId, skus.map((s) => s.sku))),
  ]);
  // Sem repetir: o produto costuma estar também no conteúdo, e valem as linhas dele.
  const vistos = new Set<string>();
  const produtos = [...skus, ...parecidos.filter((p) => p.temEstoque && p.slug !== slug), ...doConteudo].filter((p) => !vistos.has(p.sku) && vistos.add(p.sku));
  return { produtos, itens };
}

/** As mesmas leituras, anotando se alguma falhou: a página abre assim mesmo, mas saiu pela metade. */
function anotarFalhas(deps: DepsDaPagina): { deps: DepsDaPagina; falhou: () => boolean } {
  let falhou = false;
  const anotada = (ler: (...a: unknown[]) => unknown) => (...a: unknown[]) => {
    const lido = ler(...a);
    if (lido instanceof Promise) lido.catch(() => (falhou = true));
    return lido;
  };
  const anotadas = Object.fromEntries(Object.entries(deps).map(([nome, ler]) => [nome, anotada(ler as (...a: unknown[]) => unknown)]));
  return { deps: anotadas as DepsDaPagina, falhou: () => falhou };
}

/** Desenha a página lida. `caminho` é o do pedido, o que a visita vê; `deBaixo` = é um filho dela, more onde morar. */
export async function pagina(req: Request, loja: Loja, caminho: string, p: PaginaLida, deBaixo: DeBaixo | null, leituras: DepsDaPagina): Promise<Response> {
  const { deps, falhou } = anotarFalhas(leituras);
  const filho = deBaixo?.filho ?? null;
  const pronto = deps.modelo(p.modelo);
  const conteudo = pronto && conteudoNaVersao(pronto, p.publicada.conteudo, p.publicada.versaoDoModelo);
  if (!pronto || !conteudo) throw new Error(`modelo ${p.modelo} v${p.publicada.versaoDoModelo} sem como desenhar`);
  // Antes do resto: filho que não existe não lê mais nada. Leitura que falha lança (503), e nunca vira 404.
  const ler = pronto.modelo.filhos ? FILHOS[pronto.modelo.filhos].ler : lerDoConteudo;
  const lido = await ler({ loja, modelo: pronto.modelo, conteudo, filho, deps });
  if (lido === "sem_filho") return paraAVitrine(req, loja);
  if (lido === "nao_existe") return naoEncontrada(req, loja);
  const { produtos, itens } = lido;
  const [medidor, aviso, brinde] = await Promise.all([
    deps.medidor(loja.tenantId).catch(() => {
      console.error("[site] medidor da Jornada não lido");
      return null;
    }),
    deps.aviso(loja.tenantId),
    pronto.modelo.mostraBrinde
      ? deps.brinde(loja.tenantId).catch(() => {
          console.error("[site] brinde da página não lido");
          return null;
        })
      : null,
  ]);
  const daPagina = deBaixo?.caminho ?? caminho;
  // Sem Jornada não há quem conte, e página com filhos não tem teste: a publicada, como sempre.
  const sorteio = p.teste && medidor && filho === null && !pronto.modelo.filhos
    ? await sortearNaPagina(req, loja.tenantId, p.teste, deps.hostsDaLoja)
    : null;
  // Chat pausado, apagado ou de outra loja vira botão de WhatsApp. Leitura fora não derruba a página.
  const pedidos = chatsDoModelo(pronto.modelo, conteudoSeguro(pronto.modelo, conteudo), p.publicada.escondidas);
  const chats = pedidos.length
    ? await deps.chats(loja.tenantId, pedidos).catch(() => {
        console.error("[site] chat da página não lido");
        return [];
      })
    : [];
  const doBlog = pronto.modelo.blog ? await lerBlog(loja, pronto.modelo.blog, deps) : null;
  // Sem a Loja, a página mostra o que mostrava antes dela.
  const lojaNoAr = pronto.modelo.prateleirasDaLoja
    ? await deps.loja(loja.tenantId).catch(() => {
        console.error("[site] prateleiras da Loja não lidas");
        return null;
      })
    : null;
  // Sem o catálogo inteiro, os das prateleiras são lidos à parte: junto de `produtos` eles mudariam os parecidos.
  const produtosDaLoja = lojaNoAr && !pronto.modelo.catalogoInteiro ? await lerDasPrateleiras(loja.tenantId, lojaNoAr, deps) : undefined;
  const url = urlDaPagina(loja.lugar, req.headers.get("host") ?? "", caminho);
  const doArtigo = pronto.modelo.blog === "artigo" ? conteudoSeguro(pronto.modelo, conteudo) : null;
  const contexto = montarContexto({
    mapa: { ...loja.mapa, produto: paginaDeProdutoDaLoja(loja.mapa, deps.modelo), vistos: enderecosMantidos(loja.mapa, deps.modelo).visto },
    url,
    ...(doBlog ? { artigos: doBlog.artigos, moldura: doBlog.moldura } : {}),
    loja: lojaNoAr,
    produtosDaLoja,
    ...(doArtigo
      ? {
          datas: datasDoArtigo({
            data: textoCru(doArtigo, "data"), atualizado: textoCru(doArtigo, "atualizado"),
            primeira: p.busca.publicado_em, publicadaEm: p.publicadaEm ?? null,
          }),
        }
      : {}),
    ...(pronto.modelo.comData && p.publicadaEm ? { datas: { publicadoEm: p.publicadaEm, atualizadoEm: p.publicadaEm } } : {}),
    modelo: pronto.modelo,
    modo: "publica",
    contaVisitas: Boolean(medidor),
    conteudo: sorteio?.texto ? { ...conteudo, [sorteio.texto.campo]: sorteio.texto.valor } : conteudo,
    marca: loja.marca,
    lugar: loja.lugar,
    escondidas: p.publicada.escondidas,
    grupos: { ...doBlog?.grupos, ...p.grupos },
    venda: vendaDaPagina(loja, url, itens),
    brinde,
    filho,
    produtos,
    chats,
    caminho: daPagina,
  });
  let busca = naBusca(
    lerBusca(p.busca, pronto.modelo, contexto.conteudo, loja.marca, p.publicada.escondidas, url, doBlog?.artigos),
    p.busca, loja, caminho,
  );
  if (lido.busca) {
    const doFilho = lido.busca({ ...busca, canonica: url }, contexto, p.busca);
    if (doFilho === "nao_existe") return naoEncontrada(req, loja);
    if (doFilho === "vazio") return paraAGeral(req, loja.lugar, daPagina);
    busca = doFilho;
  }
  const html = renderPagina(
    {
      modelo: pronto.modelo, contexto, busca, medidor: sorteio?.semMedidor ? null : medidor, rastreio: loja.ajustes.rastreio,
      feed: loja.dominio && pronto.modelo.blog && pronto.modelo.blog !== "bloco" ? feedDaLoja(loja.mapa, deps.modelo) : null,
      aviso: permissaoDaPagina(req, loja.tenantId, aviso), semMedir: sorteio?.semMedidor, confereCookie: sorteio?.confere,
      tirarGv: sorteio?.tirarGv,
    },
    { modo: "publica", nonce: req.headers.get("x-nonce") },
  );
  const headers = new Headers(busca.indexar ? semNoindex(HTML) : HTML);
  for (const cookie of sorteio?.cookies ?? []) headers.append("set-cookie", cookie);
  // Para o site da loja que fica na frente (`frente.ts`). Pela metade (sem os produtos, por exemplo), ele pode preferir a
  // página que já tinha. Inteira, sem aviso de cookies nem teste A/B, ela é a mesma para todo mundo, menos o nonce: dá para
  // guardar uma cópia por tantos segundos, trocando o nonce a cada entrega. Sem saber do aviso (`undefined`), não dá.
  if (loja.dominio && falhou()) headers.set("x-girumo-incompleta", "1");
  else if (loja.dominio && aviso === null && !p.teste) headers.set("x-girumo-copia", "60");
  return new Response(html, { status: 200, headers });
}

/** Leitura fora = o menu fica sem as prateleiras. */
async function lerDasPrateleiras(tenantId: string, lojaNoAr: LojaNoAr, deps: DepsDaPagina): Promise<ProdutoNaPagina[]> {
  const skus = skusDoModelo(modeloLoja, conteudoSeguro(modeloLoja, lojaNoAr.conteudo), { semDados: true });
  if (!skus.length) return [];
  return deps.produtos(tenantId, skus).catch(() => {
    console.error("[site] produtos das prateleiras não lidos");
    return [];
  });
}

const semNoindex = (headers: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(headers).filter(([nome]) => nome !== "x-robots-tag"));

/** Blog fora não derruba o artigo nem o início: eles abrem sem o que viria dele. A lista sem os artigos é 503, não vazia. */
const lerBlog = (loja: Loja, tipo: NonNullable<Modelo["blog"]>, deps: DepsDaPagina) =>
  deps.blog(loja.tenantId).catch((e: unknown) => {
    if (tipo === "lista") throw e;
    console.error("[site] artigos do blog não lidos");
    return { artigos: [], moldura: null, grupos: {} };
  });

/** `/produto`, ou para onde ela mudou, se quem está lá no ar é um modelo de produto. */
export function paginaDeProdutoDaLoja(mapa: MapaDoSite, modelo: DepsDoSite["modelo"]): string | null {
  const caminho = caminhoNoAr(mapa, "/produto");
  // A página inicial não atende filhos.
  return caminho && caminho !== "/" && modelo(doMapa(mapa.modelos, caminho) ?? "")?.modelo.filhos === "produto" ? caminho : null;
}

/** O caminho do feed do blog no ar: um por loja, o da página que dá a moldura dos artigos (`blogNoAr`). null = sem blog. */
export function feedDaLoja(mapa: MapaDoSite, modelo: DepsDoSite["modelo"]): string | null {
  const [blog] = Object.keys(mapa.paginas)
    .filter((c) => mapa.paginas[c] === "no_ar" && modelo(doMapa(mapa.modelos, c) ?? "")?.modelo.blog === "lista")
    .sort();
  return blog ? caminhoDoFeed(blog) : null;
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
