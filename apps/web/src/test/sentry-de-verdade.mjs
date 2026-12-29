/**
 * O SDK do Sentry de verdade, com o envio trocado por memória: escreve no stdout tudo o que sairia. Nada vai para a rede.
 *
 * Roda em `node` puro, num processo próprio, porque o `@sentry/nextjs` não carrega sob `tsx` e se instala no processo inteiro.
 * Quem chama é `opcoes-do-sentry.test.ts`.
 *
 *   node sentry-de-verdade.mjs <node|edge|navegador> <opcoes-do-sentry empacotado> [sem-filtro]
 */
import http from "node:http";
import { createRequire } from "node:module";

const [, , lado, opcoes, semFiltro] = process.argv;
const require = createRequire(import.meta.url);
const pasta = { node: "server", edge: "edge", navegador: "client" }[lado];

if (lado === "navegador") {
  const alvo = new EventTarget();
  const location = { href: "https://app.exemplo.test/reset-password?email=abacaxi-busca#token_hash=abacaxi-sessao", pathname: "/reset-password" };
  Object.assign(globalThis, {
    __SENTRY_TRACING__: false, // o que `excludeTracing` faz no build
    addEventListener: alvo.addEventListener.bind(alvo),
    removeEventListener: alvo.removeEventListener.bind(alvo),
    document: Object.assign(new EventTarget(), { referrer: "https://x.test/?q=abacaxi-origem", visibilityState: "visible", location }),
    location,
  });
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Mozilla/5.0 Chrome/131.0.6778.205", language: "pt-BR" }, configurable: true });
}

const Sentry = require(require.resolve("@sentry/nextjs").replace(/build\/cjs\/.*$/, `build/cjs/${pasta}/index.js`));
const { opcoesDoSentry } = require(opcoes);

const DSN = "https://publica@o1.ingest.sentry.io/1";
const saiu = [];
const integracoes = lado === "node" ? [Sentry.httpIntegration({ disableIncomingRequestSpans: true, maxIncomingRequestBodySize: "none" })] : [];
Sentry.init({
  ...(semFiltro ? { dsn: DSN } : opcoesDoSentry(DSN, integracoes)),
  release: "teste",
  transport: () => ({ send: async (envelope) => (saiu.push(JSON.parse(JSON.stringify(envelope))), {}), flush: async () => true }),
});

const comCausa = () => new Error("sem conta para fulana.erro@exemplo.com.br", { cause: new TypeError("telefone +55 11 98888-0001 recusado") });
const doBanco = { code: "23505", message: "duplicate key value", details: "Key (email)=(abacaxi-banco) already exists.", hint: null, cliente: "abacaxi-campo" };

Sentry.setUser({ id: "abacaxi-id", email: "abacaxi-user", ip_address: "203.0.113.7" });
Sentry.setTag("quem", "fulana.tag@exemplo.com.br");
Sentry.setExtra("pedido", { itens: ["abacaxi-lista"] });
Sentry.setContext("inventado", { a: "abacaxi-contexto" });
Sentry.getCurrentScope().addAttachment({ filename: "a.txt", data: "abacaxi-anexo" });

if (lado === "node") {
  const banco = http.createServer((_req, res) => res.end("ok")).listen(0, "127.0.0.1");
  await new Promise((r) => banco.once("listening", r));
  const urlDoBanco = `http://127.0.0.1:${banco.address().port}/rest/v1/leads`;

  const app = http.createServer(async (req, res) => {
    // Por evento, como o Next lê: é nele que o SDK se pendura para guardar o corpo.
    await new Promise((r) => req.on("data", () => {}).on("end", r));
    await fetch(`${urlDoBanco}?email=eq.abacaxi-fetch`).then((r) => r.text());
    await new Promise((r) => http.get(`${urlDoBanco}?phone=eq.abacaxi-http`, (volta) => volta.resume().on("end", r)));
    console.error("falhou para fulana.console@exemplo.com.br", { nome: "Abacaxi-console" });
    const erro = req.url.startsWith("/api/objeto") ? doBanco : comCausa();
    Sentry.captureRequestError(erro, { path: req.url, method: req.method, headers: req.headers }, { routerKind: "App Router", routePath: "/api/x", routeType: "route" });
    res.end();
  });
  await new Promise((r) => app.listen(0, "127.0.0.1", r));
  for (const caminho of ["/api/x?email=abacaxi-busca", "/api/objeto?email=abacaxi-busca", "/rastreio/loja/0123456789abcdef0123456789abcdef"]) {
    await fetch(`http://127.0.0.1:${app.address().port}${caminho}`, {
      method: "POST",
      body: JSON.stringify({ senha: "abacaxi-corpo" }),
      headers: {
        "content-type": "application/json", cookie: "s=abacaxi-cookie", authorization: "Bearer abacaxi-auth", referer: "https://x.test/?q=abacaxi-origem",
        "x-tenant-id": "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b", "x-hub-signature-256": "abacaxi-meta", "x-yampi-hmac-sha256": "abacaxi-yampi",
        "x-vercel-proxy-signature": "abacaxi-vercel", "x-vercel-ip-city": "abacaxi-cidade", "x-vercel-ip-latitude": "abacaxi-lat", "x-forwarded-for": "203.0.113.7",
        baggage: "sentry-trace_id=0123456789abcdef0123456789abcdef,sentry-transaction=abacaxi-bagagem", "sentry-trace": "0123456789abcdef0123456789abcdef-0123456789abcdef-1",
      },
    });
  }
  app.close();
  banco.close();
} else {
  Sentry.addBreadcrumb({ category: "fetch", data: { method: "GET", url: "/api/x?email=abacaxi-fetch", status_code: 500 } });
  Sentry.addBreadcrumb({ category: "console", message: "falhou para fulana.console@exemplo.com.br", data: { arguments: ["abacaxi-console"] } });
  Sentry.captureException(comCausa());
  Sentry.captureException(doBanco);
}

// As outras saídas do SDK, que `beforeSend` não vê.
Sentry.logger?.info("abacaxi-log");
Sentry.metrics?.count("abacaxi-metrica", 1);
Sentry.captureEvent({ type: "transaction", transaction: "abacaxi-transacao", start_timestamp: 1, timestamp: 2, contexts: { trace: { trace_id: "0123456789abcdef0123456789abcdef", span_id: "0123456789abcdef" } }, spans: [] });
Sentry.captureFeedback?.({ message: "abacaxi-recado", email: "abacaxi-recado" });
Sentry.captureCheckIn?.({ monitorSlug: "abacaxi-cron", status: "ok" });
Sentry.captureMessage("aviso para fulana.aviso@exemplo.com.br");
// O SDK registra o próprio tropeço num relatório que pula o `beforeSend`.
Sentry.getClient().addEventProcessor((evento) => {
  if (evento.message === "tropeço") throw new Error("tropeço com fulana.tropeco@exemplo.com.br");
  return evento;
});
Sentry.captureMessage("tropeço");

await Sentry.flush(2000);
process.stdout.write(JSON.stringify(saiu), () => process.exit(0));
