import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ALTURA_DO_ENCAIXE,
  abrirEmAba,
  aberturaPedida,
  alturaDoEncaixe,
  baseDoScript,
  estiloDoQuadro,
  mensagemDoQuadro,
  type Tamanho,
} from "./quadro";

const BASE = "https://www.girumo.com.br";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15";
const VISTA = { largura: 1280, altura: 800, topo: 0 };

function tamanho(modo: Tamanho["modo"], largura = 0, altura = 0, lado: Tamanho["lado"] = "direita"): Tamanho {
  return { girumoChat: 1, tipo: "tamanho", modo, largura, altura, lado };
}

test("baseDoScript tira a origem do src, relativo inclusive", () => {
  assert.equal(baseDoScript("https://www.girumo.com.br/chat/w.js", "https://loja-exemplo.com.br/"), BASE);
  assert.equal(baseDoScript("http://localhost:3000/chat/w.js?x=1", "https://loja-exemplo.com.br/"), "http://localhost:3000");
  assert.equal(baseDoScript("/chat/w.js", "https://www.girumo.com.br/painel"), BASE);
  assert.equal(baseDoScript("javascript:alert(1)", "https://loja-exemplo.com.br/"), null);
  assert.equal(baseDoScript("", "não é url"), null);
});

test("mensagemDoQuadro: só do nosso iframe, da nossa origem e com a forma certa", () => {
  const janela = {};
  const quadro = { janela, base: BASE };
  const pronto = { girumoChat: 1, tipo: "pronto" };
  assert.deepEqual(mensagemDoQuadro({ source: janela, origin: BASE, data: pronto }, quadro), pronto);
  assert.equal(mensagemDoQuadro({ source: {}, origin: BASE, data: pronto }, quadro), null);
  assert.equal(mensagemDoQuadro({ source: janela, origin: "https://loja-exemplo.com.br", data: pronto }, quadro), null);
  assert.equal(mensagemDoQuadro({ source: janela, origin: BASE, data: { tipo: "pronto" } }, quadro), null);
  assert.equal(mensagemDoQuadro({ source: null, origin: BASE, data: pronto }, { janela: null, base: BASE }), null);
  // Esquema fora do contrato não chega a quem navega.
  const ruim = { girumoChat: 1, tipo: "whatsapp", https: "javascript:alert(1)", deep: null, sozinho: false };
  assert.equal(mensagemDoQuadro({ source: janela, origin: BASE, data: ruim }, quadro), null);
});

test("alturaDoEncaixe aceita 320 a 2000, senão 640", () => {
  assert.equal(ALTURA_DO_ENCAIXE, 640);
  assert.equal(alturaDoEncaixe(null), 640);
  assert.equal(alturaDoEncaixe("500"), 500);
  assert.equal(alturaDoEncaixe("500px"), 500);
  assert.equal(alturaDoEncaixe("100"), 640);
  assert.equal(alturaDoEncaixe("9999"), 640);
  assert.equal(alturaDoEncaixe("alto"), 640);
});

test("estiloDoQuadro: escondido antes do pronto e em oculto, sem display:none", () => {
  const escondido = estiloDoQuadro(null, VISTA, null, false);
  assert.equal(escondido.width, "0");
  assert.equal(escondido.height, "0");
  assert.equal(escondido.visibility, "hidden");
  assert.equal(escondido["pointer-events"], "none");
  assert.equal(escondido.display, undefined);
  assert.deepEqual(estiloDoQuadro(tamanho("oculto"), VISTA, null, false), escondido);
  assert.deepEqual(estiloDoQuadro(tamanho("balao", 92, 92), VISTA, null, true), escondido);
  for (const modo of ["oculto", "balao", "painel", "tela", "inline"] as const) {
    assert.equal(Object.keys(estiloDoQuadro(tamanho(modo, 10, 10), VISTA, null, false)).length, 9, modo);
  }
});

test("estiloDoQuadro: balão e painel encostados no canto, painel limitado à janela", () => {
  assert.deepEqual(estiloDoQuadro(tamanho("balao", 92, 92), VISTA, null, false), {
    position: "fixed",
    top: "auto",
    right: "0",
    bottom: "0",
    left: "auto",
    width: "92px",
    height: "92px",
    visibility: "visible",
    "pointer-events": "auto",
  });
  const esquerda = estiloDoQuadro(tamanho("painel", 404, 664, "esquerda"), { largura: 1280, altura: 600, topo: 0 }, null, false);
  assert.equal(esquerda.left, "0");
  assert.equal(esquerda.right, "auto");
  assert.equal(esquerda.width, "404px");
  assert.equal(esquerda.height, "600px");
});

test("estiloDoQuadro: tela acompanha o visualViewport", () => {
  const s = estiloDoQuadro(tamanho("tela"), { largura: 390, altura: 420, topo: 35 }, null, false);
  assert.equal(s.position, "fixed");
  assert.equal(s.top, "35px");
  assert.equal(s.left, "0");
  assert.equal(s.width, "100%");
  assert.equal(s.height, "420px");
  assert.equal(s.visibility, "visible");
});

test("estiloDoQuadro: encaixado ocupa o bloco depois do pronto", () => {
  const antes = estiloDoQuadro(null, VISTA, 640, false);
  assert.equal(antes.position, "relative");
  assert.equal(antes.height, "0");
  assert.equal(antes.visibility, "hidden");
  const depois = estiloDoQuadro(tamanho("inline"), VISTA, 500, false);
  assert.equal(depois.width, "100%");
  assert.equal(depois.height, "500px");
  assert.equal(depois.visibility, "visible");
  // `inline` sem bloco na página não aparece.
  assert.equal(estiloDoQuadro(tamanho("inline"), VISTA, null, false).visibility, "hidden");
});

test("aberturaPedida: contagem sozinha só no celular", () => {
  const m = { https: "https://wa.me/5511900000000?text=Oi", deep: "whatsapp://send?phone=5511900000000&text=Oi" };
  assert.equal(aberturaPedida({ ...m, sozinho: true }, MAC), null);
  assert.deepEqual(aberturaPedida({ ...m, sozinho: false }, MAC), { primeiro: m.https, depois: null, esperaMs: 0, novaAba: true });
  assert.deepEqual(aberturaPedida({ ...m, sozinho: true }, ANDROID), {
    primeiro: m.deep,
    depois: m.https,
    esperaMs: 1200,
    novaAba: false,
  });
});

test("abrirEmAba corta o opener e cai na mesma aba quando o navegador barra", () => {
  const aba = { opener: {} as unknown };
  const w1 = { open: () => aba, location: { href: "https://loja-exemplo.com.br/" } };
  assert.equal(abrirEmAba(w1, "https://wa.me/5511900000000"), "aba");
  assert.equal(aba.opener, null);
  assert.equal(w1.location.href, "https://loja-exemplo.com.br/");
  const w2 = { open: () => null, location: { href: "https://loja-exemplo.com.br/" } };
  assert.equal(abrirEmAba(w2, "https://wa.me/5511900000000"), "mesma-aba");
  assert.equal(w2.location.href, "https://wa.me/5511900000000");
});

test("aberturaPedida: só https sem credencial e deep whatsapp://send? (host livre)", () => {
  const ok = { https: "https://loja-exemplo.com.br/r/kit?cid=1", deep: null, sozinho: false };
  assert.deepEqual(aberturaPedida(ok, MAC), { primeiro: ok.https, depois: null, esperaMs: 0, novaAba: true });
  assert.equal(aberturaPedida({ ...ok, https: "https://user:pw@wa.me/5511900000000" }, MAC), null);
  assert.equal(aberturaPedida({ ...ok, https: "https://:pw@wa.me/5511900000000" }, MAC), null);
  assert.equal(aberturaPedida({ ...ok, https: "javascript:alert(1)" }, MAC), null);
  assert.equal(aberturaPedida({ ...ok, https: "http://wa.me/5511900000000" }, MAC), null);
  assert.equal(aberturaPedida({ ...ok, https: "https://" }, MAC), null);
  assert.equal(aberturaPedida({ ...ok, deep: "intent://send?phone=1" }, ANDROID), null);
});
