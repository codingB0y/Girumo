import assert from "node:assert/strict";
import test from "node:test";

import { lerObjetos, planejar, resumo } from "./copiar-midias-r2.ts";

const LOJA = "11111111-1111-4111-8111-111111111111";
const A = `${LOJA}/media/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.mp4`;
const B = `${LOJA}/media/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg`;
const C = `${LOJA}/media/cccccccc-cccc-4ccc-8ccc-cccccccccccc.png`;

test("lerObjetos aceita só caminho de mídia com tamanho conhecido", () => {
  const { objetos, ignorados } = lerObjetos([
    { name: A, tamanho: "1048576" },
    { name: `${LOJA}/.emptyFolderPlaceholder`, tamanho: "0" },
    { name: `${LOJA}/media/../x.mp4`, tamanho: "1" },
    { name: B, tamanho: "-1" },
  ]);
  assert.deepEqual(objetos, [{ name: A, tamanho: 1048576 }]);
  assert.equal(ignorados, 3);
});

test("planejar: igual = copiado, ausente = falta, outro tamanho = não mexe", () => {
  const objetos = [
    { name: A, tamanho: 10 },
    { name: B, tamanho: 20 },
    { name: C, tamanho: 30 },
  ];
  const p = planejar(objetos, new Map([[A, 10], [B, null], [C, 31]]));
  assert.deepEqual(p.copiados.map((o) => o.name), [A]);
  assert.deepEqual(p.faltam.map((o) => o.name), [B]);
  assert.deepEqual(p.divergentes.map((o) => o.name), [C]);
});

test("resumo só tem contagem e tamanho, nunca caminho ou id de loja", () => {
  const p = planejar([{ name: A, tamanho: 1048576 }], new Map());
  const texto = resumo(p, 0).join("\n");
  assert.ok(!texto.includes(LOJA.slice(0, 8)));
  assert.match(texto, /faltam copiar: 1 arquivo\(s\), 1\.0 MB/);
});
