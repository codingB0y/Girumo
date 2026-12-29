/**
 * Opções compartilhadas do Sentry — a parte que dá para testar.
 *
 * O SDK em si só é inicializado em `instrumentation.ts` (servidor e edge) e
 * `instrumentation-client.ts` (browser). O que mora aqui é a decisão de LIGAR:
 * um SDK que exige configuração derruba o app inteiro. O que pode sair num
 * relatório está em `relatorio-limpo.ts`, e as opções do `init` em
 * `opcoes-do-sentry.ts`.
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
