import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { TAMANHOS } from "@/components/home/conteudo";
import { PLAN_CATALOG, planShortLabel } from "@/lib/billing/plan-catalog";
import { LP_FAQ } from "./lp-data";
import { PLANOS_DE_ANUNCIO, linkDoPlano } from "./planos";

test("os cartoes das paginas de anuncio sao os tres tamanhos do catalogo", () => {
  assert.deepEqual(
    PLANOS_DE_ANUNCIO.map((p) => [p.letra, p.nome, p.preco]),
    PLAN_CATALOG.map((p) => [p.size, p.name, p.priceCents / 100]),
  );
});

test("o que cada cartao diz e o mesmo texto da pagina principal", () => {
  for (const [i, p] of PLANOS_DE_ANUNCIO.entries()) {
    assert.equal(p.resumo, TAMANHOS[i].resumo);
    assert.equal(p.soma, TAMANHOS[i].soma);
    assert.deepEqual(p.itens, TAMANHOS[i].itens);
  }
});

test("o recomendado e o M, e so o tamanho fechado com a gente fica sem teste", () => {
  assert.deepEqual(PLANOS_DE_ANUNCIO.filter((p) => p.recomendado).map((p) => p.letra), ["m"]);
  assert.deepEqual(
    PLANOS_DE_ANUNCIO.filter((p) => !p.temTeste).map((p) => p.letra),
    PLAN_CATALOG.filter((p) => p.sale === "assisted").map((p) => p.size),
  );
});

test("o botao abre o WhatsApp com o tamanho na mensagem", () => {
  for (const [i, p] of PLANOS_DE_ANUNCIO.entries()) {
    const texto = new URL(linkDoPlano(p)).searchParams.get("text");
    assert.ok(texto?.includes(planShortLabel(PLAN_CATALOG[i])), texto ?? "sem texto");
  }
});

test("nenhum nome de plano antigo sobra nas paginas de anuncio", () => {
  const raiz = path.join(process.cwd(), process.cwd().endsWith("web") ? "" : "apps/web", "src", "components");
  const achados = ["lp-shared", "lp-piloto", "lp-atacado"].flatMap((pasta) =>
    readdirSync(path.join(raiz, pasta))
      .filter((nome) => /\.tsx?$/.test(nome) && !nome.endsWith(".test.ts"))
      .filter((nome) => /Essencial|Growth|Opera[çc][ãa]o\b(?=['"`<.,])|\bPLANS\b/.test(readFileSync(path.join(raiz, pasta, nome), "utf8")))
      .map((nome) => `${pasta}/${nome}`),
  );
  assert.deepEqual(achados, []);
  assert.doesNotMatch(JSON.stringify(LP_FAQ), /Essencial|Growth/);
});

test("as paginas de anuncio nao prometem tudo liberado no teste", () => {
  assert.doesNotMatch(JSON.stringify(LP_FAQ), /tudo liberado/);
});
