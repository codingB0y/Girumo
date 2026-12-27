/**
 * CSP com nonce por-request — M5 da auditoria de segurança.
 *
 * ESCOPO, e por que ele não é o app inteiro: o nonce nasce a cada request, e
 * `next build` pré-renderiza 42 rotas em HTML estático (home, /lp, /login e todo
 * o /painel). Esse HTML sai do build com os scripts inline do Next já dentro —
 * não há onde injetar um nonce depois. Colocar nonce nelas exigiria
 * `force-dynamic` em todas, trocando o shell servido do CDN por SSR a cada
 * request. Fora de escopo aqui: essas rotas seguem com a CSP estática do
 * next.config (com 'unsafe-inline', sem 'unsafe-eval' em produção).
 *
 * O que ENTRA: as três superfícies públicas que já renderizam por request e que
 * recebem conteúdo controlado pelo lojista — /p/:slug (headline, foto, ids de
 * pixel), /r/:slug (intersticial com o Pixel do Meta) e /bio/:slug (link da
 * bio, HTML do route handler, com os hosts da Meta e do GA fixos — PR 7). É onde um XSS teria de onde sair, e o nonce ali
 * custa zero em performance. A quarta é /rastreio/:slug (rastreio do pedido, HTML do route
 * handler, sem terceiros). A quinta é /s/… (páginas-modelo da loja, HTML do route handler).
 */

import { PUBLIC_SITE_HOST } from "@/lib/domain-redirects";
import { SENTRY_CSP_HOST } from "@/lib/observability/sentry-options";

export type NonceSurface = "public-lp" | "click-redirect" | "bio" | "rastreio" | "site";

/**
 * Só as rotas SEM pré-render entram. Antes de adicionar uma superfície aqui,
 * confirme que ela não vira `.html` em `.next/server/app` — se virar, o nonce
 * do header nunca vai bater com o do HTML e a página morre em silêncio.
 */
export function surfaceForPath(pathname: string): NonceSurface | null {
  if (pathname === "/p" || pathname.startsWith("/p/")) return "public-lp";
  if (pathname === "/r" || pathname.startsWith("/r/")) return "click-redirect";
  if (pathname === "/c" || pathname.startsWith("/c/")) return "click-redirect";
  if (pathname === "/bio" || pathname.startsWith("/bio/")) return "bio";
  if (pathname === "/rastreio" || pathname.startsWith("/rastreio/")) return "rastreio";
  if (pathname === "/s" || pathname.startsWith("/s/")) return "site";
  return null;
}

/**
 * 16 bytes (128 bits) aleatórios em base64. O charset precisa casar com o regex
 * que o Next usa pra extrair o nonce do header da request — se não casar, ele
 * ignora em silêncio, os scripts saem sem nonce e a página morre inteira.
 * Web Crypto porque o middleware roda no runtime Edge.
 */
export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const NONCE_RE = /^[A-Za-z0-9+/]{16,}={0,2}$/;

/**
 * Atributo `nonce="..."` pronto pra interpolar em HTML montado à mão. Valida o
 * formato antes: o valor só deveria vir do `generateNonce()` acima via header
 * que o middleware SOBRESCREVE, mas quem monta HTML por concatenação não deve
 * depender dessa garantia estar duas camadas acima — se o formato não bate, o
 * atributo não sai. Base64 não tem aspas nem `<`, então o valor validado é
 * seguro dentro do atributo.
 */
export function nonceAttribute(nonce: string | null | undefined): string {
  return nonce && NONCE_RE.test(nonce) ? ` nonce="${nonce}"` : "";
}

/**
 * 'unsafe-eval' SÓ em dev: os chunks do Turbopack/HMR usam eval e sem isso a
 * hidratação morre em silêncio (o form vira submit GET nativo). Em produção
 * nenhuma superfície precisa dele.
 */
function scriptSrc(nonce: string, isDev: boolean, hosts: readonly string[], estrito = false): string {
  const sources = ["'self'", `'nonce-${nonce}'`];
  // 'strict-dynamic': só roda script com nonce ou criado por um script com nonce (o
  // fbevents.js e o gtag.js que o nosso snippet injeta). Navegador com CSP3 ignora
  // 'self' e a lista de hosts/caminhos; ela fica de fallback para navegador só-CSP2.
  if (estrito) sources.push("'strict-dynamic'");
  if (isDev) sources.push("'unsafe-eval'");
  return ["script-src", ...sources, ...hosts].join(" ");
}

/**
 * Os arquivos de rastreio que o código carrega — por CAMINHO, nunca o host solto.
 * Host inteiro sem 'strict-dynamic' aceita sem nonce qualquer arquivo dele, inclusive
 * um `googletagmanager.com/gtm.js?id=GTM-…` de contêiner que qualquer pessoa publica:
 * com uma injeção de HTML, o atacante rodaria JS no nosso domínio. O caminho sozinho não
 * basta (`gtag/js?id=GTM-…` serve o mesmo contêiner); onde dá, quem fecha é o
 * 'strict-dynamic' e esta lista é só o fallback para CSP2. `signals/` é o que o
 * fbevents.js carrega (config do pixel e plugins); `gtag/` cobre `gtag/js` e o
 * `gtag/destination` que o gtag.js puxa com Google Ads.
 */
const RASTREADORES_SCRIPT = [
  "https://connect.facebook.net/en_US/fbevents.js",
  "https://connect.facebook.net/signals/",
  "https://www.googletagmanager.com/gtag/",
] as const;

export function buildCsp(surface: NonceSurface, nonce: string, isDev: boolean): string {
  if (surface === "rastreio") {
    // Rastreio do pedido (spec rastreio-pedidos §3.5): HTML do route handler, sem terceiros.
    // Um script só (o "Copiar"), com nonce; a busca e o "parar avisos" postam na própria origem.
    return [
      "default-src 'none'",
      scriptSrc(nonce, isDev, [], true),
      `style-src 'self' 'nonce-${nonce}'`,
      "img-src 'self' data:",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ");
  }

  if (surface === "site") {
    // Páginas-modelo (Jornada, M2): HTML montado à mão com conteúdo da loja. Foto de qualquer https (a do produto mora
    // na Yampi); o chat e o medidor moram no www, que no domínio da loja não é 'self', e a letra também, quando quem entrega
    // a página é o site da loja (F15); formulário só para a própria origem.
    return [
      "default-src 'none'",
      scriptSrc(nonce, isDev, RASTREADORES_SCRIPT, true),
      `style-src 'nonce-${nonce}'`,
      "img-src 'self' data: https:",
      "media-src https:",
      `font-src 'self' https://${PUBLIC_SITE_HOST}`,
      `connect-src 'self' https://${PUBLIC_SITE_HOST} https://www.facebook.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com`,
      `frame-src 'self' https://${PUBLIC_SITE_HOST} https://www.youtube-nocookie.com https://player.vimeo.com`,
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ");
  }

  if (surface === "bio") {
    // Link da bio (spec link-da-bio §6): HTML montado à mão, sem React — `<style>` e
    // `<script>` só com o nonce. Os hosts da Meta e do GA são FIXOS (PR 7), como no
    // click-redirect: quem monta a CSP é o middleware, que não sabe se a loja tem rastreio.
    // O script inline (com nonce) injeta o fbevents.js e o gtag.js, que entram pelo caminho;
    // a Meta manda o evento por imagem (www.facebook.com/tr) e o GA4 por beacon/fetch.
    return [
      "default-src 'none'",
      scriptSrc(nonce, isDev, RASTREADORES_SCRIPT, true),
      `style-src 'self' 'nonce-${nonce}'`,
      "img-src 'self' data: https://www.facebook.com https://*.google-analytics.com https://*.googletagmanager.com",
      "font-src 'self'",
      // Vídeo por link: o arquivo mora no site da loja (host qualquer, só https) e o player é um dos dois do lerVideo.
      "media-src https:",
      "frame-src https://www.youtube-nocookie.com https://player.vimeo.com",
      "connect-src 'self' https://www.facebook.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join("; ");
  }

  if (surface === "click-redirect") {
    // Intersticial de clique: os scripts inline são nossos (snippet do Pixel, do
    // gtag e o location.replace) — todos nonce-ados no route handler. De
    // terceiros entram só os arquivos de tag (RASTREADORES_SCRIPT): fbevents.js do
    // Meta e gtag.js do Google. A conversão do Google Ads chega como IMAGEM (googleads/doubleclick),
    // não como fetch — sem esses dois no img-src ela morre em silêncio.
    return [
      "default-src 'self'",
      scriptSrc(nonce, isDev, RASTREADORES_SCRIPT, true),
      "style-src 'unsafe-inline'",
      "img-src 'self' data: https://www.facebook.com https://www.google.com https://googleads.g.doubleclick.net",
      `connect-src https://www.facebook.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com ${SENTRY_CSP_HOST}`,
      "font-src 'self'",
      "frame-src 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ");
  }

  // LP pública (/p/:slug) — mesma política que estava no next.config, com o
  // nonce no lugar de 'unsafe-inline'. img-src https: porque a foto vem de uma
  // URL arbitrária do lojista; script/connect liberados só pros dois vendors
  // que a sessão de tracking injeta (Meta Pixel e GA4).
  return [
    "default-src 'self'",
    // 'strict-dynamic' desliga o 'self': os `<script>` do Next só rodam porque ele assina
    // todos com o nonce do header da request (a página é force-dynamic), e os chunks que o
    // runtime carrega depois herdam a confiança. Sem ele, `gtag/js?id=GTM-<qualquer>` passaria
    // pelo caminho `gtag/` e serviria um contêiner GTM de terceiro.
    scriptSrc(nonce, isDev, RASTREADORES_SCRIPT, true),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self'",
    `connect-src 'self' https://www.facebook.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com ${SENTRY_CSP_HOST}`,
    // Depoimento em vídeo (§6.1): o facade cria o iframe do provedor SÓ após o
    // clique na capa — são os dois provedores que o parseVideoUrl aceita.
    "frame-src https://www.youtube-nocookie.com https://player.vimeo.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

/**
 * O que pode embutir o chat: `'self'` ou uma origem `https://<host>`, em minúsculas, sem porta e sem
 * caminho (o formato que `ancestraisDoChat` de `lib/chat/dominios.ts` devolve). Host precisa de ponto.
 */
const ANCESTRAL_DO_CHAT_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * CSP do documento do chat do site (`GET /chat/<id>`, plano chat-do-site PR 4). NÃO é superfície de
 * nonce e não passa por `surfaceForPath`/`buildCsp`: o documento não tem script nem estilo inline (só
 * `/chat/c.js`, `/chat/c.css` e um bloco `application/json`), então a política é a mesma em toda
 * request e o HTML pode ficar em cache na CDN. Quem a põe na resposta é o route handler, porque o
 * `frame-ancestors` muda por chat: são os sites que a loja autorizou. O middleware não põe CSP em
 * `/chat` e o next.config não manda a estática (duas CSP = o navegador exige as duas).
 *
 * Lista vazia sai `'none'`: chat sem site autorizado só abre direto. Valor fora do formato é
 * descartado em vez de escapado: a lista vem do banco e vira header, e um `;` ou um espaço ali
 * abriria outra diretiva.
 */
export function cspDoChat({ ancestrais }: { ancestrais: readonly string[] }): string {
  const aceitos = [...new Set(ancestrais.filter((a) => a === "'self'" || ANCESTRAL_DO_CHAT_RE.test(a)))];
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data: https://*.supabase.co",
    "font-src 'self'",
    "connect-src 'self'",
    `frame-ancestors ${aceitos.length > 0 ? aceitos.join(" ") : "'none'"}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}
