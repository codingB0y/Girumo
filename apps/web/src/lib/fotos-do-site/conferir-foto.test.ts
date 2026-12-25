import assert from "node:assert/strict";
import { test } from "node:test";

import sharp from "sharp";

import { conferirFoto } from "./conferir-foto";

const imagem = (width = 4, height = 3) => sharp({ create: { width, height, channels: 3, background: "#c33" } });

test("foto boa de cada formato", async () => {
  assert.deepEqual(await conferirFoto(await imagem().jpeg().toBuffer(), "jpg"), { ok: true, mime: "image/jpeg" });
  assert.deepEqual(await conferirFoto(await imagem().png().toBuffer(), "png"), { ok: true, mime: "image/png" });
  assert.deepEqual(await conferirFoto(await imagem().webp().toBuffer(), "webp"), { ok: true, mime: "image/webp" });
  assert.deepEqual(await conferirFoto(await imagem(8000, 1).png().toBuffer(), "png"), { ok: true, mime: "image/png" });
});

test("o que não é a imagem prometida é recusado", async () => {
  const png = await imagem().png().toBuffer();
  const casos: [string, Buffer, "jpg" | "png" | "webp"][] = [
    ["HTML com nome de foto", Buffer.from("<!doctype html><p>Loja Exemplo</p>"), "webp"],
    ["SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'), "png"],
    ["GIF", await imagem().gif().toBuffer(), "png"],
    ["extensão trocada", png, "jpg"],
    ["cabeçalho quebrado", Buffer.concat([png.subarray(0, 8), Buffer.alloc(40, 7)]), "png"],
    ["RIFF que não é WebP", Buffer.from("RIFF0000WAVEfmt "), "webp"],
    ["vazio", Buffer.alloc(0), "jpg"],
  ];
  for (const [nome, bytes, ext] of casos) assert.deepEqual(await conferirFoto(bytes, ext), { ok: false, erro: "formato" }, nome);
});

test("lado acima de 8000 ou pixels demais", async () => {
  assert.deepEqual(await conferirFoto(await imagem(8001, 1).png().toBuffer(), "png"), { ok: false, erro: "dimensoes" });
  assert.deepEqual(await conferirFoto(await imagem(1, 8001).png().toBuffer(), "png"), { ok: false, erro: "dimensoes" });
  assert.deepEqual(await conferirFoto(await imagem(7000, 6000).png().toBuffer(), "png"), { ok: false, erro: "dimensoes" });
});
