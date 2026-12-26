import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { ESPERAS_MS } from "./ler-com-repeticao.ts";
import {
  buscarLints,
  CAMINHO_ALLOWLIST,
  diffLints,
  formatarRelatorio,
  lerProjetos,
  normalizarLint,
  type Achado,
  type EntradaAllowlist,
  type Lint,
} from "./check-advisors.ts";

function lint(cacheKey: string, nome = "authenticated_security_definer_function_executable"): Lint {
  return {
    name: nome,
    title: "t",
    level: "WARN",
    detail: `Function \`public.${cacheKey}\` can be executed by the \`authenticated\` role`,
    cacheKey,
    metadata: { name: cacheKey, schema: "public" },
  };
}

const achado = (projeto: string, cacheKey: string): Achado => ({ projeto, lint: lint(cacheKey) });

const tolera = (chave: string): EntradaAllowlist => ({
  lint: chave,
  motivo: "m",
  desde: "2026-08-31",
  prazo: "2026-09-30",
});

test("lerProjetos aceita `rotulo=ref` separado por virgula", () => {
  assert.deepEqual(lerProjetos("dev=abc123,prod=xyz789"), [
    { rotulo: "dev", ref: "abc123" },
    { rotulo: "prod", ref: "xyz789" },
  ]);
  assert.deepEqual(lerProjetos("  dev = abc123 , prod = xyz789  "), [
    { rotulo: "dev", ref: "abc123" },
    { rotulo: "prod", ref: "xyz789" },
  ]);
});

test("lerProjetos trata ausencia como lista vazia, e nao como erro", () => {
  // O gate pula sem credencial em vez de reprovar: CI vermelho por falta de
  // segredo ensina o time a ignorar o gate.
  assert.deepEqual(lerProjetos(undefined), []);
  assert.deepEqual(lerProjetos(""), []);
});

test("lerProjetos reprova formato malformado em vez de adivinhar", () => {
  assert.throws(() => lerProjetos("soRef"), /ADVISOR_PROJECT_REFS malformado/);
  assert.throws(() => lerProjetos("dev=abc,=xyz"), /ADVISOR_PROJECT_REFS malformado/);
});

test("lint fora da allowlist bloqueia; o que esta nela apenas e reportado", () => {
  const resultado = diffLints(
    [achado("prod", "conhecido"), achado("dev", "novo_em_folha")],
    [tolera("conhecido")],
  );

  assert.deepEqual(
    resultado.bloqueantes.map((a) => a.lint.cacheKey),
    ["novo_em_folha"],
  );
  assert.deepEqual(
    resultado.tolerados.map((a) => a.lint.cacheKey),
    ["conhecido"],
  );
});

test("o mesmo lint em bancos diferentes conta como dois achados", () => {
  // Um privilegio sobrando so em dev e exatamente o caso do PR #190: se o gate
  // deduplicasse por cacheKey, o achado de dev sumiria atras do de prod.
  const resultado = diffLints([achado("prod", "x"), achado("dev", "x")], []);
  assert.equal(resultado.bloqueantes.length, 2);
  assert.deepEqual(resultado.bloqueantes.map((a) => a.projeto).sort(), ["dev", "prod"]);
});

test("allowlist cuja falha ja sumiu e sinalizada como ociosa", () => {
  const resultado = diffLints([], [tolera("ja_resolvido")]);
  assert.deepEqual(resultado.allowlistOciosa, ["ja_resolvido"]);
  assert.match(formatarRelatorio(resultado), /Allowlist ociosa/);
});

test("o relatorio imprime a chave exata a colar na allowlist", () => {
  // Sem isso, quem ve o gate vermelho tem que adivinhar o formato do cacheKey.
  const relatorio = formatarRelatorio(diffLints([achado("prod", "chave_exata")], []));
  assert.match(relatorio, /allowlist: "chave_exata"/);
});

test("toda entrada da allowlist tem motivo e prazo", () => {
  // Regra do arquivo: allowlist sem prazo vira cemiterio e o gate para de
  // significar algo. O mesmo contrato do drift-allowlist.json.
  const bruto = JSON.parse(readFileSync(CAMINHO_ALLOWLIST, "utf8")) as {
    entradas: EntradaAllowlist[];
  };

  for (const entrada of bruto.entradas) {
    assert.ok(entrada.lint, "entrada sem `lint` (cacheKey)");
    assert.ok(
      entrada.motivo && entrada.motivo.length > 20,
      `entrada ${entrada.lint} sem motivo explicativo`,
    );
    assert.match(entrada.desde, /^\d{4}-\d{2}-\d{2}$/, `entrada ${entrada.lint} sem \`desde\``);
    assert.match(entrada.prazo, /^\d{4}-\d{2}-\d{2}$/, `entrada ${entrada.lint} sem \`prazo\``);
  }
});

test("normalizarLint aceita a grafia da API (cache_key) e a do CLI (cacheKey)", () => {
  // O bug de 31/08/2026: a allowlist nasceu da saida do CLI (`cacheKey`) e o
  // script le a Management API (`cache_key`). A identidade virava `undefined`,
  // nada casava com a allowlist, e o gate reprovou 12 lints ja tolerados
  // enquanto reportava as 5 entradas como ociosas.
  const base = { name: "n", title: "t", level: "WARN", detail: "d" };

  assert.equal(normalizarLint({ ...base, cache_key: "chave_api" }).cacheKey, "chave_api");
  assert.equal(normalizarLint({ ...base, cacheKey: "chave_cli" }).cacheKey, "chave_cli");
});

test("lint sem identidade reprova alto, em vez de virar `undefined`", () => {
  // Sem chave nenhum lint casa com a allowlist e o gate reprova tudo sem dizer
  // por que. Melhor falhar com a causa do que produzir um relatorio mentiroso.
  assert.throws(
    () => normalizarLint({ name: "n", title: "t", level: "WARN", detail: "d" }),
    /Lint sem identidade/,
  );
});

test("entrada pelo `name` tolera a classe inteira do lint", () => {
  // `rls_enabled_no_policy` vale para toda tabela service-role-only do projeto.
  // Sem isso seriam 10 entradas identicas em 31/08/2026, e uma nova a cada
  // tabela criada — o gate viraria formulario em vez de sinal.
  const porClasse: EntradaAllowlist = {
    lint: "rls_enabled_no_policy",
    motivo: "classe inteira",
    desde: "2026-08-31",
    prazo: "2027-02-28",
  };
  const comNome = (chave: string): Achado => ({
    projeto: "prod",
    lint: { ...lint(chave), name: "rls_enabled_no_policy" },
  });

  const resultado = diffLints([comNome("tabela_a"), comNome("tabela_b")], [porClasse]);
  assert.equal(resultado.bloqueantes.length, 0);
  assert.equal(resultado.tolerados.length, 2);
  assert.deepEqual(resultado.allowlistOciosa, []);
});

test("entrada por classe nao tolera lint de outra classe", () => {
  const resultado = diffLints(
    [{ projeto: "prod", lint: { ...lint("x"), name: "outra_classe" } }],
    [{ lint: "rls_enabled_no_policy", motivo: "m", desde: "2026-08-31", prazo: "2027-02-28" }],
  );
  assert.equal(resultado.bloqueantes.length, 1);
});

/** `fetch` falso que responde a lista na ordem; `null` = a rede caiu. */
function responder(t: test.TestContext, respostas: Array<[number, unknown] | null>) {
  t.mock.method(console, "warn", () => {});
  return t.mock.method(globalThis, "fetch", async () => {
    const proxima = respostas.shift();
    if (proxima === undefined) throw new Error("tentou mais vezes do que devia");
    if (proxima === null) throw new TypeError("fetch failed");
    return new Response(JSON.stringify(proxima[1]), { status: proxima[0] });
  });
}
const SEM_ESPERA = [0, 0, 0];
const LINTS: [number, unknown] = [200, { lints: [{ ...lint("a"), cacheKey: undefined, cache_key: "a" }] }];

test("502, rede que caiu ou 429 tentam de novo, e a resposta boa vale", async (t) => {
  const chamadas = responder(t, [[502, {}], null, [429, {}], LINTS]);
  assert.deepEqual((await buscarLints("ref", "token", SEM_ESPERA)).map((l) => l.cacheKey), ["a"]);
  assert.equal(chamadas.mock.callCount(), 4);
  assert.deepEqual(ESPERAS_MS, [2_000, 5_000, 10_000]);
});

test("502 quatro vezes REPROVA com a mensagem de sempre", async (t) => {
  const chamadas = responder(t, Array.from({ length: 4 }, () => [502, "fora do ar"] as [number, unknown]));
  await assert.rejects(buscarLints("ref", "token", SEM_ESPERA), /^Error: advisors\/security respondeu 502 para o projeto ref: "fora do ar"$/);
  assert.equal(chamadas.mock.callCount(), 4);
});

test("403 e 500 reprovam na hora, sem repetir", async (t) => {
  const chamadas = responder(t, [[403, "nao"], [500, "erro"]]);
  await assert.rejects(buscarLints("ref", "token", SEM_ESPERA), /respondeu 403 .*\nO SUPABASE_ACCESS_TOKEN tem acesso/);
  await assert.rejects(buscarLints("ref", "token", SEM_ESPERA), /respondeu 500/);
  assert.equal(chamadas.mock.callCount(), 2);
});
