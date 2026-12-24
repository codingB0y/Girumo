import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { porEtiqueta } from "./tracking-scripts";

type Falso = { src?: string; async?: boolean; nonce?: string; dataset: Record<string, string> };

function documentoFalso() {
  const postos: Falso[] = [];
  const doc = {
    createElement: (): Falso => ({ dataset: {} }),
    querySelector: (s: string) => (s === "script[data-girumo]" && postos.find((p) => p.dataset.girumo)) || null,
    head: { appendChild: (s: Falso) => postos.push(s) },
  };
  return { doc: doc as unknown as Document, postos };
}

test("etiqueta: um script só, com a chave da loja e o nonce, por mais que o efeito rode de novo", () => {
  const { doc, postos } = documentoFalso();
  porEtiqueta(doc, "gs_abcdefghij012345", "bm9uY2U=");
  porEtiqueta(doc, "gs_abcdefghij012345", "bm9uY2U=");
  assert.deepEqual(postos, [{ src: "/j/t.js", async: true, nonce: "bm9uY2U=", dataset: { girumo: "gs_abcdefghij012345" } }]);
});

test("etiqueta: sem chave, nenhum script; sem nonce, sem o atributo", () => {
  const { doc, postos } = documentoFalso();
  porEtiqueta(doc, undefined, "bm9uY2U=");
  assert.deepEqual(postos, []);
  porEtiqueta(doc, "gs_abcdefghij012345", null);
  assert.equal("nonce" in postos[0], false);
});

test("a página lê a chave junto com o dono do host, e só passa a prop quando ela existe", () => {
  const pagina = readFileSync(path.join(process.cwd(), "src/app/p/[slug]/page.tsx"), "utf8");
  assert.match(pagina, /Promise\.all\(\[\s*hostServesTenant\([^;]+chaveDaEtiqueta\(page\.tenant_id\),?\s*\]\)/);
  assert.match(pagina, /const daJornada = etiqueta \? \{ etiqueta \} : null;[\s\S]+<TrackingScripts[^>]+\{\.\.\.daJornada\}/);
});
