import assert from "node:assert/strict";
import {
  REMEMBER_MAX_AGE_S,
  inviteCode,
  isMobileUa,
  readCookie,
  rememberCookieHeader,
  rememberCookieName,
  whatsappDeepLink,
  whatsappSendLinks,
} from "./deep-link";

// Só convite do WhatsApp vira esquema; qualquer outra URL fica sem deep link.
assert.equal(inviteCode("https://chat.whatsapp.com/AbC123xyz"), "AbC123xyz");
assert.equal(inviteCode("https://chat.whatsapp.com/AbC123xyz?x=1"), null);
assert.equal(inviteCode("https://loja.com.br/grupo"), null);
assert.equal(whatsappDeepLink("https://chat.whatsapp.com/AbC123xyz"), "whatsapp://chat?code=AbC123xyz");
assert.equal(whatsappDeepLink("https://loja.com.br/grupo"), null);

// Celular sim, desktop não.
assert.equal(isMobileUa("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Instagram"), true);
assert.equal(isMobileUa("Mozilla/5.0 (Linux; Android 14; SM-A546E) Chrome/126"), true);
assert.equal(isMobileUa("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126"), false);

// Nome do cookie: por campanha, sem hífen (nome de cookie não aceita tudo).
assert.equal(rememberCookieName("6f1a2b3c-4d5e-6f70-8192-a3b4c5d6e7f8"), "gr_6f1a2b3c4d5e6f708192a3b4c5d6e7f8");

// Leitura do header Cookie: acha o certo no meio de outros, tolera ausência.
assert.equal(readCookie("a=1; gr_x=1203%40g.us; b=2", "gr_x"), "1203@g.us");
assert.equal(readCookie("a=1", "gr_x"), null);
assert.equal(readCookie(null, "gr_x"), null);

// Header de gravação: HttpOnly, Lax, 90 dias, path como veio; Secure só em https.
const h = rememberCookieHeader("gr_x", "1203@g.us", "/r/saldao", true);
assert.equal(h, `gr_x=1203%40g.us; Path=/r/saldao; Max-Age=${REMEMBER_MAX_AGE_S}; HttpOnly; SameSite=Lax; Secure`);
assert.equal(rememberCookieHeader("gr_x", "1203@g.us", "/r/saldao", false).includes("Secure"), false);
assert.equal(rememberCookieHeader("gr_x", "1203@g.us", "/c/saldao", true).includes("Path=/c/saldao"), true);
assert.equal(REMEMBER_MAX_AGE_S, 90 * 24 * 60 * 60);

// Conversa com um número (chat do site): o par https/deep com o mesmo número e o mesmo texto.
const RESUMO = "Oi! Meu nome é Ana. Vim pela página da loja.\nPra quê: Tenho loja física\nCódigo AT-Q";
const par = whatsappSendLinks("+5511900000000", RESUMO);
assert.deepEqual(par, {
  https: "https://wa.me/5511900000000?text=Oi!%20Meu%20nome%20%C3%A9%20Ana.%20Vim%20pela%20p%C3%A1gina%20da%20loja.%0APra%20qu%C3%AA%3A%20Tenho%20loja%20f%C3%ADsica%0AC%C3%B3digo%20AT-Q",
  deep: "whatsapp://send?phone=5511900000000&text=Oi!%20Meu%20nome%20%C3%A9%20Ana.%20Vim%20pela%20p%C3%A1gina%20da%20loja.%0APra%20qu%C3%AA%3A%20Tenho%20loja%20f%C3%ADsica%0AC%C3%B3digo%20AT-Q",
});
assert.equal(new URL(par!.https).searchParams.get("text"), RESUMO);
assert.equal(new URL(par!.deep).searchParams.get("phone"), "5511900000000");
assert.equal(new URL(par!.deep).searchParams.get("text"), RESUMO);
// Com ou sem +, de 10 a 15 dígitos; o texto pode ser vazio.
assert.deepEqual(whatsappSendLinks("5511900000000", ""), { https: "https://wa.me/5511900000000?text=", deep: "whatsapp://send?phone=5511900000000&text=" });
assert.equal(whatsappSendLinks(" +5511900000000 ", "oi")?.https, "https://wa.me/5511900000000?text=oi");
assert.ok(whatsappSendLinks("1130000000", "oi"));
assert.ok(whatsappSendLinks("123456789012345", "oi"));
// Fora do formato não vira link: máscara, letras, curto, longo, dois +, vazio.
for (const ruim of ["(11) 90000-0000", "11 90000-0000", "55119abc00000", "119000000", "1234567890123456", "++5511900000000", "5511900000000&text=x", ""]) {
  assert.equal(whatsappSendLinks(ruim, "oi"), null, ruim);
}
// O texto não escapa do parâmetro: & e # vão codificados.
assert.equal(whatsappSendLinks("5511900000000", "a&phone=1#x")?.deep, "whatsapp://send?phone=5511900000000&text=a%26phone%3D1%23x");
// Emoji inteiro passa; metade de emoji (texto cortado no meio) não derruba o link.
assert.equal(whatsappSendLinks("5511900000000", "oi 😀")?.https, "https://wa.me/5511900000000?text=oi%20%F0%9F%98%80");
assert.equal(whatsappSendLinks("5511900000000", "oi \uD83D")?.https, "https://wa.me/5511900000000?text=oi%20%EF%BF%BD");
assert.equal(whatsappSendLinks("5511900000000", "\uDE00 oi")?.https, "https://wa.me/5511900000000?text=%EF%BF%BD%20oi");

console.log("deep-link.test ok");
