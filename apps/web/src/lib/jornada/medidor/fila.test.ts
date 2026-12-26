// apps/web/src/lib/jornada/medidor/fila.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { lerPacote, type EventoDoPacote } from "../pacote";
import { G, S } from "./falsos";
import { aparelho, comCookiesDaMeta, montarPacotes, type Cabeca } from "./fila";

const CABECA: Cabeca = { v: 1, k: "gw_0123456789abcdef", g: G, s: S, c: 0, d: "c" };
const evento = (i: number, muda: Partial<EventoDoPacote> = {}): EventoDoPacote => ({
  i: `evento0000000${String(i).padStart(3, "0")}`, t: "clique", a: 1, h: "loja-exemplo.com.br", p: "/", ...muda,
});
const O = { w: "site" as const, h: "loja-exemplo.com.br", p: "/" };

function lidos(textos: string[]) {
  return textos.map((t) => {
    const l = lerPacote(t);
    assert.ok(l.ok, t.slice(0, 200));
    return l.pacote;
  });
}

test("até 20 eventos por pacote, na ordem, e a entrada só no primeiro", () => {
  const p = lidos(montarPacotes(CABECA, O, Array.from({ length: 45 }, (_, i) => evento(i))));
  assert.deepEqual(p.map((x) => x.e.length), [20, 20, 5]);
  assert.deepEqual(p.map((x) => !!x.o), [true, false, false]);
  assert.equal(p[2].e[4].i, evento(44).i);
});

test("nunca passa de 8 KB em bytes, nem com acento e emoji", () => {
  const cheio = Array.from({ length: 20 }, (_, i) => evento(i, { l: "ã".repeat(120), r: "😀".repeat(40), p: `/${"x".repeat(199)}` }));
  const p = lidos(montarPacotes(CABECA, { ...O, u: { c: "é".repeat(200) } }, cheio));
  assert.ok(p.length > 1);
  assert.equal(p.reduce((n, x) => n + x.e.length, 0), 20);
});

test("entrada que sozinha passa do teto fica de fora; o evento vai", () => {
  const t = "你".repeat(200);
  const x = "你".repeat(300);
  const p = lidos(montarPacotes(CABECA, { ...O, u: { s: t, m: t, c: t, t, n: t }, x: { fbclid: x, gclid: x, gbraid: x, wbraid: x, ttclid: x, fbc: x, fbp: x } }, [evento(1)]));
  assert.equal(p.length, 1);
  assert.equal(p[0].o, undefined);
});

test("o que o site pendurou nos protótipos não entra no pacote", () => {
  const O_ = Object.prototype as unknown as Record<string, unknown>;
  const A_ = Array.prototype as unknown as Record<string, unknown>;
  O_.intruso = 1;
  A_.toJSON = () => "estragado";
  let textos: string[] = [];
  try {
    textos = montarPacotes(CABECA, O, [evento(1), evento(2, { l: undefined })]);
  } finally {
    delete O_.intruso;
    delete A_.toJSON;
  }
  assert.equal(lidos(textos)[0].e.length, 2);
});

test("fbp e fbc saem do cookie na hora, e só no formato da Meta", () => {
  const r = comCookiesDaMeta({ ...O, x: { fbclid: "Abc" } }, "_fbp=fb.1.1700000000000.123; _fbc=torto");
  assert.deepEqual(r.entrada.x, { fbclid: "Abc", fbp: "fb.1.1700000000000.123" });
  assert.notEqual(r.sinal, "");
  assert.deepEqual(comCookiesDaMeta(O, ""), { entrada: O, sinal: "" });
});

test("aparelho", () => {
  assert.equal(aparelho("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", 5), "c");
  assert.equal(aparelho("Mozilla/5.0 (Linux; Android 14; Pixel) Mobile Safari", 5), "c");
  assert.equal(aparelho("Mozilla/5.0 (Linux; Android 14; SM-X200) Safari", 5), "t");
  assert.equal(aparelho("Mozilla/5.0 (iPad; CPU OS 12_0)", 5), "t");
  assert.equal(aparelho("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), "t");
  assert.equal(aparelho("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0), "p");
  assert.equal(aparelho("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 10), "p");
});

// O app do Instagram escreve "Android" de novo no fim, depois do "Mobile".
test("aparelho dentro do Instagram", () => {
  const app = "Instagram 361.0.0.46.88 Android (34/14; 450dpi; 1080x2125; samsung; SM-A155M; a15; mt6789; pt_BR; 674674763)";
  const android = (meio: string) => `Mozilla/5.0 (Linux; Android 14; SM-A155M; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.200 ${meio}Safari/537.36 ${app}`;
  assert.equal(aparelho(android("Mobile "), 5), "c");
  assert.equal(aparelho(android(""), 5), "t", "tablet de verdade continua tablet");
  const apple = (nome: string) => `Mozilla/5.0 (${nome}; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 361.0.0.35.82 (${nome}; iOS 18_1; pt_BR)`;
  assert.equal(aparelho(apple("iPhone"), 5), "c");
  assert.equal(aparelho(apple("iPad"), 5), "t");
});
