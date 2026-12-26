import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

/**
 * O painel fala em nome da Girumo, nunca de uma pessoa (pedido do dono, 26/12/2026). Só o que a lojista pode ler: texto de
 * tela e frase pronta. Comentário e nome de função ficam de fora.
 */
const NOME = /\bigor\b/i;

function textosDaTela(arquivo: string, fonte: string): string[] {
  const textos: string[] = [];
  const visitar = (no: ts.Node): void => {
    if (ts.isJsxText(no) || ts.isStringLiteralLike(no) || ts.isTemplateHead(no) || ts.isTemplateMiddleOrTemplateTail(no)) textos.push(no.text);
    ts.forEachChild(no, visitar);
  };
  visitar(ts.createSourceFile(arquivo, fonte, ts.ScriptTarget.Latest, true, arquivo.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return textos;
}

test("o detector acha o nome em texto, atributo e frase com variável, e deixa o comentário passar", () => {
  const achou = (fonte: string) => textosDaTela("x.tsx", fonte).some((t) => NOME.test(t));
  assert.ok(achou("const a = <p>Falar com o Igor</p>;"));
  assert.ok(achou('const a = <a aria-label="Falar com o Igor">x</a>;'));
  assert.ok(achou("const a = `Oi, Igor. Quero o ${b}.`;"));
  assert.ok(achou("const a = `Quero o ${b}, Igor.`;"));
  assert.ok(!achou("/** decisão do Igor */ const a = <p>Falar com a Girumo</p>; // Igor"));
});

test("nenhum texto do painel cita uma pessoa da Girumo", () => {
  // `lib/billing` tem as frases de plano e de cobrança que as rotas devolvem para a tela.
  const pastas = ["src/components/painel", "src/app/painel", "src/lib/billing"];
  const arquivos = pastas.flatMap((pasta) =>
    readdirSync(pasta, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .map((f) => `${pasta}/${f}`));
  assert.ok(arquivos.length > 100, "o teste deixou de achar as telas");
  const citam = arquivos.flatMap((arquivo) =>
    textosDaTela(arquivo, readFileSync(arquivo, "utf8")).filter((t) => NOME.test(t)).map((t) => `${arquivo}: ${t.trim()}`));
  assert.deepEqual(citam, []);
});
