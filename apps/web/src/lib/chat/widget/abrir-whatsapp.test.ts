import assert from "node:assert/strict";
import { test } from "node:test";

import { isMobileUa } from "@/lib/links/deep-link";

import { CELULAR_RE, ESPERA_DO_DEEP_MS, abrirWhatsapp, ehCelular, planoDeAbertura } from "./abrir-whatsapp";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
const PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const HTTPS = "https://wa.me/5511900000000?text=Oi";
const DEEP = "whatsapp://send?phone=5511900000000&text=Oi";

test("a regra de celular é a mesma de isMobileUa (lib/links/deep-link.ts)", () => {
  assert.equal(String(CELULAR_RE), "/Android|iPhone|iPad|iPod/i");
  for (const ua of [IPHONE, ANDROID, PC, "", "Mozilla/5.0 (iPad; CPU OS 17_5)", "Mozilla/5.0 (Macintosh)"]) {
    assert.equal(ehCelular(ua), isMobileUa(ua), ua);
  }
});

test("celular com deep: tenta o esquema e cai no https em 1200 ms", () => {
  assert.deepEqual(planoDeAbertura({ ua: IPHONE, https: HTTPS, deep: DEEP }), {
    primeiro: DEEP,
    depois: HTTPS,
    esperaMs: 1200,
    novaAba: false,
  });
  assert.equal(ESPERA_DO_DEEP_MS, 1200);
});

test("celular sem deep (deep link desligado, ou grupo): vai direto o https, na mesma aba", () => {
  assert.deepEqual(planoDeAbertura({ ua: ANDROID, https: HTTPS, deep: null }), {
    primeiro: HTTPS,
    depois: null,
    esperaMs: 0,
    novaAba: false,
  });
});

test("computador: nunca o esquema, sempre o https em aba nova", () => {
  assert.deepEqual(planoDeAbertura({ ua: PC, https: HTTPS, deep: DEEP }), {
    primeiro: HTTPS,
    depois: null,
    esperaMs: 0,
    novaAba: true,
  });
});

type Janela = {
  navigator: { userAgent: string };
  location: { href: string };
  document: { visibilityState: string };
  abertas: string[];
  timers: Array<{ ms: number; f: () => void }>;
  open(url: string, alvo: string, recursos: string): null;
  setTimeout(f: () => void, ms: number): number;
};

function janela(ua: string): Janela {
  const j: Janela = {
    navigator: { userAgent: ua },
    location: { href: "https://www.girumo.com.br/chat/gw_0000000000000000" },
    document: { visibilityState: "visible" },
    abertas: [],
    timers: [],
    open(url, alvo, recursos) {
      j.abertas.push(`${url} ${alvo} ${recursos}`);
      return null;
    },
    setTimeout(f, ms) {
      j.timers.push({ ms, f });
      return j.timers.length;
    },
  };
  return j;
}

test("abrirWhatsapp no celular: esquema agora; https depois só se a página continua visível", () => {
  const ficou = janela(IPHONE);
  abrirWhatsapp({ https: HTTPS, deep: DEEP }, ficou as unknown as Window);
  assert.equal(ficou.location.href, DEEP);
  assert.equal(ficou.timers.length, 1);
  assert.equal(ficou.timers[0].ms, 1200);
  ficou.timers[0].f();
  assert.equal(ficou.location.href, HTTPS);

  const abriu = janela(IPHONE);
  abrirWhatsapp({ https: HTTPS, deep: DEEP }, abriu as unknown as Window);
  abriu.document.visibilityState = "hidden";
  abriu.timers[0].f();
  assert.equal(abriu.location.href, DEEP);
});

test("abrirWhatsapp no computador: aba nova com noopener, a página fica onde está", () => {
  const j = janela(PC);
  const antes = j.location.href;
  abrirWhatsapp({ https: HTTPS, deep: DEEP }, j as unknown as Window);
  assert.deepEqual(j.abertas, [`${HTTPS} _blank noopener`]);
  assert.equal(j.location.href, antes);
  assert.equal(j.timers.length, 0);
});
