/**
 * Separação de domínios: `www` é o site público, `app` é a aplicação.
 *
 * Os dois hosts servem o MESMO deployment na Vercel (um projeto, três domínios:
 * app, apex e www). Como o cookie de sessão `dz_session` é host-only — repare
 * que `sessionCookieOptions` em `lib/auth.ts` não declara `domain` —, quem
 * logava em `www` continuava visitante em `app`, e via "telas diferentes" que
 * na verdade eram o mesmo código com estado de sessão diferente.
 *
 * A lista mora aqui, e não inline no `next.config.ts`, porque aquele arquivo
 * importa `@sentry/nextjs` e não roda sob `tsx --test`. Daqui ela é testável de
 * verdade — mesmo motivo de `lib/public-pages` existir para o middleware.
 *
 * Redirects do `next.config` rodam ANTES do middleware: quem chega em
 * `www/painel` nunca é avaliado pelo gate de sessão de `www`, vai direto para
 * `app`, onde o cookie mora.
 */

import { FIRST_PARTY_HOST_PATTERN } from "./custom-domains/host";

export const PUBLIC_SITE_HOST = "www.girumo.com.br";
export const APP_HOST = "app.girumo.com.br";
export const APEX_HOST = "girumo.com.br";

/**
 * Superfícies que LEEM ou CRIAM sessão, e por isso precisam morar num host só.
 *
 * `:path*` casa zero segmentos, então `/painel/:path*` já cobre `/painel` puro
 * (é o mesmo motivo de `next.config` precisar excluir `p$` e `r$` da regra
 * geral de headers).
 *
 * `/auth/callback` entra porque o login com Google é client-side: o
 * `redirectTo` sai de `window.location.origin`, então o callback caindo em
 * `www` faria a sessão nascer em `www`.
 *
 * `/api/*` fica de fora DE PROPÓSITO: webhook não segue redirect. O da Stripe
 * trata 3xx como falha de entrega, e o da Evolution idem. Redirecionar `/api`
 * pararia de entregar evento se algum deles estiver apontado para `www`.
 */
export const APP_ONLY_PATHS = [
  "/painel/:path*",
  "/admin/:path*",
  "/login",
  "/signup",
  "/auth/callback",
] as const;

export type HostRedirect = {
  source: string;
  has: { type: "host"; value: string }[];
  destination: string;
  permanent: true;
};

/**
 * O `has` de host não é decorativo: sem ele a regra casaria no próprio `app`
 * (loop infinito) e nos previews `*.vercel.app`.
 *
 * `permanent: true` = 308, que preserva método e querystring — é o que mantém
 * o `?next=` do gate de auth vivo na travessia.
 */
export function appDomainRedirects(): HostRedirect[] {
  return APP_ONLY_PATHS.map((source) => ({
    source,
    has: [{ type: "host" as const, value: PUBLIC_SITE_HOST }],
    destination: `https://${APP_HOST}${source}`,
    permanent: true as const,
  }));
}

/**
 * O link da bio (spec link-da-bio §2) mora só no host público. Em `app.` a
 * página dividiria a origem com a sessão do painel — o supabase-js guarda a
 * sessão no localStorage de `app.`. O apex já responde 308 para o www na
 * Vercel; a regra dele aqui é a rede se isso mudar.
 */
export function bioDomainRedirects(): HostRedirect[] {
  return soNoWww("/bio");
}

/**
 * Rastreio do pedido (spec rastreio-pedidos §3.5): só no www, pelo mesmo motivo; o 308
 * mantém o POST da busca.
 */
export function rastreioDomainRedirects(): HostRedirect[] {
  return soNoWww("/rastreio");
}

/**
 * Chat do site (plano chat-do-site PR 4): o documento `/chat/<id>` e os arquivos do widget só no
 * www. O snippet que o lojista cola aponta para o www, e em `app.` o documento dividiria a origem
 * com a sessão do painel. Cobre `/chat/w.js`, `/chat/c.js` e `/chat/c.css`: `redirects()` roda
 * antes dos arquivos de `public/`.
 *
 * `:path+` (um segmento ou mais), não `:path*`: `/chat` puro não é rota do chat. Com `:path*`, quem
 * está logado e digita `app.girumo.com.br/chat` iria para o www, de lá para o login (o cookie de
 * sessão é só de `app.`), de volta para `app.` e de novo para o www, sem parar.
 */
export function chatDomainRedirects(): HostRedirect[] {
  return soNoWww("/chat", ":path+");
}

/**
 * Páginas-modelo da loja (Jornada, M2): só no www, pelo mesmo motivo do link da bio. `:path+` porque `/s` puro não é página.
 */
export function siteDomainRedirects(): HostRedirect[] {
  return soNoWww("/s", ":path+");
}

/**
 * Páginas de venda antigas, aposentadas: quem chega por um endereço destes vai para a home. `/home-nova`, onde a página de
 * `/lp2` foi conferida antes de entrar no ar, vai para ela. O Next repassa a query, então o `utm_*` do anúncio não se perde.
 * Só em host do Girumo: no domínio de uma loja o mesmo caminho pode ser um link dela.
 */
export function retiredHomeRedirects(): HostRedirect[] {
  const paraHome = ["/lp", "/lp3", "/lp4", "/page2", "/home-v2"].map((source) => ({ source, destination: "/" }));
  return [...paraHome, { source: "/home-nova", destination: "/lp2" }].map((endereco) => ({
    ...endereco,
    has: [{ type: "host" as const, value: FIRST_PARTY_HOST_PATTERN }],
    permanent: true as const,
  }));
}

function soNoWww(prefixo: "/bio" | "/rastreio" | "/chat" | "/s", resto: ":path*" | ":path+" = ":path*"): HostRedirect[] {
  return [APP_HOST, APEX_HOST].map((host) => ({
    source: `${prefixo}/${resto}`,
    has: [{ type: "host" as const, value: host }],
    destination: `https://${PUBLIC_SITE_HOST}${prefixo}/:path*`,
    permanent: true as const,
  }));
}
