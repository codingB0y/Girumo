import assert from "node:assert/strict";
import { test } from "node:test";

import { ouvirCliques } from "./cliques";

/** Um `<a href="https://wa.me/…" data-girumo-chat-abrir>` de mentira, só com o que o ouvinte lê. */
function botaoDoChat(comHref: boolean) {
  const el = {
    closest: (s: string): unknown => (s === "a" ? (comHref ? el : null) : s.startsWith("[data-") ? null : el),
    getAttribute: (n: string) => (n === "href" && comHref ? "https://wa.me/5511900000001" : null),
    hasAttribute: (n: string) => n === "data-girumo-chat-abrir",
    setAttribute: () => undefined,
    matches: () => false,
    querySelector: () => null,
    textContent: "Falar no WhatsApp",
  };
  return el;
}

function tocar(o: { comHref: boolean; segurado: boolean }): string[] {
  const ouvintes: ((e: Event) => void)[] = [];
  const tipos: string[] = [];
  const guardado = globalThis.MutationObserver;
  globalThis.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof MutationObserver;
  try {
    const contar = ouvirCliques(
      (tipo, fn, bolha) => { if (tipo === "click" && !bolha) ouvintes.push(fn); },
      (t) => { tipos.push(t); },
      () => ({ base: "https://loja-exemplo.com.br/", aqui: "loja-exemplo.com.br", dominios: [], checkout: [], visitante: "", gv: "" }),
      () => "",
    );
    const el = botaoDoChat(o.comHref);
    const e = { target: el, defaultPrevented: false } as unknown as Event;
    ouvintes.forEach((f) => f(e));
    (e as unknown as { defaultPrevented: boolean }).defaultPrevented = o.segurado;
    contar();
  } finally {
    globalThis.MutationObserver = guardado;
  }
  return tipos;
}

test("botão do chat que é link: segurado pelo chat é clique; sem o chat segurar, é saída para o WhatsApp", () => {
  assert.deepEqual(tocar({ comHref: true, segurado: true }), ["clique"]);
  assert.deepEqual(tocar({ comHref: true, segurado: false }), ["whatsapp"]);
  // Botão sem destino continua não contando como WhatsApp.
  assert.deepEqual(tocar({ comHref: false, segurado: false }), ["clique"]);
});
