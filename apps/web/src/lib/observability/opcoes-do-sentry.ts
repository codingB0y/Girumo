/**
 * As opções de todo `Sentry.init` do app: servidor, edge e navegador. Um `init` sem elas reprova em
 * `opcoes-do-sentry.test.ts`.
 *
 * Fica fora de `sentry-options.ts` porque aquele arquivo entra na abertura de toda página, e o filtro só precisa subir junto
 * com o SDK.
 */

import type { init } from "@sentry/nextjs";

import { SEM_IP, limparRelatorio } from "./relatorio-limpo";
import { tracesSampleRate } from "./sentry-options";

type Opcoes = NonNullable<Parameters<typeof init>[0]>;
type Integracao = Extract<NonNullable<Opcoes["integrations"]>, unknown[]>[number];
type Relatorio = Parameters<NonNullable<Opcoes["beforeSend"]>>[0];

type Registro = Record<string, unknown>;

/** Sessão conta quantos acessos quebraram. Vai sem quem é e sem IP. */
function limparSessao(sessao: Registro): Registro {
  const { release, environment } = (sessao.attrs ?? {}) as Registro;
  const limpa: Registro = { attrs: { release, environment } };
  for (const campo of ["sid", "init", "started", "timestamp", "status", "errors", "duration", "abnormal_mechanism"]) {
    if (sessao[campo] !== undefined) limpa[campo] = sessao[campo];
  }
  if (Array.isArray(sessao.aggregates)) {
    limpa.aggregates = sessao.aggregates.map(({ started, errored, exited, crashed }: Registro) => ({ started, errored, exited, crashed }));
  }
  return limpa;
}

/**
 * A porta de saída. `beforeSend` só vê erro, e nem todos: o que o próprio SDK registra quando quebra por dentro não passa por
 * ele. Tudo passa por aqui, e o que não é erro, sessão ou contagem de descarte (transação, log, métrica, anexo, gravação de
 * tela) não sai.
 */
function guardaDaSaida(jaLimpos: WeakSet<object>): Integracao {
  return {
    name: "GuardaDaSaida",
    setup(client) {
      client.on("beforeEnvelope", (envelope) => {
        const solto = envelope as unknown as [Registro, [Registro, unknown][]];
        try {
          // Cabeçalho do rastro de performance: leva nome de rota e não serve para erro.
          delete solto[0].trace;
          solto[1] = solto[1].flatMap(([cabecalho, corpo]): [Registro, unknown][] => {
            if (cabecalho.type === "event") {
              const relatorio = jaLimpos.has(corpo as object) ? (corpo as Registro) : limparRelatorio(corpo);
              relatorio.sdk = { ...(relatorio.sdk as Registro), settings: SEM_IP };
              return [[{ type: "event" }, relatorio]];
            }
            if (cabecalho.type === "session" || cabecalho.type === "sessions") return [[{ type: cabecalho.type }, limparSessao(corpo as Registro)]];
            return cabecalho.type === "client_report" ? [[cabecalho, corpo]] : [];
          });
        } catch {
          solto[1] = [];
        }
      });
    },
  };
}

export function opcoesDoSentry(dsn: string, integracoes: Integracao[] = []): Opcoes {
  const jaLimpos = new WeakSet<object>();
  return {
    dsn,
    environment: process.env.NEXT_PUBLIC_APP_ENV ?? process.env.NODE_ENV,
    tracesSampleRate: tracesSampleRate(),
    // Desligados por decisão, e não por herança do padrão do SDK: log e métrica nascem ligados nesta versão.
    sendDefaultPii: false,
    enableLogs: false,
    enableMetrics: false,
    beforeSend: (evento) => {
      const limpo = limparRelatorio(evento);
      jaLimpos.add(limpo);
      return limpo as unknown as Relatorio;
    },
    integrations: [...integracoes, guardaDaSaida(jaLimpos)],
  };
}
