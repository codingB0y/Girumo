import type { NextConfig } from "next";

import { withSentryConfig } from "@sentry/nextjs";

import { FIRST_PARTY_HOST_PATTERN, LINK_NA_CONFIG, RAIZ_DOMINIO, SITE_HOST_PATTERN } from "./src/lib/custom-domains/host";
import { appDomainRedirects, bioDomainRedirects, chatDomainRedirects, PUBLIC_SITE_HOST, rastreioDomainRedirects, retiredHomeRedirects, siteDomainRedirects } from "./src/lib/domain-redirects";
import { SENTRY_CSP_HOST } from "./src/lib/observability/sentry-options";

/**
 * 'unsafe-eval' SÓ em dev: os chunks do Turbopack/HMR usam eval; sem isso a
 * hidratação morre em silêncio (o form vira submit GET nativo). Produção não
 * precisa dele em rota nenhuma — M5 da auditoria.
 */
const EVAL_IN_DEV = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";

/**
 * Para onde a rota de mídia das Conversas (`/api/ig/conversations/[id]/media`) manda o anexo com 302. É o CDN de
 * mensagens da Meta, documentado como `https://lookaside.fbsbx.com/ig_messaging_cdn/...` nos payloads do Instagram
 * (developers.facebook.com/docs/instagram-platform/webhooks). Só este host: nada de `https:` amplo.
 */
const CDN_DOS_ANEXOS = "https://lookaside.fbsbx.com";

/**
 * Mídia no Cloudflare R2 (MEDIA_STORAGE=r2, `src/lib/r2.ts`): o browser sobe o arquivo direto por URL
 * pré-assinada neste host (connect-src) e o link assinado de leitura também aponta para ele.
 */
const R2_MIDIA = "https://*.r2.cloudflarestorage.com";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "on" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      // 'unsafe-inline' segue aqui porque estas rotas são pré-renderizadas em
      // HTML no build (42 delas: home, /lp, /login, todo o /painel) — nonce
      // por-request não teria como entrar nesse HTML. As superfícies públicas
      // que renderizam por request usam nonce (src/lib/security/csp.ts).
      `script-src 'self' 'unsafe-inline'${EVAL_IN_DEV} https://js.stripe.com`,
      "style-src 'self' 'unsafe-inline'",
      // images.yampi.me: fotos dos produtos (tela Produtos e prévia do editor, que herda esta CSP).
      // i.ytimg.com: a capa do vídeo no editor das páginas-modelo (o campo de vídeo é um link do YouTube).
      `img-src 'self' data: blob: https://*.supabase.co ${R2_MIDIA} https://images.yampi.me https://i.ytimg.com ${CDN_DOS_ANEXOS}`,
      // media-src não existia (caía no default-src 'self'): vídeo/áudio do Instagram e a prévia local (blob:) do envio.
      // https://*.supabase.co: o vídeo do bloco Foto ou vídeo, por link assinado do Storage da loja.
      `media-src 'self' blob: https://*.supabase.co ${R2_MIDIA} ${CDN_DOS_ANEXOS}`,
      "font-src 'self'",
      `connect-src 'self' https://*.supabase.co ${R2_MIDIA} https://api.stripe.com wss://*.supabase.co ${SENTRY_CSP_HOST}`,
      // player.vimeo.com: vídeo real do bazar Mega Stock no case da /lp
      // 'self': a prévia do editor de LP embute /painel/pages/preview (mesma origem)
      // PUBLIC_SITE_HOST: a prévia do Chat do site embute o documento de teste do www (frame-ancestors do PR 4)
      `frame-src 'self' https://${PUBLIC_SITE_HOST} https://js.stripe.com https://hooks.stripe.com https://player.vimeo.com`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

/**
 * Superfícies públicas com nonce (/p/* e /r/*): a CSP delas NÃO sai daqui, sai
 * do middleware, porque o nonce muda a cada request. Header estático de CSP aqui
 * sairia duplicado na resposta e o browser passaria a exigir as duas políticas
 * ao mesmo tempo. Os demais headers de segurança continuam estáticos.
 * Ver `src/lib/security/csp.ts`.
 */
const headersWithoutCsp = securityHeaders.filter(
  (h) => h.key !== "Content-Security-Policy",
);

/**
 * Prévia do editor (/editor-preview) — a ÚNICA rota embutível do app.
 * `X-Frame-Options: DENY` recusa o iframe mesmo na própria origem, então aqui ele
 * vira SAMEORIGIN e a CSP declara `frame-ancestors 'self'` (o equivalente moderno,
 * que os browsers preferem quando os dois existem). Continua fechada pra fora: só
 * o próprio painel embute, e o clickjacking segue barrado no resto do app.
 * O frame-src interno é o do vídeo — a prévia mostra o depoimento como na página.
 */
const previewFrameHeaders = [
  ...securityHeaders.filter(
    (h) => h.key !== "X-Frame-Options" && h.key !== "Content-Security-Policy",
  ),
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${EVAL_IN_DEV}`,
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' data: blob: https://*.supabase.co ${R2_MIDIA}`,
      "font-src 'self'",
      `connect-src 'self' https://*.supabase.co ${R2_MIDIA} wss://*.supabase.co ${SENTRY_CSP_HOST}`,
      "frame-src https://www.youtube-nocookie.com https://player.vimeo.com",
      "frame-ancestors 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

/**
 * Chat do site (`/chat/<id>` e os arquivos do widget): a rota feita para ser embutida no site do
 * cliente. Sai SEM `X-Frame-Options` e SEM CSP daqui: quem pode embutir muda por chat, então o
 * `frame-ancestors` sai do handler (`src/lib/chat/rota-publica.ts`, com `cspDoChat`). Header estático
 * aqui sairia junto com o do handler, e o navegador exigiria os dois. Os outros headers de segurança
 * continuam vindo desta lista, e o handler não os repete.
 */
const headersDoChat = securityHeaders.filter(
  (h) => h.key !== "X-Frame-Options" && h.key !== "Content-Security-Policy",
);

/**
 * O carregador que o lojista cola no site (`/chat/w.js`): o nome não tem versão, então fica 10 min no
 * navegador e pode ser servido vencido por um dia enquanto revalida. Uma correção chega em minutos.
 */
const cacheDoCarregador = [{ key: "Cache-Control", value: "public, max-age=600, stale-while-revalidate=86400" }];

/**
 * A conversa (`/chat/c.js` e `/chat/c.css`): o documento pede sempre com `?v=<VERSAO_DO_WIDGET>`, e a
 * versão é o hash do conteúdo. Endereço novo a cada mudança, então pode ficar um ano em cache.
 */
const cacheDaConversa = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];

type RegraDeHeaders = Awaited<ReturnType<NonNullable<NextConfig["headers"]>>>[number];

const DO_GIRUMO = { type: "host" as const, value: FIRST_PARTY_HOST_PATTERN };
const COM_FORMATO_DE_SITE = { type: "host" as const, value: SITE_HOST_PATTERN };

/**
 * HSTS de host de lojista: NUNCA com `includeSubDomains`. No domínio principal ele obrigaria HTTPS em todos os subdomínios
 * da loja (e-mail, sistema, site antigo), que não são nossos, e o navegador guarda por um ano.
 */
const HSTS_DO_LOJISTA = "max-age=31536000";
const paraLojista = (headers: RegraDeHeaders["headers"]): RegraDeHeaders["headers"] =>
  headers.map((h) => (h.key === "Strict-Transport-Security" ? { ...h, value: HSTS_DO_LOJISTA } : h));

const semCsp = (headers: RegraDeHeaders["headers"]) => headers.filter((h) => h.key !== "Content-Security-Policy");

/**
 * No domínio de links, `/<slug>` e a prévia do editor viram link na raiz, com a CSP com nonce do middleware (Jornada, A1).
 * A CSP daqui sairia junto na Vercel, e o navegador exigiria as duas: o Pixel e a etiqueta do Google ficavam barrados.
 * Os outros headers continuam os mesmos.
 */
function noDominioDeLinks(r: RegraDeHeaders): RegraDeHeaders[] {
  if (r.source === "/editor-preview") return [{ ...r, headers: semCsp(r.headers) }];
  if (!r.source.startsWith("/((?!")) return [r]; // só a regra geral é uma lista do que fica de fora
  return [
    { ...r, source: r.source.replace("(?!", `(?!${LINK_NA_CONFIG}$|`) },
    // `editor-preview…` a regra geral já não pegava: não ganha headers aqui.
    { ...r, source: `/:link((?!editor-preview)${LINK_NA_CONFIG})`, headers: semCsp(r.headers) },
  ];
}

/**
 * Cada regra de segurança por tipo de host, sem uma pisar na outra (Jornada, M14b):
 * - Girumo: como está escrita;
 * - lojista, formato de links: a mesma, com o HSTS sem `includeSubDomains` e sem CSP no que vira link na raiz;
 * - lojista, formato de site: uma regra só, SEM CSP. Quem a põe é a rota (`/s/_raiz`), conforme o que serviu, ou o
 *   middleware em `/r`, `/c`, `/p`, `/rastreio` e `/s`. A daqui somaria com a delas.
 */
function porTipoDeHost(regras: RegraDeHeaders[]): RegraDeHeaders[] {
  return [
    ...regras.map((r) => ({ ...r, has: [...(r.has ?? []), DO_GIRUMO] })),
    ...regras.flatMap(noDominioDeLinks).map((r) => ({ ...r, missing: [...(r.missing ?? []), DO_GIRUMO, COM_FORMATO_DE_SITE], headers: paraLojista(r.headers) })),
    { source: "/:path*", has: [COM_FORMATO_DE_SITE], missing: [DO_GIRUMO], headers: paraLojista(headersWithoutCsp) },
  ];
}

const nextConfig: NextConfig = {
  // Foto de produto das páginas-modelo (`imagemDoProduto`): só o host das fotos da Yampi, nada de `https://**`.
  images: { remotePatterns: [{ protocol: "https", hostname: "images.yampi.me" }] },
  turbopack: {
    root: process.cwd(),
  },
  /**
   * Cada etapa do build (servidor, edge, navegador) no próprio processo. É o padrão do Next, mas ele o desliga quando a
   * configuração tem `webpack`, e o envelope do Sentry (no fim do arquivo) põe um. Num processo só, a memória de uma etapa
   * não volta antes da seguinte: o build de produção chegava a 9,2 GB e, em 27/12/2026, parou de terminar na Vercel.
   * Separado, o pico cai para 5,2 GB. A outra metade é o limite de memória do Node, no `buildCommand` do vercel.json
   * (as medidas estão em deploy/vercel/README.md).
   */
  experimental: { webpackBuildWorker: true },
  /**
   * Rota que deixou de existir e JA tinha sido anunciada ao Google.
   *
   * `redirects` do next.config roda ANTES do middleware. Sem esta entrada quem
   * assume o caminho e o middleware: `/demo` saiu de PUBLIC_PAGES, entao vira
   * `307 -> /login?next=/demo` — um soft-404 apontando para uma pagina marcada
   * `index: false`. O /demo ficou anunciado no sitemap com prioridade 0.9 de
   * 29 a 31/08/2026, entao pode ter sido indexado; o 308 para a home consolida
   * o sinal e tira a URL do indice.
   */
  async redirects() {
    return [
      { source: "/demo", destination: "/", permanent: true },
      // A Oferta Relâmpago saiu do produto em 20/12/2026. Favorito antigo de
      // /painel/relampago (e das ofertas /painel/relampago/<id>) volta ao Início
      // em vez de cair num 404 dentro do painel. Temporário: o painel não é indexado.
      { source: "/painel/relampago/:path*", destination: "/painel", permanent: false },
      // Separação de domínios: www é o site público, app é a aplicação. A lista
      // e o porquê moram em `src/lib/domain-redirects.ts`, que tem teste — este
      // arquivo importa @sentry/nextjs e não roda sob `tsx --test`.
      ...appDomainRedirects(),
      // Link da bio só no www (spec link-da-bio §2). Lista e teste em domain-redirects.ts.
      ...bioDomainRedirects(),
      // Rastreio do pedido só no www (spec rastreio-pedidos §3.5); o 308 mantém o POST da busca.
      ...rastreioDomainRedirects(),
      // Chat do site só no www: documento e arquivos do widget. Lista e teste em domain-redirects.ts.
      ...chatDomainRedirects(),
      // Páginas-modelo das lojas só no www (Jornada, M2). Lista e teste em domain-redirects.ts.
      ...siteDomainRedirects(),
      // Páginas de venda aposentadas: vão para `/` guardando a query. Lista e teste em domain-redirects.ts.
      ...retiredHomeRedirects(),
    ];
  },
  /**
   * Domínio do site da loja (Jornada, M14b): caminho com ponto não passa pelo middleware. `robots.txt`, `sitemap.xml` e o
   * ícone vão para a rota antes de achar os do Girumo; o resto (`/index.php`, `/produto.html` do site antigo) só depois de não ser
   * arquivo nem rota nossa. O painel, o chat e a API logada têm rota dinâmica que aceita ponto (`/painel/campanhas/x.y`): num domínio
   * de lojista eles não existem, então vão antes. Em host com formato de links nada disto vale.
   */
  async rewrites() {
    const noSite = { has: [COM_FORMATO_DE_SITE], missing: [DO_GIRUMO] };
    return {
      beforeFiles: [
        ...["robots.txt", "sitemap.xml", "favicon.ico", "apple-touch-icon.png"].map((arquivo) => ({ source: `/${arquivo}`, destination: `/s/${RAIZ_DOMINIO}/${arquivo}`, ...noSite })),
        { source: "/:area(painel|admin)/:resto*", destination: `/s/${RAIZ_DOMINIO}/:area/:resto*`, ...noSite },
        { source: "/chat/:resto((?!w\\.js$|c\\.js$|c\\.css$).+)", destination: `/s/${RAIZ_DOMINIO}/chat/:resto`, ...noSite },
        { source: "/api/:resto((?!p/).*)", destination: `/s/${RAIZ_DOMINIO}/api/:resto`, ...noSite },
      ],
      afterFiles: [],
      fallback: [{ source: "/:path+", destination: `/s/${RAIZ_DOMINIO}/:path+`, ...noSite }],
    };
  },
  async headers() {
    return [
      ...porTipoDeHost([
      {
        // tudo, exceto /p/*, /r/*, /c/*, /bio/*, /rastreio/*, /s/*, /chat/* e a prévia do editor (todas com
        // regra própria abaixo). Ficam FORA do match global pra não sair header
        // duplicado. `p$`/`r$`/`c$`/`bio$`/`rastreio$`/`s$` cobrem os paths exatos: `:path*` na
        // regra dedicada casa zero segmentos, então sem eles esses sairiam com
        // dois headers de CSP. `$` tira a raiz, que se divide por host logo abaixo.
        // `chat/` entra SEM `chat$` de propósito: `/chat` puro não é o chat do site (no domínio do
        // lojista é o link da campanha de slug "chat") e continua com `X-Frame-Options: DENY`.
        source: "/((?!$|p/|p$|r/|r$|c/|c$|bio/|bio$|rastreio/|rastreio$|s/|s$|chat/|editor-preview).*)",
        headers: securityHeaders,
      },
      // A raiz se divide pelo host (mesmo padrão do matcher do middleware): no
      // Girumo é a home, com a CSP estática; no domínio do lojista é o link da
      // bio, e a CSP com nonce vem do middleware (bioRootResponse). As duas
      // juntas sairiam como dois headers na Vercel.
      { source: "/", has: [{ type: "host", value: FIRST_PARTY_HOST_PATTERN }], headers: securityHeaders },
      { source: "/", missing: [{ type: "host", value: FIRST_PARTY_HOST_PATTERN }], headers: headersWithoutCsp },
      {
        source: "/editor-preview",
        headers: previewFrameHeaders,
      },
      {
        // CSP destas superfícies vem do middleware (nonce por-request).
        source: "/p/:path*",
        headers: headersWithoutCsp,
      },
      {
        source: "/r/:path*",
        headers: headersWithoutCsp,
      },
      {
        source: "/c/:path*",
        headers: headersWithoutCsp,
      },
      {
        // Link da bio (spec link-da-bio §6): CSP com nonce, do middleware.
        source: "/bio/:path*",
        headers: headersWithoutCsp,
      },
      {
        // Rastreio do pedido: CSP com nonce, do middleware.
        source: "/rastreio/:path*",
        headers: headersWithoutCsp,
      },
      {
        // Páginas-modelo da loja (Jornada, M2): CSP com nonce, do middleware.
        source: "/s/:path*",
        headers: headersWithoutCsp,
      },
      {
        // Chat do site: sem X-Frame-Options e sem CSP estática (a CSP sai do handler, por chat).
        // Em `/chat` puro esta regra também casa (`:path*` aceita zero segmentos), mas só repete,
        // com o mesmo valor, headers que a regra global já pôs.
        source: "/chat/:path*",
        headers: headersDoChat,
      },
      ]),
      // Cache dos três arquivos do widget. Chaves diferentes das de `headersDoChat`: as duas
      // regras somam, nenhuma sobrescreve a outra.
      { source: "/chat/w.js", headers: cacheDoCarregador },
      // A etiqueta da Jornada sozinha: mesma regra do carregador, que a leva dentro.
      { source: "/j/t.js", headers: cacheDoCarregador },
      // A permissão e a barra do aviso de cookies, que a etiqueta baixa.
      { source: "/j/p.js", headers: cacheDoCarregador },
      { source: "/j/a.js", headers: cacheDoCarregador },
      { source: "/j/f.js", headers: cacheDoCarregador },
      { source: "/chat/c.js", headers: cacheDaConversa },
      { source: "/chat/c.css", headers: cacheDaConversa },
      {
        // Fontes do link da bio e das páginas da loja: 30 dias. Sem `immutable` porque o nome do
        // arquivo não tem versão — uma troca de fonte precisa chegar um dia.
        source: "/fonts/:path+",
        headers: [
          { key: "Cache-Control", value: "public, max-age=2592000" },
          // A prévia roda num iframe srcdoc sandbox="" (origem opaca), e a página entregue pelo site
          // da loja (Jornada, F15) busca a letra aqui: nos dois, o @font-face vira pedido CORS.
          // Fonte pública, sem credencial.
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
    ];
  },
};

/**
 * Envelope do Sentry — aplicado SÓ quando há DSN.
 *
 * `withSentryConfig` faz upload de source map no build e, para isso, quer
 * `SENTRY_AUTH_TOKEN` e organização/projeto. Aplicá-lo incondicionalmente
 * significaria que um build sem essas variáveis passa a depender delas — e
 * dependência nova e silenciosa no caminho de build já parou o deploy deste
 * projeto por horas antes (21/08, `dotenv` declarado só na raiz). Sem DSN, o
 * arquivo exporta exatamente o mesmo objeto que exportava antes deste PR.
 *
 * `silent` evita ruído no log de build; `widenClientFileUpload` melhora o
 * mapeamento dos chunks do App Router.
 */
export default SENTRY_CSP_HOST && process.env.NEXT_PUBLIC_SENTRY_DSN
  ? withSentryConfig(nextConfig, {
      silent: true,
      widenClientFileUpload: true,
      // Sem token de upload não há source map para enviar; o SDK segue
      // funcionando, só com stack trace minificado.
      sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
      // Remove do bundle o código que não exercemos. Medido em produção em
      // 27/08: o SDK chegava a 194 KB na tela de login — METADE de todo o
      // JavaScript da página, e o maior arquivo dela, maior que qualquer
      // código nosso. Carrega assíncrono, então não atrasa o primeiro
      // desenho; o custo é CPU e rede exatamente na janela em que a página
      // deveria ficar clicável, que é onde se sente sem aparecer no TTFB.
      //
      // `excludeTracing` vale para servidor E cliente — esta opção não separa
      // os dois. É de propósito: o plano free dá 5k eventos/mês e, como diz o
      // comentário de `tracesSampleRate`, quando a cota acaba os ERROS param
      // de chegar. Tracing de servidor consome a mesma cota que existe para
      // proteger o erro.
      //
      // `excludeReplayWorker` fica de FORA: a documentação só o libera para
      // quem hospeda o worker de compressão por conta própria, o que não é o
      // nosso caso.
      bundleSizeOptimizations: {
        excludeTracing: true,
        excludeDebugStatements: true,
        excludeReplayShadowDom: true,
        excludeReplayIframe: true,
      },
    })
  : nextConfig;
