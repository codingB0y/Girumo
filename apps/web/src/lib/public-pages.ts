/**
 * Páginas (não-API) que abrem sem sessão.
 *
 * Existe como módulo próprio para ser testável: o middleware não roda sob
 * `tsx --test`, então enquanto a lista morava lá dentro a única checagem
 * possível era casar string do arquivo-fonte — que passa mesmo com a rota
 * quebrada, desde que o texto exista.
 *
 * O defeito que isto previne: `/termos` e `/privacidade` responderam 307 para o
 * login até 26/08 porque não estavam nesta lista. Documento legal que só abre
 * para quem já tem conta não cumpre a função — ele existe justamente para quem
 * ainda está decidindo criar uma, e para o robô de verificação do Stripe.
 *
 * Rotas de autenticação (`/login`, `/signup`, …) NÃO entram aqui: elas já saem
 * antes, pelo `matcher` do middleware.
 *
 * `/automatico` e `/44eBras` são as landings de anúncio: `index: false`, mas
 * quem chega por elas nunca teve conta — fora da lista, o clique pago morre num
 * 307 para o login.
 *
 * `/lp2` é a segunda página de venda, desenhada como encarte de atacado (26/12/2026): `index: false`, pelo mesmo motivo.
 * `/lp3` é a "Experimente", em que a visitante simula um post antes de ler (26/12/2026): `index: false` também.
 *
 * `/integracoes/bling` é o manual do app da Girumo no Bling (19/10/2026): o revisor da homologação do Bling e quem
 * acha o app na Central de Extensões abrem sem conta.
 */
export const PUBLIC_PAGES: readonly string[] = [
  "/",
  "/lp2",
  "/lp3",
  "/termos",
  "/privacidade",
  "/automatico",
  "/44eBras",
  "/integracoes/bling",
];

/** Páginas legais — usadas também pelo rodapé e pelo aceite no cadastro. */
export const LEGAL_PAGES = {
  terms: "/termos",
  privacy: "/privacidade",
} as const;

/**
 * Documento do chat do site (`/chat/<id>`, plano chat-do-site PR 4): abre sem sessão, dentro de um
 * iframe no site do cliente. É a única família desta lista, e casa por formato: um segmento só
 * depois de `/chat/`. `/chat` puro e `/chat/a/b` continuam no gate. Se o id existe, quem decide é o
 * handler (`lib/chat/rota-publica.ts`), que responde 404.
 */
const DOCUMENTO_DO_CHAT = /^\/chat\/[^/]+$/;

/**
 * Casa por caminho exato, não por prefixo.
 *
 * Prefixo abriria `/termos-secretos` e qualquer rota futura que comece igual —
 * numa lista de bypass de autenticação isso é a diferença entre liberar duas
 * páginas e liberar uma família inteira delas por acidente.
 */
export function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGES.includes(pathname) || DOCUMENTO_DO_CHAT.test(pathname);
}

/**
 * "/Autom%C3%A1tico" → "/automatico": decodifica, tira acento e caixa. `null`
 * quando a %-sequência é inválida — decodeURIComponent lançaria no middleware.
 */
function semCaixaNemAcento(caminho: string): string | null {
  let decodificado: string;
  try {
    decodificado = decodeURIComponent(caminho);
  } catch {
    return null;
  }
  return decodificado.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Grafia certa de uma página pública digitada com outra caixa ou com acento,
 * ou `null`.
 *
 * O caso que motivou: `/44eBras` tem maiúscula no meio, e quem digita tudo
 * minúsculo (`/44ebras`) não casa com `isPublicPage` — que é exato de propósito
 * — e cairia no 307 para o login. Com acento (`/automático`, `/44eBrás`) é o
 * mesmo problema. O middleware usa este retorno para um 308 até a grafia certa,
 * antes do gate.
 *
 * Por que no middleware e NÃO em `redirects()` do next.config: os redirects do
 * Next casam o `source` SEM diferenciar maiúscula (path-to-regexp com
 * `sensitive: false`, a não ser ligando `experimental.caseSensitiveRoutes` para
 * o app inteiro). Uma regra `/44ebras → /44eBras` casaria também o próprio
 * `/44eBras` e redirecionaria para ele mesmo, em loop. Aqui a grafia certa
 * devolve `null`, e é isso que fecha o loop.
 *
 * O destino sai sempre de PUBLIC_PAGES, nunca do que foi digitado: não vira
 * redirect aberto, e rota fora da lista continua indo para o gate.
 */
export function publicPageCaseAlias(pathname: string): string | null {
  if (isPublicPage(pathname)) return null;
  const digitado = semCaixaNemAcento(pathname);
  if (digitado === null) return null;
  return PUBLIC_PAGES.find((pagina) => semCaixaNemAcento(pagina) === digitado) ?? null;
}

/**
 * Telas de autenticação — abrem sem sessão, mas por outro caminho.
 *
 * NÃO passam por `isPublicPage`: elas já saem antes, pelo `matcher` do
 * middleware. Esta lista existe para o lado do BROWSER, que não vê o
 * middleware e precisa saber, sozinho, que está numa tela sem sessão.
 *
 * O que isto habilita: não carregar o SDK do Sentry aqui. Medido em produção
 * em 29/08, visita fria em Slow 4G na tela de login — 468 KB de JavaScript, dos
 * quais 187 KB (41%) eram o SDK, e o maior pedaço dele era o ÚLTIMO recurso a
 * terminar, aos 6036 ms. Ou seja: o coletor de erros definia o tempo de carga
 * da tela. Antes de hidratar, o formulário está visível e inerte — o lojista
 * clica em "Entrar" e nada acontece.
 *
 * A troca é deliberada e estreita: o SDK existe para pegar tela branca e erro
 * de hidratação no PAINEL, onde o lojista passa o dia. Uma tela de dois campos
 * não justifica 187 KB. Ao navegar daqui para qualquer rota com sessão, o SDK
 * carrega — quem faz isso é `onRouterTransitionStart`.
 */
export const AUTH_PAGES: readonly string[] = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/confirm-email",
  "/accept-invite",
  "/auth/callback",
];

/**
 * Casa por caminho exato, pelo mesmo motivo de `isPublicPage`: prefixo pegaria
 * uma família inteira de rotas por acidente. Aqui o custo do erro é telemetria
 * silenciosamente desligada numa rota que deveria ter — defeito que só aparece
 * quando alguém procura o erro e não acha.
 */
export function isAuthPage(pathname: string): boolean {
  return AUTH_PAGES.includes(pathname);
}

/**
 * Página de visitante: quem abre ainda não tem sessão. São as telas de acesso, as páginas públicas daqui e a de captação da
 * loja (`/p/<slug>`), que recebe o clique do anúncio dela.
 *
 * Também é pergunta do BROWSER: nelas não sobe o que é do painel, como o coletor de erros e a barra de quem entrou pelo
 * admin. Medido em produção em 26/12/2026, na página principal pelo celular: 324 KB de script, 168 deles do coletor.
 */
export function isVisitorPage(pathname: string): boolean {
  return isAuthPage(pathname) || isPublicPage(pathname) || pathname.startsWith("/p/");
}
