import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  SENTRY_CSP_HOST,
  resolveSentryDsn,
  tracesSampleRate,
} from "./sentry-options";

test("sem DSN o Sentry fica desligado — nao quebra build nem runtime", () => {
  // O DSN so existe depois que alguem cria o projeto no Sentry. Ate la, e
  // sempre em dev, tudo tem de rodar igual. Um SDK que exige config para o app
  // subir transforma observabilidade em ponto unico de falha.
  assert.equal(resolveSentryDsn({}), null);
  assert.equal(resolveSentryDsn({ NEXT_PUBLIC_SENTRY_DSN: "" }), null);
  assert.equal(resolveSentryDsn({ NEXT_PUBLIC_SENTRY_DSN: "   " }), null);
});

test("le o DSN publico e aceita o do servidor como alternativa", () => {
  assert.equal(
    resolveSentryDsn({ NEXT_PUBLIC_SENTRY_DSN: "https://k@o1.ingest.sentry.io/2" }),
    "https://k@o1.ingest.sentry.io/2",
  );
  assert.equal(
    resolveSentryDsn({ SENTRY_DSN: "https://k@o1.ingest.sentry.io/3" }),
    "https://k@o1.ingest.sentry.io/3",
  );
});

test("tracing fica desligado, e o bundle concorda com a configuracao", () => {
  // Duas metades da MESMA decisao, e é por isso que este teste cobre as duas:
  // `tracesSampleRate` diz ao SDK para nao amostrar, e `excludeTracing` tira o
  // codigo de tracing do bundle em tempo de build. Testar so uma deixa o
  // mutante vivo — subir a taxa aqui sem tocar no next.config pede ao SDK um
  // recurso que nao foi empacotado, e a falha aparece la na frente, quando
  // alguem procura o dado e nao acha.
  assert.equal(tracesSampleRate(), 0);

  const nextConfig = readFileSync(new URL("../../../next.config.ts", import.meta.url), "utf8");
  assert.match(nextConfig, /excludeTracing:\s*true/);
});

test("com o Sentry ligado, cada etapa do build sai no próprio processo e o Node tem memória para ela", async () => {
  // O Sentry põe um `webpack` na configuração, e só por isso o Next juntaria servidor, edge e navegador num processo: o
  // build de produção parou de terminar assim em 27/12/2026. O CI não vê, porque lá não há DSN e a máquina é maior.
  const antes = process.env.NEXT_PUBLIC_SENTRY_DSN;
  process.env.NEXT_PUBLIC_SENTRY_DSN = "https://publica@o1.ingest.sentry.io/1";
  try {
    const { default: config } = await import("../../../next.config");
    assert.equal(typeof config.webpack, "function", "o envelope do Sentry entrou");
    assert.equal(config.experimental?.webpackBuildWorker, true);
  } finally {
    if (antes === undefined) delete process.env.NEXT_PUBLIC_SENTRY_DSN;
    else process.env.NEXT_PUBLIC_SENTRY_DSN = antes;
  }

  // Só separar não basta: a etapa do servidor passa do limite que o Node se dá numa máquina de 8 GB (2 GB) e cabe em 3 GB.
  const { buildCommand } = JSON.parse(readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8")) as { buildCommand: string };
  const limite = /^NODE_OPTIONS=--max-old-space-size=(\d+) npm run build$/.exec(buildCommand)?.[1];
  assert.ok(Number(limite) >= 3072, buildCommand);
});

test("o host do CSP e o mesmo constante que as politicas usam", () => {
  // Se o connect-src nao cobrir o Sentry, o SDK do browser falha em silencio:
  // o erro acontece, o relatorio nunca sai, e ninguem descobre.
  assert.match(SENTRY_CSP_HOST, /sentry\.io/);
});
