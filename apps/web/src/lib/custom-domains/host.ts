/**
 * Fronteira entre os hosts do Girumo e os domínios próprios dos lojistas.
 * Roda no middleware (Edge): nada de import de Node aqui.
 */

/**
 * Hosts do próprio Girumo — o resto é domínio de lojista.
 *
 * O MESMO texto mora literal no `matcher` do middleware, porque o Next exige
 * config estática ali; `host.test.ts` lê o middleware e trava os dois iguais.
 * O Next compara com o host sem porta e em minúsculas, ancorando `^…$`: o grupo
 * externo é o que impede a alternação de escapar da âncora. IP literal (dev na
 * LAN, 127.0.0.1) nunca é domínio de lojista.
 */
export const FIRST_PARTY_HOST_PATTERN =
  "(?:localhost|\\d{1,3}(?:\\.\\d{1,3}){3}|(?:[a-z0-9-]+\\.)*(?:girumo\\.com\\.br|hubflow\\.com\\.br|vercel\\.app|localhost))";

const FIRST_PARTY_HOST_RE = new RegExp(`^${FIRST_PARTY_HOST_PATTERN}$`);

export function isFirstPartyHost(hostname: string): boolean {
  return FIRST_PARTY_HOST_RE.test(hostname.trim().toLowerCase());
}

/**
 * O formato de um domínio do SITE: a raiz da loja, com ou sem `www.` (`normalizeSiteHostname` só cadastra isto, e o teste
 * trava os dois). O de links é sempre um subdomínio, então quase nunca cai aqui: `links.loja.com.br` e `links.loja.com` não
 * casam. Host fora deste formato nunca é do site, e segue pelo caminho de sempre sem ninguém perguntar ao banco.
 *
 * A dúvida que sobra (`www.loja.com.br` e `links.loja.io` de links) quem tira é a rota, que tem banco. Só vale para host que
 * não é do Girumo: `girumo.com.br` também casa.
 */
export const SITE_HOST_PATTERN = "(?:www\\.)?[a-z0-9-]+\\.(?:[a-z0-9-]+|[a-z0-9-]+\\.[a-z]{2})";

const SITE_HOST_RE = new RegExp(`^${SITE_HOST_PATTERN}$`);

export function podeSerDoSite(hostname: string): boolean {
  return !isFirstPartyHost(hostname) && SITE_HOST_RE.test(hostname);
}

/**
 * Caminhos que a PRIMEIRA entrada do `matcher` tira do middleware (login,
 * cadastro, recuperação de senha, callback do OAuth, APIs públicas das LPs e
 * /lp*). Em host do Girumo o middleware só roda neles se a plataforma avaliar
 * o `missing` de host de outro jeito que o Next — aí eles passam direto, como
 * antes. Mesmo prefixo, mesma ordem: host.test.ts compara com o matcher.
 */
export const FIRST_MATCHER_SKIPPED = "login|signup|forgot-password|reset-password|confirm-email|accept-invite|auth/callback|api/p/|lp";

const FIRST_MATCHER_SKIPPED_RE = new RegExp(`^/(?:${FIRST_MATCHER_SKIPPED})`);

export function skipsFirstPartyMiddleware(pathname: string): boolean {
  return FIRST_MATCHER_SKIPPED_RE.test(pathname);
}

/** `Host` da request sem porta e em minúsculas — o mesmo recorte que o Next faz. */
export function hostnameFromHostHeader(host: string | null): string {
  return (host ?? "").split(":", 1)[0].trim().toLowerCase();
}

export type CustomHostRoute = "surface" | "public-api" | "root-link" | "bio-root" | "rastreio" | "site" | "not-found";

/**
 * Slug interno que a raiz do domínio do lojista vira (`/bio/_dominio`, spec
 * link-da-bio §6). Fora do formato de slug: nenhuma loja tem esse.
 */
export const BIO_DOMINIO = "_dominio";

/**
 * Slug interno que `/rastreio…` do domínio do lojista vira (`/rastreio/_dominio…`,
 * spec rastreio-pedidos §3.5). Fora do formato de slug: nenhuma loja tem esse.
 */
export const RASTREIO_DOMINIO = "_dominio";

/**
 * Pedaço interno que `/s/…` do domínio do lojista ganha (`/s/_dominio/…`, Jornada M2). Fora do formato do endereço da
 * loja: nenhuma tem esse.
 */
export const SITE_DOMINIO = "_dominio";

/**
 * Pedaço interno do domínio que pode ser do site (`/s/_raiz/…`, Jornada M14b): a rota acha a loja e o uso pelo host e decide
 * o que servir. Fora do formato do endereço da loja: nenhuma tem esse.
 */
export const RAIZ_DOMINIO = "_raiz";

/** `/s/_raiz` e o que vem depois dele: a página é de um domínio de loja, e a rota põe o nonce e a CSP. */
export function ehDaRaiz(pathname: string): boolean {
  return `${pathname}/`.startsWith(`/s/${RAIZ_DOMINIO}/`);
}

/** O 404 seco do domínio do lojista: middleware e raiz sem página. */
export const LINK_NAO_ENCONTRADO = "Link não encontrado.";

// Um segmento só, no formato de slug de campanha (ver lib/campaigns/rename-slug).
// Ponto nunca casa: /favicon.ico e /robots.txt seguem 404.
const FORMATO_DE_SLUG = "[a-z0-9]+(?:-[a-z0-9]+)*";
const ROOT_LINK_RE = new RegExp(`^/${FORMATO_DE_SLUG}$`);

/**
 * O link na raiz como o `source` do next.config o escreve (Jornada, A1): no domínio de links, o que casa aqui fica SEM a CSP
 * da configuração, porque a do middleware já vai. Ficam de fora os nomes em que o middleware não põe a dele: `api` e `demo`
 * (mantêm a da configuração) e `p`, `r`, `c`, `s`, `bio` e `rastreio`, que já têm regra própria.
 */
export const LINK_NA_CONFIG = `(?!(?:api|demo|p|r|c|s|bio|rastreio)$)${FORMATO_DE_SLUG}`;
// O `source` compara sem diferenciar maiúscula; `ROOT_LINK_RE`, não.
const LINK_NA_CONFIG_RE = new RegExp(`^/${LINK_NA_CONFIG}$`, "i");

/** O next.config não põe CSP neste caminho do domínio de links. Se o middleware não o serve como link, a CSP é dele. */
export function ficaSemCspDaConfig(pathname: string): boolean {
  return LINK_NA_CONFIG_RE.test(pathname);
}
// Prefixos das superfícies e da API: `/r` sozinho não vira `/r/r`.
const ROOT_RESERVED = new Set(["/r", "/c", "/p", "/api", "/rastreio"]);

/**
 * O que um domínio de lojista serve: os links (/r, /c), as páginas (/p) e as
 * APIs públicas que essas páginas chamam (/api/p — lead, track e mídia), e o
 * rastreio do pedido em /rastreio, e as páginas-modelo em /s/<caminho>.
 * Painel, login e API logada não existem nesse endereço; a raiz é o link da
 * bio da loja.
 *
 * `/s` sozinho continua `root-link`: `/api/links` aceita slug de uma letra, e a campanha "s" já abre ali.
 *
 * `root-link`: `/<slug>` é o mesmo que `/r/<slug>`. Só aqui — no host do Girumo
 * a raiz é do app (/login, /painel…) e um slug `login` brigaria com a rota.
 */
export function customHostRoute(pathname: string): CustomHostRoute {
  if (pathname === "/") return "bio-root";
  if (/^\/[rcp]\//.test(pathname)) return "surface";
  if (pathname.startsWith("/api/p/")) return "public-api";
  if (/^\/rastreio(?:\/[^/]+(?:\/parar)?)?$/.test(pathname)) return "rastreio";
  if (/^\/s\/./.test(pathname)) return "site";
  if (ROOT_LINK_RE.test(pathname) && !ROOT_RESERVED.has(pathname)) return "root-link";
  return "not-found";
}

/**
 * Este pedido vai para a rota que decide (`/s/_raiz/…`)? Só em host que pode ser do site: a raiz, `/<slug>` e tudo o que o
 * domínio de links não tem. API logada continua sem existir em domínio de lojista.
 */
export function vaiParaARaiz(hostname: string, pathname: string): boolean {
  if (!podeSerDoSite(hostname) || /^\/api(?:\/|$)/.test(pathname)) return false;
  return ["bio-root", "root-link", "not-found"].includes(customHostRoute(pathname));
}

/** `/<slug>` no domínio do lojista, no formato de slug de campanha. null = não é um link. */
export function slugDaRaiz(pathname: string): string | null {
  return customHostRoute(pathname) === "root-link" ? pathname.slice(1) : null;
}

/**
 * Link público de campanha. No domínio do lojista vai na raiz
 * (`links.loja.com.br/<slug>`); no host do Girumo, com `/r/`.
 */
export function campaignLinkPath(origin: string, slug: string): string {
  let host = "";
  try {
    host = new URL(origin).hostname;
  } catch {
    // origem inválida: cai no formato que funciona em qualquer host
  }
  return host && !isFirstPartyHost(host) ? `/${slug}` : `/r/${slug}`;
}
