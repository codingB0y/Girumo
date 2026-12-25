import assert from "node:assert/strict";
import { test } from "node:test";

import sharp from "sharp";

import { iconeDoSite } from "./icone-do-site";

const VERDE = { r: 0, g: 160, b: 80, alpha: 1 };
/** Uma faixa de 200 × 50, o logo deitado, com um buraco transparente no canto. */
const faixa = () =>
  sharp({ create: { width: 200, height: 50, channels: 4, background: VERDE } })
    .composite([{ input: { create: { width: 40, height: 50, channels: 4, background: "#000" } }, left: 0, top: 0, blend: "dest-out" }])
    .png().toBuffer();

async function pedir(caminho: string, marca: { logo: string | null; icone?: string | null }) {
  const lidas: string[] = [];
  const r = await iconeDoSite(caminho, marca, async (id) => {
    lidas.push(id);
    if (id === "sumiu") return null;
    if (id === "svg") return { buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"/>'), contentType: "image/png" };
    return { buffer: await faixa(), contentType: id === "video" ? "video/mp4" : "image/png" };
  });
  return { r, lidas };
}

/** Largura, altura e a cor de um ponto (RGBA). */
async function desenho(r: Response) {
  const { data, info } = await sharp(Buffer.from(await r.arrayBuffer())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { largura: info.width, altura: info.height, ponto: (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)] };
}

test("na aba e no Google: a imagem inteira num quadrado, transparente em volta, guardada por uma hora", async () => {
  const { r, lidas } = await pedir("/favicon.ico", { logo: "logo", icone: "icone" });
  assert.ok(r);
  assert.deepEqual(lidas, ["icone"]);
  assert.equal(r.headers.get("content-type"), "image/png");
  assert.equal(r.headers.get("cache-control"), "public, max-age=3600, s-maxage=3600");
  const d = await desenho(r);
  assert.deepEqual([d.largura, d.altura], [96, 96]);
  assert.deepEqual(d.ponto(48, 48), [0, 160, 80, 255]);
  assert.deepEqual([d.ponto(48, 2)[3], d.ponto(4, 48)[3]], [0, 0]);
});

test("na tela de início do iPhone, o que é transparente sai branco", async () => {
  const { r } = await pedir("/apple-touch-icon.png", { logo: null, icone: "icone" });
  assert.ok(r);
  const d = await desenho(r);
  assert.deepEqual([d.largura, d.altura], [180, 180]);
  assert.deepEqual(d.ponto(90, 90), [0, 160, 80, 255]);
  assert.deepEqual([d.ponto(90, 2), d.ponto(8, 90)], [[255, 255, 255, 255], [255, 255, 255, 255]]);
});

test("sem ícone, a aba fica com o logo; o iPhone só leva o ícone", async () => {
  const aba = await pedir("/favicon.ico", { logo: "logo", icone: null });
  assert.ok(aba.r);
  assert.deepEqual(aba.lidas, ["logo"]);
  assert.deepEqual(await pedir("/apple-touch-icon.png", { logo: "logo" }), { r: null, lidas: [] });
});

test("sem imagem, com a imagem apagada, com arquivo que não é a imagem prometida ou em outro endereço, não responde", async () => {
  assert.equal((await pedir("/favicon.ico", { logo: null })).r, null);
  for (const icone of ["sumiu", "svg", "video"]) assert.equal((await pedir("/favicon.ico", { logo: null, icone })).r, null, icone);
  assert.deepEqual(await pedir("/vip", { logo: "logo", icone: "icone" }), { r: null, lidas: [] });
});
