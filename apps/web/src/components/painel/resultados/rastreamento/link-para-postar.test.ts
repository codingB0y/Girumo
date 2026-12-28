import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { LUGARES } from "@/lib/jornada/link-para-postar";

import { LinkParaPostar } from "./link-para-postar";

test("abre com o campo, um botão por lugar e o endereço da loja de exemplo, sem link nem recado", () => {
  const html = renderToStaticMarkup(createElement(LinkParaPostar, { medidos: ["loja-exemplo.com.br", "www.girumo.com.br"] }));
  assert.match(html, /<section aria-label="Link para postar"/);
  const alvo = /<label for="([^"]+)"[^>]*>Link da loja</.exec(html)?.[1];
  const campo = /<input [^>]*>/.exec(html)?.[0] ?? "";
  assert.ok(alvo && campo.includes(`id="${alvo}"`), campo);
  assert.match(campo, / placeholder="https:\/\/loja-exemplo\.com\.br"/);
  const botoes = [...html.matchAll(/<button type="button"[^>]*>([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(botoes, LUGARES.map((l) => l.nome));
  assert.doesNotMatch(html, /<code|role="(?:alert|status)"|Copiado/);
});
