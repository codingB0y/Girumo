/**
 * Opções compartilhadas do Sentry — a parte que dá para testar.
 *
 * O SDK em si só é inicializado em `instrumentation.ts` (servidor e edge) e
 * `instrumentation-client.ts` (browser). O que mora aqui é a decisão de LIGAR e
 * a higiene do que sai daqui para fora, porque essas duas coisas erradas custam
 * caro e são invisíveis: um SDK que exige configuração derruba o app inteiro, e
 * um payload sem filtro transforma o coletor de erros em exfiltração de
 * credencial — o relatório de um 500 carrega a request inteira, com cookie de
 * sessão e header de autorização.
 */

/**
 * Host liberado no `connect-src` das políticas de CSP.
 *
 * Constante compartilhada de propósito: se o CSP não cobrir o Sentry, o SDK do
 * browser falha EM SILÊNCIO — o erro acontece, o relatório nunca sai, e a
 * ausência de alerta é lida como "não há erros". Curinga em `*.sentry.io` para
 * cobrir a região de ingest que a conta usar (`us`, `de`, …) sem exigir que
 * quem cria o projeto lá saiba disso.
 */
export const SENTRY_CSP_HOST = "https://*.sentry.io";

/** Campos que nunca podem sair da nossa infraestrutura. */
const CHAVES_SENSIVEIS =
  /^(authorization|x-girumo-ip|cookie|set-cookie|x-engine-token|password|senha|token|secret|apikey|api_key|access_token|refresh_token|.*secret.*|.*token.*)$/i;

/**
 * Endereços cujo corpo é a conversa de uma cliente. O SDK guarda o começo do corpo de toda request no relatório de erro, e
 * o texto não tem chave com nome de segredo para o filtro achar: aqui o corpo sai inteiro.
 */
const CORPO_E_CONVERSA = /\/api\/(whatsapp\/aviso|ig\/webhook)(?:[/?#]|$)/;

/** A Zernio põe o telefone da loja e um token na query da volta da conexão. */
const QUERY_COM_DADO = /\/api\/jornada\/whatsapp\/volta\?/;

const FILTRADO = "[Filtrado]";

type Registro = Record<string, unknown>;

function ehRegistro(valor: unknown): valor is Registro {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

/**
 * DSN do Sentry, ou `null` quando não configurado.
 *
 * `NEXT_PUBLIC_` primeiro porque o DSN é público por natureza — ele vai no
 * bundle do browser de qualquer jeito. `SENTRY_DSN` é aceito como alternativa
 * para quem configurar só o lado servidor.
 */
export function resolveSentryDsn(env: Record<string, string | undefined>): string | null {
  const bruto = env.NEXT_PUBLIC_SENTRY_DSN ?? env.SENTRY_DSN ?? "";
  const dsn = bruto.trim();
  return dsn === "" ? null : dsn;
}

/**
 * Taxa de amostragem de performance: desligada, em todo ambiente.
 *
 * O plano free do Sentry dá 5k eventos/mês, e quando a cota acaba os ERROS
 * param de chegar — que é justamente o que este trabalho veio resolver. A
 * 10% o tracing disputava essa cota com a única coisa que precisamos ver.
 *
 * O peso decidiu o resto. Medido em produção em 27/08, na tela de login: o
 * SDK entregava 194 KB, metade de todo o JavaScript da página, e o módulo de
 * tracing é a maior fatia disso. Pagar meio bundle por gráfico de performance
 * que ninguém abriu, num app cuja telemetria existe para capturar erro, é
 * troca ruim.
 *
 * PARA RELIGAR É PRECISO MEXER EM DOIS LUGARES, não neste sozinho: o
 * `excludeTracing` de `bundleSizeOptimizations` (next.config.ts) remove o
 * código de tracing do bundle em tempo de build. Subir a taxa aqui sem tirar
 * de lá pede ao SDK um recurso que não foi empacotado — configuração que
 * mente, do tipo que só aparece quando alguém vai procurar o dado e não acha.
 */
export function tracesSampleRate(): number {
  return 0;
}

/**
 * Remove segredo do evento antes de ele sair.
 *
 * Nunca lança: roda dentro de `beforeSend`, no caminho de erro. Se este código
 * estourar, o erro original some — e o coletor vira o motivo de não enxergar os
 * defeitos.
 */
export function scrubEvent<T>(evento: T): T {
  try {
    const raiz = evento as unknown;
    if (!ehRegistro(raiz)) return evento;

    const request = raiz.request;
    if (ehRegistro(request)) {
      // Cookies vão inteiros: não há cookie nosso que ajude a depurar, e o de
      // sessão dá acesso à conta de quem sofreu o erro.
      delete request.cookies;
      tirarFragmento(request, "url");
      if (typeof request.url === "string" && CORPO_E_CONVERSA.test(request.url)) delete request.data;
      if (typeof request.url === "string" && QUERY_COM_DADO.test(request.url)) request.url = request.url.split("?")[0];
      if (typeof request.url === "string" && request.url.endsWith("/api/jornada/whatsapp/volta")) delete request.query_string;
      filtrarRegistro(request.headers);
      filtrarRegistro(request.data);
    }

    if (Array.isArray(raiz.breadcrumbs)) {
      for (const passo of raiz.breadcrumbs) {
        if (ehRegistro(passo) && ehRegistro(passo.data)) for (const campo of ["url", "from", "to"]) tirarFragmento(passo.data, campo);
      }
    }

    filtrarRegistro(raiz.extra);
    filtrarRegistro(raiz.contexts);

    return evento;
  } catch {
    return evento;
  }
}

/** O que vem depois do `#` pode ser a sessão ou o código de um link do e-mail, e nada nosso depende dele para depurar. */
function tirarFragmento(alvo: Registro, campo: string): void {
  const valor = alvo[campo];
  if (typeof valor === "string") alvo[campo] = valor.split("#")[0];
}

/** Substitui in-place os valores de chave sensível. Ignora o que não for objeto. */
function filtrarRegistro(alvo: unknown): void {
  if (!ehRegistro(alvo)) return;
  for (const [chave, valor] of Object.entries(alvo)) {
    if (CHAVES_SENSIVEIS.test(chave)) {
      alvo[chave] = FILTRADO;
      continue;
    }
    if (ehRegistro(valor)) filtrarRegistro(valor);
  }
}
