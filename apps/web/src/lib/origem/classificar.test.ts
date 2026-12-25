// apps/web/src/lib/origem/classificar.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { canalDaFonte, classificarOrigem, type SinaisDeOrigem } from "./classificar";

const PAGINA = "https://loja-exemplo.com.br/";

function sinais(o: Partial<SinaisDeOrigem> = {}): SinaisDeOrigem {
  return { fonte: null, meio: null, fbclid: false, gclid: false, referrer: null, pagina: PAGINA, ...o };
}
const rotulo = (o: Partial<SinaisDeOrigem>) => classificarOrigem(sinais(o)).rotulo;

test("Google pago: utm + gclid + referrer do Google", () => {
  const r = classificarOrigem(sinais({ fonte: "google", meio: "cpc", gclid: true, referrer: "https://www.google.com/" }));
  assert.equal(r.rotulo, "Google (pago)");
  assert.equal(r.tipo, "pago");
  assert.equal(r.site, "google.com");
});

test("Meta pago refinado pelo referrer", () => {
  assert.equal(rotulo({ fonte: "meta", meio: "paid", fbclid: true, referrer: "https://instagram.com/" }), "Instagram (pago)");
  assert.equal(rotulo({ fonte: "meta", meio: "paid", fbclid: true, referrer: "https://m.facebook.com/" }), "Facebook (pago)");
  assert.equal(rotulo({ fonte: "meta", meio: "paid", fbclid: true }), "Meta (pago)");
});

test("abreviações de fonte do Meta e de outros canais", () => {
  assert.equal(rotulo({ fonte: "ig", meio: "paid" }), "Instagram (pago)");
  assert.equal(rotulo({ fonte: "fb", meio: "paid" }), "Facebook (pago)");
  assert.equal(rotulo({ fonte: "an", meio: "paid" }), "Meta (pago)");
  assert.equal(rotulo({ fonte: "th", meio: "paid" }), "Threads (pago)");
  assert.equal(rotulo({ fonte: "wa", meio: "paid" }), "WhatsApp (pago)");
  assert.equal(rotulo({ fonte: "{{site_source_name}}", meio: "paid" }), "Meta (pago)");
});

test("gclid sozinho é Google pago e vence o meio", () => {
  assert.equal(rotulo({ gclid: true }), "Google (pago)");
  assert.equal(rotulo({ gclid: true, meio: "organic" }), "Google (pago)");
  assert.equal(rotulo({ fonte: "google", meio: " CPC " }), "Google (pago)");
});

test("orgânico pelo referrer de fora", () => {
  assert.equal(rotulo({ referrer: "https://www.google.com/" }), "Google (orgânico)");
  assert.equal(rotulo({ referrer: "https://www.google.com.br/" }), "Google (orgânico)");
  assert.equal(rotulo({ referrer: "https://l.instagram.com/" }), "Instagram (orgânico)");
  assert.equal(rotulo({ referrer: "https://www.youtube.com/" }), "YouTube (orgânico)");
  assert.equal(rotulo({ referrer: "https://t.co/" }), "X (orgânico)");
  assert.equal(rotulo({ referrer: "https://chatgpt.com/" }), "ChatGPT (orgânico)");
  assert.equal(rotulo({ referrer: "https://www.bing.com/" }), "Bing (orgânico)");
  assert.equal(rotulo({ referrer: "https://chat.openai.com/" }), "ChatGPT (orgânico)");
  assert.equal(rotulo({ referrer: "https://linktr.ee/loja" }), "Linktree (orgânico)");
});

test("host desconhecido vira o próprio canal", () => {
  const r = classificarOrigem(sinais({ referrer: "https://blog-exemplo.com.br/post" }));
  assert.equal(r.canal, "blog-exemplo.com.br");
  assert.equal(r.site, "blog-exemplo.com.br");
  assert.equal(r.rotulo, "blog-exemplo.com.br (orgânico)");
});

test("referrer do próprio site não conta", () => {
  for (const referrer of ["https://loja-exemplo.com.br/x", "https://www.loja-exemplo.com.br/", "https://checkout.loja-exemplo.com.br/"]) {
    const r = classificarOrigem(sinais({ referrer }));
    assert.equal(r.rotulo, "Direto", referrer);
    assert.equal(r.site, null, referrer);
  }
});

test("sem página, qualquer host válido é de fora", () => {
  assert.equal(rotulo({ pagina: null, referrer: "https://loja-exemplo.com.br/" }), "loja-exemplo.com.br (orgânico)");
});

test("nada é direto", () => {
  const r = classificarOrigem(sinais());
  assert.equal(r.rotulo, "Direto");
  assert.equal(r.tipo, "direto");
  assert.equal(r.site, null);
});

test("só fbclid é Meta indefinido; com referrer do Instagram refina", () => {
  const a = classificarOrigem(sinais({ fbclid: true }));
  assert.deepEqual([a.canal, a.tipo, a.rotulo], ["Meta", "indefinido", "Meta"]);
  const b = classificarOrigem(sinais({ fbclid: true, referrer: "https://l.instagram.com/" }));
  assert.deepEqual([b.canal, b.tipo, b.rotulo], ["Instagram", "indefinido", "Instagram"]);
});

test("fonte fora da tabela e fontes sem meio", () => {
  assert.equal(rotulo({ fonte: "chatgpt.com" }), "ChatGPT (orgânico)");
  assert.equal(rotulo({ fonte: "instagram", meio: "bio" }), "Instagram (orgânico)");
  assert.equal(rotulo({ fonte: "indicacao" }), "Indicação (orgânico)");
  assert.equal(rotulo({ fonte: " Parceiro-X " }), "Parceiro-X (orgânico)");
  assert.equal(classificarOrigem(sinais({ fonte: "a".repeat(200) })).canal.length, 60);
});

test("fonte meta sem meio: indefinido com fbclid, orgânico sem", () => {
  const a = classificarOrigem(sinais({ fonte: "meta", fbclid: true }));
  assert.deepEqual([a.canal, a.tipo], ["Meta", "indefinido"]);
  assert.equal(rotulo({ fonte: "meta" }), "Meta (orgânico)");
});

test("referrer inválido ou de app é ignorado", () => {
  assert.equal(rotulo({ referrer: "texto solto" }), "Direto");
  assert.equal(rotulo({ referrer: "android-app://com.exemplo" }), "Direto");
});

test("host parecido não passa por Google nem Instagram", () => {
  const g = classificarOrigem(sinais({ referrer: "https://google.com.site-exemplo.com/" }));
  assert.equal(g.canal, "google.com.site-exemplo.com");
  const i = classificarOrigem(sinais({ referrer: "https://instagram.com.site-exemplo.com/" }));
  assert.equal(i.canal, "instagram.com.site-exemplo.com");
  const f = classificarOrigem(sinais({ referrer: "https://notfacebook.com/" }));
  assert.equal(f.canal, "notfacebook.com");
});

test("sufixo comercial genérico não vira Google", () => {
  assert.equal(classificarOrigem(sinais({ referrer: "https://google.co.com/" })).canal, "google.co.com");
  assert.equal(classificarOrigem(sinais({ referrer: "https://www.google.co.uk/" })).canal, "Google");
});

test("canalDaFonte: canal conhecido pela tabela única, com aparo e minúsculas", () => {
  assert.equal(canalDaFonte("google"), "Google");
  assert.equal(canalDaFonte("  WA "), "WhatsApp");
  assert.equal(canalDaFonte("{{site_source_name}}"), "Meta");
  assert.equal(canalDaFonte("blog-exemplo"), null);
  assert.equal(canalDaFonte("   "), null);
  assert.equal(canalDaFonte(null), null);
  assert.equal(canalDaFonte("__proto__"), null);
  assert.equal(canalDaFonte("constructor"), null);
});

test("posicionamento da Meta no utm_medium é pago, na família da Meta", () => {
  const pagos: [Partial<SinaisDeOrigem>, string][] = [
    [{ fonte: "ig", meio: "Instagram_Stories" }, "Instagram (pago)"],
    [{ fonte: "ig", meio: "Instagram_Reels", fbclid: true }, "Instagram (pago)"],
    [{ fonte: "ig", meio: " instagram_feed " }, "Instagram (pago)"],
    [{ fonte: "fb", meio: "Facebook_Mobile_Feed" }, "Facebook (pago)"],
    [{ fonte: "fb", meio: "FACEBOOK_DESKTOP_FEED" }, "Facebook (pago)"],
    [{ fonte: "fb", meio: "Facebook_Right_Column" }, "Facebook (pago)"],
    [{ fonte: "meta", meio: "facebook_feed" }, "Meta (pago)"],
    [{ fonte: "an", meio: "an_classic" }, "Meta (pago)"],
    [{ fonte: "th", meio: "threads_stream" }, "Threads (pago)"],
    [{ meio: "Instagram_Explore", fbclid: true }, "Meta (pago)"],
    [{ meio: "Instagram_Stories", referrer: "https://l.instagram.com/" }, "Instagram (pago)"],
  ];
  for (const [s, esperado] of pagos) assert.equal(rotulo(s), esperado, JSON.stringify(s));
});

test("palavra solta, meio de gente e outra rede continuam como antes", () => {
  const livres: [Partial<SinaisDeOrigem>, string][] = [
    [{ fonte: "ig", meio: "feed" }, "Instagram (orgânico)"],
    [{ fonte: "ig", meio: "stories", fbclid: true }, "Instagram (orgânico)"],
    [{ fonte: "ig", meio: "reels" }, "Instagram (orgânico)"],
    [{ fonte: "ig", meio: "social", fbclid: true }, "Instagram (orgânico)"],
    [{ fonte: "ig", meio: "post" }, "Instagram (orgânico)"],
    [{ fonte: "instagram", meio: "bio", fbclid: true }, "Instagram (orgânico)"],
    [{ fonte: "ig", meio: "instagram_bio" }, "Instagram (orgânico)"],
    [{ fonte: "google", meio: "Instagram_Feed" }, "Google (orgânico)"],
    [{ fonte: "wa", meio: "Facebook_Mobile_Feed" }, "WhatsApp (orgânico)"],
    [{ fonte: "parceiro", meio: "Instagram_Stories" }, "parceiro (orgânico)"],
    [{ meio: "Instagram_Stories" }, "Direto"],
  ];
  for (const [s, esperado] of livres) assert.equal(rotulo(s), esperado, JSON.stringify(s));
});
