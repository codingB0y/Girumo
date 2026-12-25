export type AccessKind =
  | "public"
  | "public-rate-limited"
  | "auth-rate-limited"
  | "cron"
  | "engine-only"
  | "shared"
  | "webhook"
  | "user";

export type EngineDecision =
  | "allow-engine"
  | "continue-user"
  | "reject-401"
  | "reject-403";

const ENGINE_ONLY = new Set([
  "POST /api/session",
  "POST /api/groups",
  "POST /api/leads",
  "POST /api/activity",
  "POST /api/dispatch/pending",
  "POST /api/dispatch/ack",
  "POST /api/groups/grow/pending",
  "POST /api/groups/grow/ack",
  "POST /api/groups/bulk/pending",
  "POST /api/groups/bulk/ack",
  // Recontagem diária dos grupos (worker, 1×/dia).
  "POST /api/groups/recount",
]);

/**
 * Webhooks de provedores externos: sem sessão, autenticados pelo próprio
 * handler (secret constant-time) e com rate limit dedicado no middleware.
 *
 * Casamento por path EXATO, nunca por prefixo: abrir `/api/webhooks/*` exporia
 * sem sessão qualquer outra rota criada sob esse caminho. Foi o caso de
 * `/api/webhooks/config` (rota autenticada de tenant, removida em 20/08 por ser
 * órfã) e vale igual para a próxima que aparecer aqui.
 */
const PROVIDER_WEBHOOKS = new Set([
  "POST /api/webhooks/evolution",
  "POST /api/ig/webhook",
  // Aviso de mensagem do WhatsApp do atendimento (Zernio). O handler confere o HMAC do corpo cru, com segredo
  // próprio, antes de tocar no banco.
  "POST /api/whatsapp/aviso",
  // Aviso de pedido do Bling: vem do servidor do Bling, que não tem sessão nem Bearer. O
  // handler confere o HMAC do corpo cru (X-Bling-Signature-256) antes de tocar no banco.
  "POST /api/integracoes/bling/webhook",
  // Aviso da Yampi: vem do servidor da Yampi, sem sessão. Quem autentica é o HMAC do corpo cru
  // (X-Yampi-Hmac-SHA256) com o segredo da conexão do ?c=, conferido antes de gravar.
  "POST /api/integracoes/yampi/webhook",
]);

const SHARED_PREFIXES = [
  "/api/session",
  "/api/groups",
  "/api/leads",
  "/api/welcome",
  "/api/optout",
  "/api/media",
];

export function classifyRequest(pathname: string, method: string): AccessKind {
  const normalizedMethod = method.toUpperCase();
  const key = `${normalizedMethod} ${pathname}`;

  // Mutações de auth (login, signup, logout, oauth-complete) entram sem sessão
  // por natureza e são autenticadas pelo próprio handler; o middleware só as
  // limita por IP. Todo o resto de /api/auth/ (GET /me, GET|PATCH|DELETE
  // /account) é rota de usuário logado: cai no gate de sessão como qualquer
  // outra. Antes o prefixo devolvia "public" para qualquer método != POST, o
  // que fazia DELETE /api/auth/account nascer fora do gate — fail-open.
  if (pathname.startsWith("/api/auth/")) {
    return normalizedMethod === "POST" ? "auth-rate-limited" : "user";
  }

  // Rotas de cron: o Vercel Cron manda `Authorization: Bearer <CRON_SECRET>`, que
  // não é JWT do Supabase — cair no gate de sessão devolveria 401 em toda
  // execução. Cada uma autentica o secret no próprio handler.
  //
  // Path EXATO, um por linha: esquecer de listar aqui deixa o cron inerte em
  // produção, com o ambiente todo configurado.
  //
  // /api/cron/bling: varredura, histórico e fila do Bling a cada 5 min. Fora desta
  // lista as vendas só chegariam pelo aviso, e um aviso perdido nunca entraria.
  //
  // /api/cron/ig-rotina: prazos das Pessoas do Instagram, de hora em hora. Fora desta lista o cron
  // leva 401 do gate de sessão e as fichas nunca expiram.
  //
  // /api/cron/ig-lembretes: lembrete de quem não respondeu ao fluxo do Instagram, a cada 5 min. Fora desta
  // lista nenhum lembrete sai, e nada avisa.
  // /api/cron/yampi: aviso parado da Yampi e conferência do aviso a cada 5 min, e a limpeza da base às
  // 06:00 UTC. Fora desta lista o aviso que o after() perdeu nunca chega aos módulos.
  //
  // /api/cron/rastreio: importação, varredura e purge do Rastreio a cada 5 min. Fora desta lista a
  // loja nova nunca importa e os pedidos mexidos na Yampi nunca são varridos.
  //
  // /api/cron/produtos: produtos da Yampi (catálogo de hora em hora e baixa de estoque pelos avisos). Fora desta
  // lista a vitrine das páginas nunca se atualiza.
  //
  // /api/cron/jornada: vendas e crédito da Jornada a cada 5 min, e a faxina às 07:00 UTC. Fora desta lista
  // nenhuma venda ganha origem e os eventos vencidos nunca saem.
  //
  // /api/cron/anuncios: o gasto do Google Ads para a Jornada, 4 vezes por dia. Fora desta lista o gasto
  // para de entrar e o relatório mostra venda sem custo.
  //
  // /api/cron/publicos: conta os públicos todo dia e manda a diferença dos ligados, de hora em hora. Fora desta lista
  // quem pede para ser esquecida nunca sai das listas da Meta e do Google.
  //
  // /api/cron/fotos: traz para a biblioteca as fotos do site da própria loja, a cada 5 min. Fora desta lista a
  // fila só cresce e as páginas ficam sem foto.
  // /api/cron/encerramentos: avisa o admin do prazo de 90 dias das lojas encerradas, uma vez por dia. Fora desta lista
  // o prazo da política de privacidade passa calado.
  if (
    pathname === "/api/cron/emails" ||
    pathname === "/api/notifications/alerts" ||
    pathname === "/api/cron/bling" ||
    pathname === "/api/cron/ig-rotina" ||
    pathname === "/api/cron/ig-lembretes" ||
    pathname === "/api/cron/yampi" ||
    pathname === "/api/cron/rastreio" ||
    pathname === "/api/cron/produtos" ||
    pathname === "/api/cron/jornada" ||
    pathname === "/api/cron/anuncios" ||
    pathname === "/api/cron/publicos" ||
    pathname === "/api/cron/fotos" ||
    pathname === "/api/cron/encerramentos"
  ) {
    return "cron";
  }

  if (PROVIDER_WEBHOOKS.has(key)) return "webhook";

  if (ENGINE_ONLY.has(key)) return "engine-only";

  if (
    normalizedMethod === "GET" &&
    SHARED_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  ) {
    return "shared";
  }

  // Beacon de clique de saída da landing (SEO). Sem sessão por natureza: quem lê
  // a landing ainda não tem conta. O handler devolve 204 sempre e valida o
  // payload contra uma allowlist fechada; o middleware só limita por IP.
  //
  // Path EXATO, igual ao bloco dos crons: `/api/track/` como prefixo abriria
  // qualquer rota futura da família sem gate nenhum.
  if (key === "POST /api/track/outbound") return "public-rate-limited";
  // Cadastro do site próprio do lojista (funil de anúncios). Sem sessão por
  // natureza: quem chama é o servidor do site, autenticado pela chave no handler,
  // que também aplica o teto por chave. Path EXATO, pelo mesmo motivo do beacon.
  if (key === "POST /api/integracoes/cadastro") return "public-rate-limited";
  // Retorno do OAuth do Bling. Sem sessão por natureza: é uma navegação vinda do
  // bling.com.br, que não carrega o Bearer do painel. O handler autentica pelo
  // par state + cookie (uso único, 10 min, preso à loja e ao usuário) e confere
  // a membership de novo. Path EXATO, pelo mesmo motivo do beacon.
  if (key === "GET /api/integracoes/bling/retorno") return "public-rate-limited";
  // Retorno do OAuth do Melhor Envio: navegação vinda de melhorenvio.com.br, sem Bearer; o handler
  // autentica pelo par state + cookie e confere a membership de novo.
  if (key === "GET /api/integracoes/melhor-envio/retorno") return "public-rate-limited";
  // Retorno do OAuth do Google Ads: navegação vinda de accounts.google.com, sem Bearer; o handler autentica
  // pelo par state + cookie e confere o papel de novo.
  if (key === "GET /api/integracoes/google-ads/retorno") return "public-rate-limited";
  // Chat do site: as três rotas que a conversa chama de dentro do iframe, na mesma origem. Sem sessão
  // por natureza: quem responde é a visita do site da loja. O handler confere o `Origin`, o token
  // assinado do documento e os tetos por chat, por sessão e por pessoa. Path EXATO e só POST, pelo
  // mesmo motivo do beacon: rota nova em /api/chat/ não nasce aberta.
  if (key === "POST /api/chat/sessao") return "public-rate-limited";
  if (key === "POST /api/chat/passo") return "public-rate-limited";
  if (key === "POST /api/chat/concluir") return "public-rate-limited";

  return pathname.startsWith("/api/") ? "user" : "public";
}

/**
 * Compara o token da engine em tempo constante (L5 da auditoria de 06/08).
 *
 * `===` entre strings faz short-circuit no primeiro byte diferente, então o
 * tempo de resposta denunciava quantos bytes iniciais do ENGINE_TOKEN o
 * atacante já tinha acertado — dava pra recuperar o token byte a byte medindo
 * latência.
 *
 * Mesmo laço XOR do `parseSession` em `lib/auth.ts`, e pelo mesmo motivo: isto
 * roda no middleware (Edge), onde `node:crypto` não existe. NÃO troque pelo
 * `timingSafeEqual` de `lib/evolution/webhook-secret.ts` — aquele módulo só
 * carrega porque o receiver declara `runtime = "nodejs"`; aqui derrubaria o
 * middleware inteiro, e com ele todo o worker.
 *
 * ponytail: o comprimento ainda vaza pela guarda de tamanho; fechar isso
 * exigiria digest via `crypto.subtle`, que é async e tornaria
 * `decideEngineAccess` assíncrona no caminho quente do middleware.
 */
function tokenMatches(token: string, expectedToken: string): boolean {
  // Fail-closed: expectedToken vazio = engine desabilitada, nenhum token casa.
  // Redundante hoje: o `if (token)` do chamador ja garante token nao-vazio, e a
  // guarda de comprimento pega o caso. Mantida de proposito por ser o unico
  // ponto onde o invariante fica escrito em vez de inferido — quem um dia
  // afrouxar `if (token)` para `token !== null` perde o fail-closed sem ela.
  if (expectedToken === "" || token.length !== expectedToken.length) return false;
  let diff = 0;
  for (let i = 0; i < token.length; i++) {
    diff |= token.charCodeAt(i) ^ expectedToken.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Webhook que provou o secret do provedor sai do teto por IP do middleware.
 *
 * O teto é por IP, e a Evolution manda os webhooks de TODAS as lojas de um IP
 * só: os 300/min viravam teto de vazão do produto inteiro, e o 301º evento
 * (entrada de membro, status de conexão) tomava 429 junto com mensagem
 * descartável. O teto existe para barrar flood sem credencial; quem mostra o
 * secret já passaria no handler, que confere de novo com `secretMatches`.
 *
 * Só a Evolution: Zernio e Bling assinam o corpo (HMAC), que o middleware não lê.
 * Mesmo `tokenMatches` do token da engine (Edge, sem `node:crypto`), com o mesmo
 * fail-closed: secret esperado vazio não tira ninguém do teto.
 */
export function webhookSkipsIpLimit(
  pathname: string,
  providedSecret: string | null,
  expectedSecret: string,
): boolean {
  if (pathname !== "/api/webhooks/evolution" || !providedSecret) return false;
  return tokenMatches(providedSecret, expectedSecret);
}

export function decideEngineAccess(
  kind: AccessKind,
  token: string | null,
  expectedToken: string,
): EngineDecision {
  // expectedToken vazio = engine desabilitada: nenhum token é aceito e o
  // request nunca cai no fluxo de usuário carregando um token inválido.
  if (token) {
    return tokenMatches(token, expectedToken) ? "allow-engine" : "reject-401";
  }
  if (kind === "engine-only") return "reject-403";
  return "continue-user";
}
