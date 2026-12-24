// apps/web/src/lib/integracoes/cadastro-do-site.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { lerCadastro } from "./cadastro-do-site";

const BASE = {
  whatsapp: "62999998888",
  page_url:
    "https://modakidsdosul.com.br/vip?utm_source=ig&utm_medium=paid&utm_campaign=VIP%20Atacado%20%E2%80%94%20Goi%C3%A2nia&utm_term=Lojistas&utm_content=Ver%C3%A3o%20Kids&fbclid=abc123",
  event_id: "3f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b",
  fbc: "fb.1.1728000000000.abc123",
  fbp: "fb.1.1727000000000.987654321",
};

test("lê o cadastro do site com UTMs decodificados da page_url", () => {
  const lido = lerCadastro(BASE);
  assert.ok(lido.ok);
  assert.equal(lido.cadastro.whatsapp, "+5562999998888");
  assert.equal(lido.cadastro.eventId, BASE.event_id);
  assert.deepEqual(lido.cadastro.utm, {
    source: "ig",
    medium: "paid",
    campaign: "VIP Atacado — Goiânia",
    content: "Verão Kids",
    term: "Lojistas",
  });
  assert.equal(lido.cadastro.fbclid, "abc123");
  assert.equal(lido.cadastro.fbc, BASE.fbc);
  assert.equal(lido.cadastro.fbp, BASE.fbp);
});

test("parâmetro vazio vira null, repetido vale o primeiro e longo é cortado em 200", () => {
  const longo = "x".repeat(300);
  const lido = lerCadastro({
    ...BASE,
    page_url: `https://loja.test/vip?utm_source=&utm_campaign=A&utm_campaign=B&utm_content=${longo}`,
    fbc: undefined,
    fbp: undefined,
  });
  assert.ok(lido.ok);
  assert.equal(lido.cadastro.utm.source, null);
  assert.equal(lido.cadastro.utm.campaign, "A");
  assert.equal(lido.cadastro.utm.content?.length, 200);
  assert.equal(lido.cadastro.fbc, null);
  assert.equal(lido.cadastro.fbclid, null);
});

test("número inválido é 'numero'; o resto inválido é 'corpo'", () => {
  assert.deepEqual(lerCadastro({ ...BASE, whatsapp: "123" }), { ok: false, erro: "numero" });
  assert.deepEqual(lerCadastro({ ...BASE, link: "vip-atacado" }), { ok: false, erro: "corpo" });
  assert.deepEqual(lerCadastro({ ...BASE, event_id: "curto" }), { ok: false, erro: "corpo" });
  assert.deepEqual(lerCadastro({ ...BASE, event_id: "tem espaço aqui!!" }), { ok: false, erro: "corpo" });
  assert.deepEqual(lerCadastro({ ...BASE, page_url: "javascript:alert(1)" }), { ok: false, erro: "corpo" });
  assert.deepEqual(lerCadastro({ ...BASE, page_url: "não é url" }), { ok: false, erro: "corpo" });
  assert.deepEqual(lerCadastro({ ...BASE, fbc: "qualquer coisa" }), { ok: false, erro: "corpo" });
  assert.deepEqual(lerCadastro(null), { ok: false, erro: "corpo" });
  assert.deepEqual(lerCadastro("texto"), { ok: false, erro: "corpo" });
});

test("fonte vem de utm_source, src, source ou origem (nessa ordem)", () => {
  const fonte = (qs: string) => {
    const lido = lerCadastro({ ...BASE, page_url: `https://loja-exemplo.com.br/vip${qs}` });
    assert.ok(lido.ok);
    return lido.cadastro.utm.source;
  };
  assert.equal(fonte("?src=insta-bio"), "insta-bio");
  assert.equal(fonte("?src=insta-bio&utm_source=ig"), "ig");
  assert.equal(fonte("?origem=parceiro"), "parceiro");
  assert.equal(fonte("?source=&origem=parceiro"), "parceiro");
  assert.equal(fonte(""), null);
});

test("referrer válido vira origin + pathname, sem query nem fragmento", () => {
  const limpo = lerCadastro({ ...BASE, referrer: "https://www.google.com/search" });
  assert.ok(limpo.ok);
  assert.equal(limpo.cadastro.referrer, "https://www.google.com/search");
  const sujo = lerCadastro({ ...BASE, referrer: "https://blog.exemplo.com.br/post/1?email=a%40b.com&q=x#topo" });
  assert.ok(sujo.ok);
  assert.equal(sujo.cadastro.referrer, "https://blog.exemplo.com.br/post/1");
});

test("referrer ausente, vazio, não texto, não http(s) ou longo demais vira null e o cadastro segue ok", () => {
  const sem = lerCadastro(BASE);
  assert.ok(sem.ok);
  assert.equal(sem.cadastro.referrer, null);
  for (const referrer of ["", 42, null, ["https://google.com/"], { u: 1 }, "javascript:alert(1)", "ftp://x.test/a", "não é url", `https://x.test/${"a".repeat(3000)}`]) {
    const lido = lerCadastro({ ...BASE, referrer });
    assert.ok(lido.ok, `cadastro deveria seguir com referrer ${JSON.stringify(referrer)?.slice(0, 30)}`);
    assert.equal(lido.cadastro.referrer, null);
  }
});

test("referrer é cortado em 1000 caracteres", () => {
  const lido = lerCadastro({ ...BASE, referrer: `https://x.test/${"a".repeat(1500)}` });
  assert.ok(lido.ok);
  assert.equal(lido.cadastro.referrer?.length, 1000);
});

test("campo desconhecido continua recusado", () => {
  assert.deepEqual(lerCadastro({ ...BASE, referer: "https://google.com/" }), { ok: false, erro: "corpo" });
});

test("visita: '<visitante>.<visita>' vira as chaves; torta vira null, nunca erro; sem ela o corpo antigo vale", () => {
  const g = "7k3f2abcdefghjkmnpqrstvwxy";
  const s = "8m4g3abcdefghjkmnpqrstvwxy";
  const com = lerCadastro({ ...BASE, visita: `${g}.${s}` });
  assert.ok(com.ok);
  assert.deepEqual(com.cadastro.visita, { g, s });
  for (const visita of [undefined, null, 5, "", "lixo", `${g}.curta`, { x: 1 }]) {
    const lido = lerCadastro({ ...BASE, visita });
    assert.ok(lido.ok, JSON.stringify(visita));
    assert.equal(lido.cadastro.visita, null);
  }
});

test("visita com o terceiro pedaço: `2` é a restrição, outro valor é ignorado e a visita fica", () => {
  const g = "7k3f2abcdefghjkmnpqrstvwxy";
  const s = "8m4g3abcdefghjkmnpqrstvwxy";
  for (const [visita, esperada] of [
    [`${g}.${s}`, { g, s }],
    [`${g}.${s}.2`, { g, s, c: 2 }],
    [`${g}.${s}.lixo`, { g, s }],
  ] as const) {
    const lido = lerCadastro({ ...BASE, visita });
    assert.ok(lido.ok);
    assert.deepEqual(lido.cadastro.visita, esperada);
  }
});
