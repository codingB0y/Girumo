import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

/**
 * Gate: o checkout só vende o plano mensal, então nem o site, nem os Termos, nem
 * o painel da loja podem anunciar preço anual. Quando houver cobrança anual de
 * verdade, este teste sai junto.
 *
 * Fora daqui de propósito: o admin (liberar acesso por um ano não é venda) e
 * `components/lp-cartaz`, que só recebe os planos de `lp-shared`.
 */

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const PUBLICO = [
  "app/page.tsx",
  "app/termos",
  "app/home-v2",
  "app/page2",
  "app/lp",
  "app/lp2",
  "app/lp3",
  "app/automatico",
  "app/44eBras",
  "components/home-vitrine",
  "components/home-shared",
  "components/home-produto",
  "components/lp-shared",
  "components/lp",
  "components/lp-atacado",
  "components/lp-piloto",
  "components/lp2",
  "components/lp3",
  "components/landing",
];
const PAINEL = ["app/painel", "components/painel"];

/** "anual", "anuais", "annual", também dentro de identificador; "manual" não conta. */
const ANUAL = /(?<!m)anua(l|i)|annual/i;
/** Preço ou economia contados por ano, sem a palavra "anual". */
const POR_ANO = /\b(no|por|ao) ano\b|\/ano\b|meses grátis/i;

/** "por ano" que não é preço de plano: a história da loja e a calculadora de venda perdida. */
const NAO_E_PRECO = [/Duas vezes por ano/g, /\{money\(monthlyLoss \* 12\)\} por ano/g];

function arquivos(relativo: string): string[] {
  const absoluto = path.join(SRC, relativo);
  if (!statSync(absoluto).isDirectory()) return [relativo];
  return readdirSync(absoluto).flatMap((nome) => arquivos(`${relativo}/${nome}`));
}

function achados(raizes: readonly string[], padroes: readonly RegExp[]): string[] {
  return raizes
    .flatMap(arquivos)
    .filter((arquivo) => /\.(tsx?|css)$/.test(arquivo))
    .flatMap((arquivo) =>
      NAO_E_PRECO.reduce((texto, trecho) => texto.replace(trecho, ""), readFileSync(path.join(SRC, arquivo), "utf8"))
        .split("\n")
        .flatMap((linha, i) =>
          padroes.some((padrao) => padrao.test(linha)) ? [`${arquivo}:${i + 1}: ${linha.trim()}`] : [],
        ),
    );
}

test("o padrao pega preco anual e deixa passar 'manual'", () => {
  for (const texto of ["Plano Anual", "planos anuais", "annualPrice", "economiaAnual(p)"]) assert.match(texto, ANUAL);
  assert.doesNotMatch("trabalho manual, ManualCostCalculator", ANUAL);
  for (const texto of ["R$ 840 por ano", "R$ 2.970 no ano", "cobrados 1x ao ano", "2 meses grátis"]) {
    assert.match(texto, POR_ANO);
  }
});

test("as paginas publicas e os Termos nao anunciam preco anual", () => {
  assert.deepEqual(achados(PUBLICO, [ANUAL, POR_ANO]), []);
});

test("o painel da loja nao anuncia plano anual", () => {
  assert.deepEqual(achados(PAINEL, [ANUAL]), []);
});
