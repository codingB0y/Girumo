import "server-only";

import { responderBio } from "@/lib/bio/rota-publica";
import { BIO_DOMINIO, hostnameFromHostHeader, isFirstPartyHost, LINK_NAO_ENCONTRADO, RAIZ_DOMINIO, slugDaRaiz } from "@/lib/custom-domains/host";
import { handleShortLinkClick } from "@/lib/links/short-link-click";
import { readPublicLpMedia } from "@/lib/media-store";
import { buildCsp, generateNonce, type NonceSurface } from "@/lib/security/csp";
import { activeDomainsAt, type ActiveDomain } from "@/lib/stores/custom-domains";
import { getTrackedLinkBySlug } from "@/lib/stores/tracked-links";

import { feedDoBlog } from "./blog/feed";
import { modeloBlog } from "./blog/lista";
import { chaveDosAvisos } from "./buscadores";
import { paginasDaBusca, produtosDaBusca } from "./cache";
import { conteudoSeguro } from "./campos";
import { enderecosMantidos } from "./endereco-mantido";
import { iconeDoSite } from "./icone-do-site";
import {
  caminhoPedido, DEPS as DEPS_DA_PAGINA, doMapa, feedDaLoja, FILHOS, foraDoAr, lerBusca, lerLoja, pagina, PEDIDO_MAX, seco,
  semPaginaPropria, type EnderecoNaBusca, type Loja,
} from "./rota-publica";
import type { ArtigoNaLista } from "./tipos";

/**
 * O domínio próprio cujo uso só o banco sabe (`/s/_raiz/<caminho>`, Jornada M14b): o middleware manda para cá todo host com
 * formato de site (`podeSerDoSite`), e o next.config, o que tem ponto. Aqui se acha a loja e o uso pelo host:
 *
 * - `site`: página no ar → endereço mantido → link de campanha → endereço antigo → página de cima → 404 com a cara da loja;
 * - `links` (só em `www.loja.com.br`, ou `links.loja.io`): o link da bio na raiz e o de campanha em `/<slug>`, como nos
 *   outros domínios de links, que nem passam por aqui;
 * - sem dono, não verificado ou com as páginas prontas desligadas: 404 seco.
 *
 * O nonce e a CSP saem daqui, uma só, conforme o que foi servido.
 */
const DEPS = {
  // O que desenhar uma página pede é o mesmo de `/s/…`: modelo que passa a ler outra coisa funciona aqui sem lembrar.
  ...DEPS_DA_PAGINA,
  dominios: activeDomainsAt,
  paraABusca: paginasDaBusca,
  produtosDaBusca,
  /** De quem é o link de campanha. */
  donoDoLink: async (slug: string): Promise<string | null> => (await getTrackedLinkBySlug(slug))?.tenant_id ?? null,
  imagem: readPublicLpMedia,
  abrirLink: handleShortLinkClick,
  abrirBio: (req: Request): Promise<Response> => responderBio(req, BIO_DOMINIO),
};
export type DepsDoDominio = typeof DEPS;

type Servido = { resposta: Response; superficie: NonceSurface };
const doSite = (resposta: Response): Servido => ({ resposta, superficie: "site" });

export async function responderNoDominio(pedido: Request, pedacos: readonly string[], deps: DepsDoDominio = DEPS): Promise<Response> {
  const nonce = generateNonce();
  const { resposta, superficie } = await servir(pedido, nonce, caminhoPedido(pedido, pedacos.length), deps).catch((e: unknown) => doSite(foraDoAr(e)));
  // Cópia: os cabeçalhos de `Response.redirect` não se mudam. `Headers` guarda cada `set-cookie` separado.
  const headers = new Headers(resposta.headers);
  headers.set("content-security-policy", buildCsp(superficie, nonce, process.env.NODE_ENV === "development"));
  return new Response(resposta.body, { status: resposta.status, headers });
}

async function servir(pedido: Request, nonce: string, caminho: string, deps: DepsDoDominio): Promise<Servido> {
  const host = hostnameFromHostHeader(pedido.headers.get("host"));
  // `/s/_raiz` digitado na Girumo.
  if (isFirstPartyHost(host)) return doSite(seco());
  const dominio = doHost(await deps.dominios(host), host);
  if (!dominio) return doSite(ninguem());
  const slug = slugDaRaiz(caminho);

  if (dominio.purpose === "links") {
    if (caminho === "/") return { resposta: await deps.abrirBio(comNonce(pedido, nonce, `/bio/${BIO_DOMINIO}`)), superficie: "bio" };
    if (slug) return { resposta: await deps.abrirLink(comNonce(pedido, nonce, "/r"), slug), superficie: "click-redirect" };
    return doSite(ninguem());
  }

  // A Vercel já manda o par para o principal; se ele chegar aqui, continua sendo um endereço só.
  if (dominio.hostname !== host) return doSite(paraOPrincipal(pedido, dominio.hostname, caminho));
  const loja = caminho.length <= PEDIDO_MAX ? await lerLoja(dominio.tenantId, "principal", host, deps) : null;
  if (!loja) return doSite(ninguem());
  if (caminho === "/robots.txt") return doSite(robots(host));
  if (caminho === "/sitemap.xml") return doSite(sitemap(host, await enderecosDaBusca(loja, deps)));
  if (caminho === feedDaLoja(loja.mapa, deps.modelo)) return doSite(await feed(host, loja, caminho, deps));
  const chave = chaveDosAvisos(loja.tenantId);
  if (caminho === `/${chave}.txt`) return doSite(new Response(chave, { status: 200, headers: { ...DA_BUSCA, "content-type": "text/plain; charset=utf-8" } }));
  const icone = await iconeDoSite(caminho, loja.marca, deps.imagem);
  if (icone) return doSite(icone);
  return noSite(comNonce(pedido, nonce, ""), loja, caminho, slug, deps);
}

/** O host exato, ou o par do domínio do site. `www.` de um domínio de links é outro endereço. */
function doHost(ativos: readonly ActiveDomain[], host: string): ActiveDomain | null {
  return ativos.find((d) => d.hostname === host) ?? ativos.find((d) => d.purpose === "site" && d.aliasHostname === host) ?? null;
}

async function noSite(req: Request, loja: Loja, caminho: string, slug: string | null, deps: DepsDoDominio): Promise<Servido> {
  const propria = doMapa(loja.mapa.paginas, caminho) === "no_ar" ? await deps.pagina(loja.tenantId, caminho) : null;
  if (propria) return doSite(await pagina(req, loja, caminho, propria, null, deps));
  // O slug é único no banco inteiro: o link de outra loja não abre neste endereço.
  // O mantido vence o link, como a página: o endereço de dentro leva a ele, e o produto ficaria sem nenhum.
  const mantido = enderecosMantidos(loja.mapa, deps.modelo).abre.has(caminho);
  if (slug && !mantido && (await deps.donoDoLink(slug)) === loja.tenantId) return { resposta: await deps.abrirLink(req, slug), superficie: "click-redirect" };
  return doSite(await semPaginaPropria(req, loja, caminho, deps));
}

/** As páginas na busca. Modelo com `filhos` que tem `naBusca` troca o próprio caminho pelos dos filhos. */
async function enderecosDaBusca(loja: Loja, deps: DepsDoDominio): Promise<EnderecoNaBusca[]> {
  const paginas = await comDiasDoBlog(loja, await deps.paraABusca(loja.tenantId), deps);
  const soPaginas = paginas.filter((p) => {
    const filhos = deps.modelo(doMapa(loja.mapa.modelos, p.caminho) ?? "")?.modelo.filhos;
    return !filhos || !FILHOS[filhos].naBusca;
  });
  const dosFilhos = await Promise.all(Object.values(FILHOS).map((f) => f.naBusca?.(loja, paginas, deps) ?? []));
  return [...soPaginas, ...dosFilhos.flat()];
}

/**
 * O dia de um artigo é o que a página dele diz à busca: o que veio de outro site não mudou só por estrear aqui. O da lista é o
 * da última publicação dela ou de um artigo, que é quando ela muda. Blog fora do ar deixa os dias da publicação.
 */
async function comDiasDoBlog(loja: Loja, paginas: EnderecoNaBusca[], deps: DepsDoDominio): Promise<EnderecoNaBusca[]> {
  const papel = (p: EnderecoNaBusca) => deps.modelo(doMapa(loja.mapa.modelos, p.caminho) ?? "")?.modelo.blog;
  const doBlog = paginas.filter((p) => papel(p) === "lista" || papel(p) === "artigo");
  if (!doBlog.length) return paginas;
  const artigos = await deps.blog(loja.tenantId).then((b) => b.artigos, (): ArtigoNaLista[] => {
    console.error("[site] artigos do sitemap não lidos");
    return [];
  });
  const mudou = new Map(artigos.map((a) => [a.caminho, a.atualizadoEm]));
  const ultima = doBlog.flatMap((p) => p.publicadaEm ?? []).sort().at(-1) ?? null;
  return paginas.map((p) => (papel(p) === "lista" ? { ...p, publicadaEm: ultima } : { ...p, publicadaEm: mudou.get(p.caminho) ?? p.publicadaEm }));
}

async function feed(host: string, loja: Loja, caminho: string, deps: DepsDoDominio): Promise<Response> {
  const blog = caminho.slice(0, caminho.lastIndexOf("/")) || "/";
  const site = `https://${host}`;
  const [lida, { artigos, moldura }, naBusca] = await Promise.all([
    deps.pagina(loja.tenantId, blog), deps.blog(loja.tenantId), deps.paraABusca(loja.tenantId),
  ]);
  const abertos = new Set(naBusca.map((p) => p.caminho));
  const { titulo, descricao } = lerBusca(
    lida?.busca ?? {}, modeloBlog, conteudoSeguro(modeloBlog, moldura?.conteudo), loja.marca, moldura?.escondidas ?? [], site,
  );
  const xml = feedDoBlog({
    site, blog, titulo, descricao, marca: loja.marca, artigos: artigos.filter((a) => abertos.has(a.caminho)), publicadaEm: lida?.publicadaEm ?? null,
  });
  return new Response(xml, { status: 200, headers: { ...DA_BUSCA, "content-type": "application/atom+xml; charset=utf-8" } });
}

/**
 * O pedido como a rota de sempre o recebe: com o nonce daqui no lugar do que veio de fora e, se a plataforma mostrar o
 * endereço reescrito em `req.url`, com `dentro` no lugar de `/s/_raiz`.
 */
function comNonce(pedido: Request, nonce: string, dentro: string): Request {
  const url = new URL(pedido.url);
  const interno = `/s/${RAIZ_DOMINIO}`;
  if (url.pathname === interno || url.pathname.startsWith(`${interno}/`)) url.pathname = `${dentro}${url.pathname.slice(interno.length)}` || "/";
  const headers = new Headers(pedido.headers);
  headers.set("x-nonce", nonce);
  return new Request(url, { method: pedido.method, headers });
}

/** O mesmo texto do 404 do middleware: nada a dizer sobre a loja. */
function ninguem(): Response {
  return new Response(LINK_NAO_ENCONTRADO, {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex", "cache-control": "no-store" },
  });
}

function paraOPrincipal(pedido: Request, hostname: string, caminho: string): Response {
  return new Response(null, {
    status: 308,
    headers: { location: `https://${hostname}${caminho}${new URL(pedido.url).search}`, "cache-control": "no-store" },
  });
}

const DA_BUSCA = { "cache-control": "public, max-age=0, must-revalidate" };

/** `/r/` e `/c/` são contagem de clique, e `/api/` não é página. */
function robots(host: string): Response {
  const texto = `User-Agent: *\nAllow: /\nDisallow: /api/\nDisallow: /r/\nDisallow: /c/\n\nSitemap: https://${host}/sitemap.xml\n`;
  return new Response(texto, { status: 200, headers: { ...DA_BUSCA, "content-type": "text/plain; charset=utf-8" } });
}

/** Host e caminho só têm letra, número, hífen, ponto e barra (`normalizeSiteHostname`, CHECK de `site_pages.path`). */
function sitemap(host: string, paginas: readonly EnderecoNaBusca[]): Response {
  const urls = paginas.map(({ caminho, publicadaEm }) => {
    const quando = publicadaEm ? `<lastmod>${new Date(publicadaEm).toISOString()}</lastmod>` : "";
    return `<url><loc>https://${host}${caminho}</loc>${quando}</url>\n`;
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("")}</urlset>\n`;
  return new Response(xml, { status: 200, headers: { ...DA_BUSCA, "content-type": "application/xml; charset=utf-8" } });
}
