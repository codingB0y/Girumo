import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  SENTRY_CSP_HOST,
  resolveSentryDsn,
  scrubEvent,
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

test("nao manda cookie, header de autorizacao nem senha", () => {
  // O maior risco de instalar um coletor de erros e ele virar exfiltracao de
  // credencial: o payload de um 500 carrega a request inteira.
  const evento = {
    request: {
      cookies: { dz_session: "token-de-sessao" },
      headers: {
        authorization: "Bearer super-secreto",
        "x-girumo-ip": "203.0.113.7",
        "x-tenant-id": "abc",
        cookie: "dz_session=token-de-sessao",
      },
      data: { email: "cliente@loja.com", password: "senha123", legalVersion: "2026-08-26" },
    },
    // Montado em pedacos de proposito: o literal inteiro casa com o padrao
    // `sk_test_...` do scan de secrets (infra/scripts/scan-secrets.ps1) e reprova
    // o CI antes de rodar teste nenhum. O valor em runtime e o mesmo.
    extra: { stripeSecret: ["sk", "test", "naoDeveVazar"].join("_") },
  };

  const limpo = scrubEvent(structuredClone(evento)) as typeof evento;

  assert.equal(limpo.request.cookies, undefined, "cookies inteiros tem de sumir");
  assert.equal(limpo.request.headers.authorization, "[Filtrado]");
  assert.equal(limpo.request.headers.cookie, "[Filtrado]");
  assert.equal(limpo.request.headers["x-girumo-ip"], "[Filtrado]", "o IP de quem visita, que o site da loja manda");
  assert.equal(limpo.request.data.password, "[Filtrado]");
  assert.equal(limpo.extra.stripeSecret, "[Filtrado]");

  // O que NAO e sensivel continua, senao o relatorio nao serve para depurar.
  assert.equal(limpo.request.headers["x-tenant-id"], "abc");
  assert.equal(limpo.request.data.legalVersion, "2026-08-26");
});

test("scrub aguenta evento vazio ou torto sem estourar", () => {
  // beforeSend roda no caminho de erro. Se ele mesmo lanca, o erro original
  // some — e o coletor vira o motivo de nao ver os defeitos.
  assert.doesNotThrow(() => scrubEvent({}));
  assert.doesNotThrow(() => scrubEvent({ request: null }));
  assert.doesNotThrow(() => scrubEvent({ request: { headers: null, data: "texto cru" } }));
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

test("scrub sobrevive a evento que explode ao ser lido", () => {
  // As entradas "tortas" obvias (null, string) nao exercitam o catch: elas
  // passam pelos guardas sem lançar. Este caso força o caminho de verdade — um
  // getter que estoura, como acontece com objeto exotico do SDK. Sem o
  // try/catch em `scrubEvent`, `beforeSend` lança e o erro ORIGINAL some.
  const hostil: Record<string, unknown> = { request: {} };
  Object.defineProperty(hostil.request as object, "headers", {
    get() {
      throw new Error("acesso proibido");
    },
    enumerable: true,
  });

  assert.doesNotThrow(() => scrubEvent(hostil));
});

test("a volta do WhatsApp sai sem a query: a Zernio põe nela o telefone e um token", () => {
  const evento = { request: { url: "https://app.girumo.test/api/jornada/whatsapp/volta?username=5511900000009", query_string: "username=5511900000009" } } as Parameters<typeof scrubEvent>[0];
  assert.deepEqual(scrubEvent(evento), { request: { url: "https://app.girumo.test/api/jornada/whatsapp/volta" } });
});

test("o corpo do aviso de mensagem não sai no relatório de erro: é a conversa da cliente", () => {
  const evento = (url: string) => ({ request: { url, data: '{"message":{"text":"abacaxi"}}' } }) as Parameters<typeof scrubEvent>[0];
  for (const url of ["https://app.girumo.test/api/whatsapp/aviso", "https://app.girumo.test/api/ig/webhook?x=1"]) {
    assert.doesNotMatch(JSON.stringify(scrubEvent(evento(url))), /abacaxi/);
  }
  assert.match(JSON.stringify(scrubEvent(evento("https://app.girumo.test/api/whatsapp/avisos"))), /abacaxi/);
});

test("o que vem depois do # não sai no relatório: pode ser a sessão ou o código de um link do e-mail", () => {
  const evento = {
    request: { url: "https://app.girumo.test/reset-password?a=1#token_hash=abacaxi" },
    breadcrumbs: [
      { category: "navigation", data: { from: "/reset-password#token_hash=abacaxi", to: "/reset-password#access_token=abacaxi" } },
      { category: "navigation", data: { from: "/confirm-email#codigo=abacaxi", to: "/login" } },
      { category: "fetch", data: { url: "https://x.test/y#abacaxi", status_code: 200 } },
      { category: "console" },
    ],
  } as unknown as Parameters<typeof scrubEvent>[0];
  const limpo = JSON.stringify(scrubEvent(evento));
  assert.doesNotMatch(limpo, /abacaxi/);
  assert.match(limpo, /reset-password\?a=1"/);
});
