import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const SDK_DE_VERDADE = join(SRC, "test/sentry-de-verdade.mjs");
const rodar = promisify(execFile);

/* eslint-disable @typescript-eslint/no-explicit-any */
type Envelope = [Record<string, any>, [Record<string, any>, any][]];

let pasta = "";
before(async () => {
  pasta = mkdtempSync(join(tmpdir(), "sentry-"));
  await build({ entryPoints: [join(SRC, "lib/observability/opcoes-do-sentry.ts")], outfile: join(pasta, "opcoes.cjs"), bundle: true, platform: "node", format: "cjs", logLevel: "error" });
});
after(() => rmSync(pasta, { recursive: true, force: true }));

async function oQueSairia(lado: string, ...resto: string[]): Promise<Envelope[]> {
  const { stdout } = await rodar(process.execPath, [SDK_DE_VERDADE, lado, join(pasta, "opcoes.cjs"), ...resto], { maxBuffer: 64e6, timeout: 60_000, env: { ...process.env, NEXT_PUBLIC_APP_ENV: "teste", NODE_ENV: "production" } });
  return JSON.parse(stdout) as Envelope[];
}

const itens = (envelopes: Envelope[]) => envelopes.flatMap(([, i]) => i);
const relatorios = (envelopes: Envelope[]) => itens(envelopes).filter(([c]) => c.type === "event").map(([, corpo]) => corpo);

/** Todo dado inventado de `sentry-de-verdade.mjs` começa por um destes. */
const DADO = /abacaxi[\w-]*|fulana[\w.]*|98888|203\.0\.113|0001\b|0123456789abcdef0123456789abcdef(?=\/|")/gi;
/**
 * Fora da busca: as linhas de código em volta do erro, que aqui são as do próprio roteiro, com os dados escritos nele; e o id
 * do rastro, que vem no cabeçalho do pedido igual ao código inventado do link.
 */
const FORA = ["pre_context", "context_line", "post_context", "trace_id"];
const oQueSeLe = (envelopes: Envelope[]) => JSON.stringify(envelopes, (campo, valor) => (FORA.includes(campo) ? undefined : valor));

for (const lado of ["node", "edge", "navegador"]) {
  test(`SDK de verdade (${lado}): nenhum dado inventado sai, e o relatório ainda serve`, async () => {
    const envelopes = await oQueSairia(lado);
    assert.deepEqual([...new Set(oQueSeLe(envelopes).match(DADO) ?? [])], []);
    assert.deepEqual([...new Set(itens(envelopes).map(([c]) => c.type))].filter((t) => !["event", "session", "sessions", "client_report"].includes(t)), []);

    const eventos = relatorios(envelopes);
    for (const evento of eventos) {
      assert.equal(evento.sdk.settings.infer_ip, "never", "sem isto o Sentry guarda o IP");
      assert.equal(evento.user, undefined);
      assert.equal(evento.environment, "teste");
    }
    const erro = eventos.find((e) => e.exception?.values.length === 2);
    assert.deepEqual(erro.exception.values.map((v: any) => [v.type, v.value]), [["TypeError", "telefone [Filtrado] recusado"], ["Error", "sem conta para [Filtrado]"]]);
    const quadro = erro.exception.values[1].stacktrace.frames.at(-1);
    assert.match(quadro.filename, /sentry-de-verdade\.mjs$/);
    assert.ok(quadro.lineno > 0 && quadro.colno > 0);
    assert.ok(eventos.some((e) => e.extra?.__serialized__?.code === "23505"));
    assert.ok(eventos.some((e) => JSON.stringify(e).includes("tropeço com [Filtrado]")), "o tropeço do próprio SDK sai, e limpo");

    if (lado === "node") {
      assert.equal(erro.request.method, "POST");
      assert.match(erro.request.url, /^http:\/\/127\.0\.0\.1:\d+\/api\/x$/);
      assert.equal(erro.request.headers["x-tenant-id"], "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b");
      assert.deepEqual(Object.keys(erro.request).sort(), ["headers", "method", "url"]);
      assert.equal(erro.contexts.nextjs.router_path, "/api/x");
      assert.equal(erro.transaction, "POST /api/x");
      const passos = erro.breadcrumbs.filter((p: any) => p.category === "http");
      assert.ok(passos.length >= 2);
      for (const p of passos) assert.deepEqual([p.data["http.method"], p.data.status_code, new URL(p.data.url).pathname], ["GET", 200, "/rest/v1/leads"]);
    }
    if (lado === "navegador") {
      assert.equal(erro.request.url, "https://app.exemplo.test/reset-password");
      assert.deepEqual(erro.request.headers, { "user-agent": "Mozilla/5.0 Chrome/131.0.6778.205" });
    }
  });
}

test("a prova enxerga: sem o filtro, os mesmos dados aparecem", async () => {
  const envelopes = await oQueSairia("node", "sem-filtro");
  const achados = new Set(oQueSeLe(envelopes).match(DADO));
  for (const dado of ["abacaxi-corpo", "abacaxi-busca", "abacaxi-origem", "abacaxi-fetch", "abacaxi-http", "abacaxi-meta", "abacaxi-cidade", "abacaxi-banco", "abacaxi-log", "abacaxi-user", "fulana.erro", "fulana.console", "fulana.tropeco", "98888"]) {
    assert.ok(achados.has(dado), `${dado} devia aparecer: o SDK mudou, e este teste deixou de provar`);
  }
  // O anexo vai em bytes, e por isso se procura pelo tipo.
  const tipos = new Set(itens(envelopes).map(([c]) => c.type));
  for (const tipo of ["attachment", "log", "trace_metric", "transaction", "feedback", "check_in"]) assert.ok(tipos.has(tipo), `${tipo}: ${[...tipos]}`);
});

test("todo init do Sentry usa as mesmas opções", () => {
  const usos = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((arquivo) => /\.[cm]?[jt]sx?$/.test(arquivo) && !/\.test\.|^test\//.test(arquivo))
    .map((arquivo) => ({ arquivo: relative(SRC, join(SRC, arquivo)), codigo: readFileSync(join(SRC, arquivo), "utf8") }))
    .filter(({ codigo }) => /["']@sentry\//.test(codigo));
  assert.deepEqual(usos.map((u) => u.arquivo).sort(), ["app/global-error.tsx", "instrumentation-client.ts", "instrumentation.ts", "lib/observability/opcoes-do-sentry.ts"], "arquivo novo falando com o Sentry: passe pelas opções e entre na lista");
  const inits = usos.flatMap(({ codigo }) => codigo.match(/\binit\(.{0,20}/g) ?? []);
  assert.equal(inits.length, 2);
  for (const init of inits) assert.match(init, /^init\(opcoesDoSentry\(/);
  assert.match(readFileSync(join(SRC, "instrumentation.ts"), "utf8"), /maxIncomingRequestBodySize: "none"/);
});

test("o filtro sobe com o SDK, e não na abertura da página", () => {
  const abertura = readFileSync(join(SRC, "instrumentation-client.ts"), "utf8");
  assert.doesNotMatch(abertura, /^import [^\n]*(?:opcoes-do-sentry|relatorio-limpo|mascara|@sentry)/m);
  assert.doesNotMatch(readFileSync(join(SRC, "lib/observability/sentry-options.ts"), "utf8"), /^import /m);
});
