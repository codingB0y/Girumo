import { test } from "node:test";
import assert from "node:assert/strict";

import { CHAVE_DA_ORIGEM, VALIDADE_DA_ORIGEM_MS, anuncioDaUrl, lerCookie, lerGuardada, origemDaAberturaDireta, origemDaVisita, proximaOrigem, referrerDeFora, type OrigemGuardada, chaveDaOrigem, cookiesDaVisita } from "./origem";

const AGORA = Date.UTC(2026, 11, 7, 12, 0, 0);
const DIA = 24 * 60 * 60 * 1000;
const ANUNCIO = "https://loja-exemplo.com.br/kit?utm_source=meta&utm_campaign=verao&fbclid=AbC_123-x.y";
const SEM_UTM = { source: null, medium: null, campaign: null, content: null, term: null };

function guardada(extra: Partial<OrigemGuardada> = {}): OrigemGuardada {
  return {
    v: 1,
    em: AGORA - 10 * DIA,
    entrada: "https://loja-exemplo.com.br/",
    referrer: "https://www.google.com/",
    utm: { ...SEM_UTM, source: "google" },
    fbclid: null,
    gclid: "Cj0KCQ",
    ...extra,
  };
}

test("constantes do índice", () => {
  assert.equal(CHAVE_DA_ORIGEM, "girumo_chat_origem");
  assert.equal(VALIDADE_DA_ORIGEM_MS, 90 * DIA);
});

test("anuncioDaUrl lê utm_*, fbclid e gclid, e devolve null sem nenhum", () => {
  assert.deepEqual(anuncioDaUrl(ANUNCIO), {
    utm: { ...SEM_UTM, source: "meta", campaign: "verao" },
    fbclid: "AbC_123-x.y",
    gclid: null,
  });
  assert.equal(anuncioDaUrl("https://loja-exemplo.com.br/kit?cor=azul"), null);
  assert.equal(anuncioDaUrl("https://loja-exemplo.com.br/kit?utm_source="), null);
  assert.equal(anuncioDaUrl("não é url"), null);
  const longo = anuncioDaUrl(`https://loja-exemplo.com.br/?utm_term=${"a".repeat(500)}`);
  assert.equal(longo?.utm.term?.length, 200);
});

test("primeira visita sem anúncio guarda só entrada e referrer", () => {
  const r = proximaOrigem(null, { href: "https://loja-exemplo.com.br/", referrer: "https://www.instagram.com/", agora: AGORA });
  assert.equal(r.gravar, true);
  assert.deepEqual(r.origem, {
    v: 1,
    em: AGORA,
    entrada: "https://loja-exemplo.com.br/",
    referrer: "https://www.instagram.com/",
    utm: SEM_UTM,
    fbclid: null,
    gclid: null,
  });
  const semReferrer = proximaOrigem(null, { href: "https://loja-exemplo.com.br/", referrer: "", agora: AGORA });
  assert.equal(semReferrer.origem.referrer, null);
});

test("visita sem anúncio mantém o guardado; anúncio novo regrava; o mesmo anúncio não", () => {
  const g = guardada();
  assert.deepEqual(proximaOrigem(g, { href: "https://loja-exemplo.com.br/sobre", referrer: "", agora: AGORA }), {
    origem: g,
    gravar: false,
  });
  const novo = proximaOrigem(g, { href: ANUNCIO, referrer: "https://l.facebook.com/", agora: AGORA });
  assert.equal(novo.gravar, true);
  assert.equal(novo.origem.em, AGORA);
  assert.equal(novo.origem.fbclid, "AbC_123-x.y");
  assert.equal(novo.origem.gclid, null);
  assert.equal(novo.origem.entrada, "https://loja-exemplo.com.br/kit");
  // Recarga da mesma página de anúncio: o carimbo do clique fica.
  const recarga = proximaOrigem(novo.origem, { href: ANUNCIO, referrer: "", agora: AGORA + DIA });
  assert.equal(recarga.gravar, false);
  assert.equal(recarga.origem.em, AGORA);
});

test("lerGuardada recusa torto, versão errada, futuro e vencido", () => {
  const g = guardada();
  assert.deepEqual(lerGuardada(JSON.stringify(g), AGORA), g);
  assert.equal(lerGuardada(null, AGORA), null);
  assert.equal(lerGuardada("{", AGORA), null);
  assert.equal(lerGuardada("[]", AGORA), null);
  assert.equal(lerGuardada(JSON.stringify({ ...g, v: 2 }), AGORA), null);
  assert.equal(lerGuardada(JSON.stringify({ ...g, em: AGORA + 1 }), AGORA), null);
  assert.equal(lerGuardada(JSON.stringify({ ...g, em: AGORA - 90 * DIA }), AGORA), null);
  assert.notEqual(lerGuardada(JSON.stringify({ ...g, em: AGORA - 90 * DIA + 1 }), AGORA), null);
  // Campo de tipo errado vira null; texto grande é cortado.
  const torto = lerGuardada(JSON.stringify({ ...g, gclid: 42, entrada: "x".repeat(5000) }), AGORA);
  assert.equal(torto?.gclid, null);
  assert.equal(torto?.entrada?.length, 1000);
});

test("lerCookie acha o nome exato e decodifica", () => {
  const c = "a=1; _fbp=fb.1.1700000000000.123456789; x_fbc=errado; _fbc=fb.1.1700000000000.Ab%2DC";
  assert.equal(lerCookie(c, "_fbp"), "fb.1.1700000000000.123456789");
  assert.equal(lerCookie(c, "_fbc"), "fb.1.1700000000000.Ab-C");
  assert.equal(lerCookie(c, "_ga"), null);
  assert.equal(lerCookie("", "_fbc"), null);
  assert.equal(lerCookie("_fbc=%E0%A4%A", "_fbc"), "%E0%A4%A");
});

test("origemDaVisita: cookie _fbc primeiro, senão monta do fbclid com o carimbo do clique", () => {
  const g = guardada({ fbclid: "AbC123", gclid: null });
  const sem = origemDaVisita(g, { pagina: "https://loja-exemplo.com.br/kit", cookies: "_fbp=fb.1.1700000000000.42" });
  assert.equal(sem.pagina, "https://loja-exemplo.com.br/kit");
  assert.equal(sem.entrada, g.entrada);
  assert.equal(sem.fbc, `fb.1.${g.em}.AbC123`);
  assert.equal(sem.fbp, "fb.1.1700000000000.42");
  const com = origemDaVisita(g, { pagina: "https://loja-exemplo.com.br/", cookies: "_fbc=fb.1.1690000000000.Outro" });
  assert.equal(com.fbc, "fb.1.1690000000000.Outro");
  assert.equal(com.fbp, null);
});

test("origemDaVisita: fbc e fbp fora do formato do Meta saem null", () => {
  const g = guardada({ fbclid: "tem espaço" });
  const o = origemDaVisita(g, { pagina: "https://loja-exemplo.com.br/", cookies: "_fbc=lixo; _fbp=fb.1.x.1" });
  assert.equal(o.fbc, null);
  assert.equal(o.fbp, null);
  assert.equal(o.fbclid, "tem espaço");
});

test("origemDaVisita respeita os tetos das mensagens", () => {
  const o = origemDaVisita(guardada(), { pagina: `https://loja-exemplo.com.br/${"p".repeat(3000)}`, cookies: "" });
  assert.equal(o.pagina?.length, 1000);
});

test("URL da página, de entrada e referrer saem sem query, fragmento e userinfo", () => {
  const r = proximaOrigem(null, {
    href: "https://ana:pw@loja-exemplo.com.br/entrar?token=abc&utm_source=email#access_token=x",
    referrer: "https://busca.exemplo/?q=ana%40exemplo.com",
    agora: AGORA,
  });
  assert.equal(r.origem.entrada, "https://loja-exemplo.com.br/entrar");
  assert.equal(r.origem.referrer, "https://busca.exemplo/");
  assert.equal(r.origem.utm.source, "email");
  const o = origemDaVisita(r.origem, { pagina: "https://loja-exemplo.com.br/kit?email=a%40b.c#x", cookies: "" });
  assert.equal(o.pagina, "https://loja-exemplo.com.br/kit");
  assert.equal(proximaOrigem(null, { href: "nao e url", referrer: "", agora: AGORA }).origem.entrada, null);
});

test("?src= conta como link marcado e vira utm.source", () => {
  const a = anuncioDaUrl("https://loja-exemplo.com.br/?src=insta-bio");
  assert.ok(a);
  assert.equal(a.utm.source, "insta-bio");
});

const SEM_MARCA = () => guardada({ utm: { ...SEM_UTM }, gclid: null, fbclid: null, referrer: "https://busca.exemplo/" });
const PAGINA = "https://loja-exemplo.com.br/kit";

test("guardada sem marca + visita de outro site regrava como orgânica nova", () => {
  const r = proximaOrigem(SEM_MARCA(), { href: PAGINA + "?x=1", referrer: "https://www.google.com/busca?q=ana", agora: AGORA });
  assert.equal(r.gravar, true);
  assert.equal(r.origem.referrer, "https://www.google.com/busca");
  assert.equal(r.origem.entrada, PAGINA);
  assert.equal(r.origem.em, AGORA);
  assert.deepEqual(r.origem.utm, SEM_UTM);
  assert.equal(r.origem.fbclid, null);
  assert.equal(r.origem.gclid, null);
});

test("mesmo referrer de novo não regrava", () => {
  const g = SEM_MARCA();
  const r = proximaOrigem(g, { href: PAGINA, referrer: "https://busca.exemplo/?q=1", agora: AGORA });
  assert.equal(r.gravar, false);
  assert.equal(r.origem, g);
});

test("navegação interna e referrer vazio não regravam", () => {
  for (const referrer of [
    "https://loja-exemplo.com.br/outra",
    "https://www.loja-exemplo.com.br/",
    "https://checkout.loja-exemplo.com.br/pagar",
    "",
  ]) {
    const r = proximaOrigem(SEM_MARCA(), { href: PAGINA, referrer, agora: AGORA });
    assert.equal(r.gravar, false, referrer);
  }
});

test("guardada marcada (utm, fbclid ou gclid) nunca é regravada por visita orgânica", () => {
  const casos = [
    guardada({ utm: { ...SEM_UTM, medium: "cpc" }, fbclid: null, gclid: null }),
    guardada({ utm: { ...SEM_UTM }, fbclid: "AbC", gclid: null }),
    guardada({ utm: { ...SEM_UTM }, fbclid: null, gclid: "Cj0" }),
  ];
  for (const g of casos) {
    const r = proximaOrigem(g, { href: PAGINA, referrer: "https://www.google.com/", agora: AGORA });
    assert.equal(r.gravar, false);
    assert.equal(r.origem.em, g.em);
  }
});

test("referrerDeFora", () => {
  const h = "https://loja-exemplo.com.br/kit";
  assert.equal(referrerDeFora("https://www.google.com/", h), true);
  assert.equal(referrerDeFora("https://WWW.Loja-Exemplo.com.br/x", h), false);
  assert.equal(referrerDeFora("https://pagar.loja-exemplo.com.br/", h), false);
  assert.equal(referrerDeFora("https://loja-exemplo.com.br/", "https://www.loja-exemplo.com.br/a"), false);
  assert.equal(referrerDeFora("https://outraloja-exemplo.com.br/", h), true);
  assert.equal(referrerDeFora("", h), false);
  assert.equal(referrerDeFora("android-app://com.google", h), false);
  assert.equal(referrerDeFora("torto", h), false);
});

test("origemDaAberturaDireta lê UTMs e gclid da própria URL, sem query na página", () => {
  const o = origemDaAberturaDireta(
    "https://loja-exemplo.com.br/chat?utm_source=meta&utm_medium=cpc&gclid=Cj0KCQ&email=a%40b.c",
    "https://www.google.com/busca?q=ana",
  );
  assert.equal(o.pagina, "https://loja-exemplo.com.br/chat");
  assert.equal(o.entrada, "https://loja-exemplo.com.br/chat");
  assert.equal(o.referrer, "https://www.google.com/busca");
  assert.equal(o.utm.source, "meta");
  assert.equal(o.utm.medium, "cpc");
  assert.equal(o.gclid, "Cj0KCQ");
  assert.equal(o.fbc, null);
  assert.equal(o.fbp, null);
  const v = origemDaAberturaDireta("https://loja-exemplo.com.br/chat", "");
  assert.equal(v.utm.source, null);
  assert.equal(v.referrer, null);
  assert.equal(v.gclid, null);
});

test("na Girumo o host é de todas as lojas: a origem é guardada por chat e o _fbc de outra loja não vale", () => {
  assert.equal(chaveDaOrigem("gw_aaaaaaaaaaaaaaaa", false), CHAVE_DA_ORIGEM);
  assert.equal(chaveDaOrigem("gw_aaaaaaaaaaaaaaaa", true), `${CHAVE_DA_ORIGEM}_gw_aaaaaaaaaaaaaaaa`);
  const cookies = "a=1; _fbc=fb.1.1.DE_OUTRA; _fbp=fb.1.1.NAVEGADOR";
  assert.equal(cookiesDaVisita(cookies, false), cookies);
  const limpos = cookiesDaVisita(cookies, true);
  assert.equal(lerCookie(limpos, "_fbc"), null);
  assert.equal(lerCookie(limpos, "_fbp"), "fb.1.1.NAVEGADOR");
});
