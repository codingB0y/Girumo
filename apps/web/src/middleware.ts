import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { SESSION_COOKIE, ENGINE_TOKEN, verifySession } from "@/lib/auth";
import {
  classifyRequest,
  decideEngineAccess,
  webhookSkipsIpLimit,
} from "@/lib/security/request-access-policy";
import { buildCsp, generateNonce, surfaceForPath } from "@/lib/security/csp";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { isPublicPage, publicPageCaseAlias } from "@/lib/public-pages";
import {
  BIO_DOMINIO,
  LINK_NAO_ENCONTRADO,
  RAIZ_DOMINIO,
  RASTREIO_DOMINIO,
  SITE_DOMINIO,
  customHostRoute,
  ehDaRaiz,
  ficaSemCspDaConfig,
  hostnameFromHostHeader,
  isFirstPartyHost,
  skipsFirstPartyMiddleware,
  vaiParaARaiz,
} from "@/lib/custom-domains/host";

// Mesmo valor que o receiver confere (lá via `resolveSecret`, também com trim).
// Ausente = "" e `webhookSkipsIpLimit` recusa: tudo volta para o teto por IP.
const EVOLUTION_WEBHOOK_SECRET = process.env.EVOLUTION_WEBHOOK_SECRET?.trim() ?? "";

const RATE_LIMIT_WINDOW = 60_000; // 1 minuto
const RATE_LIMITS: Record<string, number> = {
  "/api/auth/login": 5,
  "/api/auth/signup": 3,
  "/api/auth/account": 10,
  // Fecha o login social: autentica pelo Bearer no handler, então precisa de
  // teto próprio para não virar oráculo de validação de token.
  "/api/auth/oauth-complete": 10,
  // Pedido do link: o teto por e-mail, que protege a caixa da pessoa, fica no handler.
  "/api/auth/forgot-password": 5,
  // Senha nova pelo link do e-mail: também autentica pelo Bearer no handler. Sobra para errar a senha algumas vezes.
  "/api/auth/reset-password": 10,
  // Os dois links da troca de e-mail, também sem sessão: o código assinado vai no Bearer, e o teto de envios fica no handler.
  "/api/auth/confirm-email": 10,
  // O convite de quem ganhou a loja pelo admin: sem sessão, com o código no Bearer. Sobra para errar a senha algumas vezes.
  "/api/auth/accept-invite": 10,
  // Webhook da Evolution: o teto só pega quem NÃO manda o secret certo
  // (`webhookSkipsIpLimit`). Com Upstash o balde é global e a Evolution manda as
  // lojas todas de um IP, então contar o tráfego autenticado aqui fazia dos 300
  // o teto de vazão do produto. O gate de verdade continua sendo o handler.
  "/api/webhooks/evolution": 300,
  // Webhook da Zernio (Instagram): mesmo raciocínio. O gate real é a assinatura
  // HMAC no handler; isto só barra flood ingênuo.
  "/api/ig/webhook": 300,
  // WhatsApp do atendimento (Zernio): o gate real também é o HMAC. O dobro do Instagram porque aqui vem cada
  // mensagem que chega e que sai, de todas as lojas, dos poucos IPs da Zernio. O 429 só atrasa: ela repete.
  "/api/whatsapp/aviso": 600,
  // Aviso de pedido do Bling: o gate real é o HMAC no handler; isto só barra
  // flood ingênuo. O Bling manda de poucos IPs para TODAS as lojas, então o teto
  // é do volume somado: passou dele, o 429 só atrasa (o Bling retenta por 3 dias
  // e a varredura do cron cobre). Subir quando as lojas conectadas crescerem.
  "/api/integracoes/bling/webhook": 300,
  // Aviso da Yampi: igual ao do Bling. O gate real é o HMAC no handler; a Yampi
  // manda de poucos IPs para todas as lojas, então é teto do volume somado.
  "/api/integracoes/yampi/webhook": 300,
  // Cadastro do site próprio: o IP é o do Cloudflare do lojista, compartilhado
  // entre muitos sites — teto folgado aqui; o de verdade é por chave, no handler.
  "/api/integracoes/cadastro": 120,
  // Retorno do OAuth do Bling: público, e cada request consulta o banco. Quem
  // conecta de verdade faz UMA navegação, então 20 sobra. O teto de /oauth/token
  // (o Bling bloqueia o IP do servidor com 20 trocas em 60 s) é global, no handler.
  "/api/integracoes/bling/retorno": 20,
  // Retorno do OAuth do Melhor Envio: público e cada request consulta o banco. Quem conecta de
  // verdade faz UMA navegação, então 20 sobra. Sem esta linha o limite é fail-open.
  "/api/integracoes/melhor-envio/retorno": 20,
  // Retorno do OAuth do Google Ads: público e cada request consulta o banco. Uma navegação por conexão, então 20 sobra.
  "/api/integracoes/google-ads/retorno": 20,
  // Chat do site, por IP e por minuto. Aqui o IP é o da visita (não o de um servidor): 30 conversas
  // novas, 120 passos e 10 conclusões sobram para uma pessoa e para um escritório atrás do mesmo NAT.
  // Os tetos de verdade ficam no handler: por chat, por sessão e por pessoa.
  "/api/chat/sessao": 30,
  "/api/chat/passo": 120,
  "/api/chat/concluir": 10,
  // Beacon das páginas públicas (visita, seção vista e toques). Teto de uma visita
  // inteira; o handler ainda aplica o seu próprio teto por IP.
  //
  // A entrada é OBRIGATÓRIA para toda rota `public-rate-limited`, não
  // decorativa: `isRateLimited` faz `Object.entries(RATE_LIMITS).find(...)` e
  // devolve `false` quando não acha o path. Sem a linha, o branch lá embaixo
  // roda e nunca limita nada — fail-open.
  "/api/track/outbound": 60,
};

async function isRateLimited(ip: string, path: string): Promise<boolean> {
  const limit = Object.entries(RATE_LIMITS).find(([route]) => path.startsWith(route));
  if (!limit) return false;
  const [route, maxAttempts] = limit;
  // Distribuído (Upstash) quando configurado; senão in-memory por instância.
  return checkRateLimit(`${ip}:${route}`, maxAttempts, RATE_LIMIT_WINDOW);
}

async function validateBearerToken(token: string): Promise<boolean> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) return false;

  try {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    return !error && !!data.user;
  } catch {
    return false;
  }
}

/**
 * Superfícies públicas com CSP nonce-ada (M5). São rotas SEM sessão: entram no
 * matcher só pra ganhar o header, e precisam sair ANTES do gate de auth — se
 * caíssem nele, /p/:slug e /r/:slug redirecionariam pro login.
 *
 * O nonce viaja em dois lugares: no header `content-security-policy` da REQUEST,
 * que é de onde o Next lê pra assinar os próprios scripts inline, e em `x-nonce`,
 * que a page e o route handler leem pra assinar os scripts que eles mesmos criam.
 */
function nonceResponse(req: NextRequest, csp: string, nonce: string, rewriteTo?: URL): NextResponse {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("content-security-policy", csp);
  requestHeaders.set("x-nonce", nonce);
  const init = { request: { headers: requestHeaders } };
  const res = rewriteTo ? NextResponse.rewrite(rewriteTo, init) : NextResponse.next(init);
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

/**
 * `/<slug>` no domínio do lojista: serve `/r/<slug>` sem mudar a URL do
 * visitante. Mesma CSP com nonce do /r/ (a tela de entrada tem script inline).
 */
function rootLinkResponse(req: NextRequest): NextResponse {
  const nonce = generateNonce();
  const destino = req.nextUrl.clone();
  destino.pathname = `/r${req.nextUrl.pathname}`;
  return nonceResponse(req, buildCsp("click-redirect", nonce, process.env.NODE_ENV === "development"), nonce, destino);
}

/**
 * Raiz do domínio do lojista: o link da bio da loja, sem mudar a URL do
 * visitante (spec link-da-bio §6). Irmã de rootLinkResponse, com a CSP da
 * superfície "bio"; quem acha a loja pelo host é o handler.
 */
function bioRootResponse(req: NextRequest): NextResponse {
  const nonce = generateNonce();
  const destino = req.nextUrl.clone();
  destino.pathname = `/bio/${BIO_DOMINIO}`;
  return nonceResponse(req, buildCsp("bio", nonce, process.env.NODE_ENV === "development"), nonce, destino);
}

/**
 * `/rastreio…` no domínio do lojista: a página de rastreio da loja dona do host, sem mudar a URL
 * (spec rastreio-pedidos §3.5). Irmã de bioRootResponse; quem acha a loja pelo host é o handler.
 */
function rastreioResponse(req: NextRequest): NextResponse {
  const nonce = generateNonce();
  const destino = req.nextUrl.clone();
  destino.pathname = `/rastreio/${RASTREIO_DOMINIO}${req.nextUrl.pathname.slice("/rastreio".length)}`;
  return nonceResponse(req, buildCsp("rastreio", nonce, process.env.NODE_ENV === "development"), nonce, destino);
}

/**
 * `/s/<caminho>` no domínio do lojista: a página-modelo da loja dona do host, sem mudar a URL (Jornada, M2). Irmã de
 * bioRootResponse; quem acha a loja pelo host é o handler.
 */
function siteResponse(req: NextRequest): NextResponse {
  const nonce = generateNonce();
  const destino = req.nextUrl.clone();
  destino.pathname = `/s/${SITE_DOMINIO}${req.nextUrl.pathname.slice("/s".length)}`;
  return nonceResponse(req, buildCsp("site", nonce, process.env.NODE_ENV === "development"), nonce, destino);
}

/**
 * Host que pode ser o domínio do SITE da loja (Jornada, M14b). Aqui não há banco para saber: a rota acha a loja e o uso pelo
 * host e responde, com o nonce e a CSP dela. Sem CSP daqui, senão sairiam duas.
 */
function raizResponse(req: NextRequest): NextResponse {
  const destino = req.nextUrl.clone();
  destino.pathname = `/s/${RAIZ_DOMINIO}${req.nextUrl.pathname === "/" ? "" : req.nextUrl.pathname}`;
  return NextResponse.rewrite(destino);
}

/** A CSP do 404 seco: texto puro não carrega nada nem se deixa embutir. */
const CSP_DO_404 = "default-src 'none'; frame-ancestors 'none'";

/**
 * 404 seco no domínio do lojista: lá não existe painel, login nem API logada. `/Maiuscula` tem o formato de link para o
 * next.config, que não diferencia maiúscula e por isso não põe CSP (Jornada, A1): a CSP vai daqui.
 */
function customHostNotFound(pathname: string): NextResponse {
  const headers = new Headers({ "content-type": "text/plain; charset=utf-8" });
  if (ficaSemCspDaConfig(pathname)) headers.set("content-security-policy", CSP_DO_404);
  return new NextResponse(LINK_NAO_ENCONTRADO, { status: 404, headers });
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // O host vem do header `Host` (a mesma fonte que o `missing` do matcher
  // compara), não de `nextUrl`.
  const host = hostnameFromHostHeader(req.headers.get("host"));
  const firstParty = isFirstPartyHost(host);
  // Caminhos que a primeira entrada do matcher exclui: em host do Girumo passam
  // direto, mesmo que a plataforma rode o middleware neles (ver host.ts).
  if (firstParty && skipsFirstPartyMiddleware(pathname)) return NextResponse.next();

  // Domínio próprio do lojista: só links, páginas, o rastreio e, na raiz, o link da bio.
  // A checagem de que o link é do DONO do domínio fica no handler, que tem
  // acesso ao banco — aqui só se decide o que pode existir nesse endereço.
  if (!firstParty) {
    if (vaiParaARaiz(host, pathname)) return raizResponse(req);
    const route = customHostRoute(pathname);
    if (route === "not-found") return customHostNotFound(pathname);
    // /api/p/* em host do Girumo nem passa pelo middleware (fora do matcher).
    if (route === "public-api") return NextResponse.next();
    if (route === "root-link") return rootLinkResponse(req);
    if (route === "bio-root") return bioRootResponse(req);
    if (route === "rastreio") return rastreioResponse(req);
    if (route === "site") return siteResponse(req);
    // "surface" (/r, /c, /p) segue o fluxo de sempre: CSP com nonce logo abaixo.
  }

  // No host do Girumo, `/s/_raiz/…` é o site da loja buscando a página que ele entrega no domínio dela (Jornada, F15). A CSP
  // já vem da rota, como em `raizResponse`: com a daqui sairiam duas.
  if (firstParty && ehDaRaiz(pathname)) return NextResponse.next();

  const nonceSurface = surfaceForPath(pathname);
  if (nonceSurface) {
    const nonce = generateNonce();
    return nonceResponse(
      req,
      buildCsp(nonceSurface, nonce, process.env.NODE_ENV === "development"),
      nonce,
    );
  }

  const accessKind = classifyRequest(pathname, req.method);

  // Página pública digitada com outra caixa ("/44ebras"): 308 até a grafia
  // certa, antes do gate — senão vira 307 para o login. O clone mantém a query:
  // o anúncio chega com utm_*, e perder isso apaga a origem do lead. Por que
  // não é `redirects()` do next.config está em `publicPageCaseAlias`.
  const caseAlias = publicPageCaseAlias(pathname);
  if (caseAlias) {
    const url = req.nextUrl.clone();
    url.pathname = caseAlias;
    return NextResponse.redirect(url, 308);
  }

  // Páginas públicas. A lista mora em `lib/public-pages` porque o middleware
  // não roda sob `tsx --test` — de lá ela é testável de verdade, em vez de por
  // casamento de string no arquivo-fonte. Inclui os documentos legais, que
  // precisam abrir para quem ainda NÃO tem conta e para o robô de verificação
  // do Stripe; fora da lista o gate de auth responde 307 para o login, que foi
  // o estado até 26/08.
  //
  // O documento do chat do site (`/chat/<id>`) também sai por aqui: sem sessão e SEM CSP do
  // middleware. A CSP dele sai do handler, porque o `frame-ancestors` muda por chat
  // (lib/chat/rota-publica.ts). `/chat` não ganha entrada no `matcher`: os arquivos do widget
  // (`/chat/w.js`, `c.js`, `c.css`) têm ponto no nome, são estáticos e não passam pelo middleware.
  // No domínio do lojista `/chat/<id>` nem chega aqui: `customHostRoute` responde 404 lá em cima.
  if (isPublicPage(pathname)) return NextResponse.next();
  if (pathname === "/api/health") return NextResponse.next();
  if (pathname === "/api/billing/webhook") return NextResponse.next();
  if (pathname.startsWith("/posts/og")) return NextResponse.next();

  // Provider webhooks carry no session: the handler authenticates them with a
  // constant-time secret compare. Rate limited here so an unauthenticated
  // flood never reaches the database.
  if (accessKind === "webhook") {
    if (
      webhookSkipsIpLimit(
        pathname,
        req.headers.get("x-evolution-webhook-secret"),
        EVOLUTION_WEBHOOK_SECRET,
      )
    ) {
      return NextResponse.next();
    }
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    if (await isRateLimited(ip, pathname)) {
      return NextResponse.json({ error: "rate limited" }, { status: 429 });
    }
    return NextResponse.next();
  }

  // Crons and public auth callbacks authenticate inside their route handlers.
  if (accessKind === "cron" || (accessKind === "public" && pathname.startsWith("/api/"))) {
    return NextResponse.next();
  }

  // Public auth mutations are rate-limited before reaching their handlers.
  if (accessKind === "auth-rate-limited" || accessKind === "public-rate-limited") {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    if (await isRateLimited(ip, pathname)) {
      return NextResponse.json(
        { error: "Muitas tentativas. Aguarde 1 minuto." },
        { status: 429 },
      );
    }
    return NextResponse.next();
  }

  // Engine credentials are fail-closed. Invalid tokens never fall back to user auth.
  if (accessKind === "engine-only" || accessKind === "shared") {
    const decision = decideEngineAccess(
      accessKind,
      req.headers.get("x-engine-token"),
      ENGINE_TOKEN,
    );
    if (decision === "allow-engine") return NextResponse.next();
    if (decision === "reject-401") {
      return NextResponse.json({ error: "Token da engine inválido." }, { status: 401 });
    }
    if (decision === "reject-403") {
      return NextResponse.json({ error: "Rota exclusiva da engine." }, { status: 403 });
    }
  }

  // Bearer token validation (Supabase Auth)
  const bearer = req.headers.get("authorization");
  if (pathname.startsWith("/api/") && bearer?.toLowerCase().startsWith("bearer ")) {
    const token = bearer.slice(7);
    const valid = await validateBearerToken(token);
    if (valid) return NextResponse.next();
    return NextResponse.json({ error: "Token invalido." }, { status: 401 });
  }

  // Session cookie validation
  const authed = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);

  if (pathname.startsWith("/api/")) {
    if (authed) return NextResponse.next();
    return NextResponse.json({ error: "Nao autenticado." }, { status: 401 });
  }

  // Page routes: redirect to login if not authed
  if (!authed) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // api/p/ = endpoints públicos do Flow Pages (rate-limit próprio nas rotas
  // públicas de lead/track — sessão 4)
  // lp = prefixo sem sessão (/lp-preview, a prévia de modelos só de desenvolvimento)
  //
  // As entradas dedicadas (/p/, /r/, /c/, /bio/, /rastreio/ e /s/) existem porque a regra geral exclui
  // QUALQUER path com ponto (`.*\.`, pra não rodar em asset), e sem elas
  // `/p/foo.bar` sairia SEM CSP nenhuma — falha aberta. Entradas próprias
  // garantem que toda request dessas superfícies recebe a política, inclusive
  // as que terminam em 404. surfaceForPath as tira do fluxo de auth logo na
  // primeira linha do middleware, antes de qualquer verificação de sessão.
  matcher: [
    "/((?!login|signup|forgot-password|reset-password|confirm-email|accept-invite|auth/callback|api/p/|lp|_next/static|_next/image|favicon.ico|.*\\.).*)",
    "/p/:path*",
    "/r/:path*",
    "/c/:path*",
    "/bio/:path*",
    "/rastreio/:path*",
    "/s/:path*",
    // Domínio próprio do lojista: o middleware roda em TODO path de host que
    // não é do Girumo — inclusive os que a primeira entrada exclui (/login,
    // /api/p/...) — para o ramo de host de lojista barrar o que não é link nem
    // página. O `value` é o FIRST_PARTY_HOST_PATTERN literal (o Next exige
    // config estática aqui); host.test.ts trava os dois iguais. Assets
    // (`_next/*`, arquivos com ponto) ficam de fora: as LPs precisam deles.
    {
      source: "/((?!_next/static|_next/image|.*\\.).*)",
      missing: [
        {
          type: "host",
          value: "(?:localhost|\\d{1,3}(?:\\.\\d{1,3}){3}|(?:[a-z0-9-]+\\.)*(?:girumo\\.com\\.br|hubflow\\.com\\.br|vercel\\.app|localhost))",
        },
      ],
    },
  ],
};
