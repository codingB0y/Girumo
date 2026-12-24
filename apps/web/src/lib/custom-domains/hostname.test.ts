import assert from "node:assert/strict";
import { test } from "node:test";
import { dnsRecordsFor, normalizeHostname, normalizeSiteHostname, siteOwnershipRecord } from "./hostname";

test("aceita subdomínio e limpa URL colada", () => {
  assert.deepEqual(normalizeHostname("links.sualoja.com.br"), { ok: true, hostname: "links.sualoja.com.br" });
  assert.deepEqual(normalizeHostname("  https://Links.SuaLoja.com.br/r/vip?utm=x "), { ok: true, hostname: "links.sualoja.com.br" });
  assert.deepEqual(normalizeHostname("grupos.loja.com."), { ok: true, hostname: "grupos.loja.com" });
  assert.deepEqual(normalizeHostname("vip.loja.co.uk"), { ok: true, hostname: "vip.loja.co.uk" });
});

test("recusa raiz da loja e pede subdomínio", () => {
  for (const raiz of ["sualoja.com.br", "sualoja.com", "loja.co.uk"]) {
    const r = normalizeHostname(raiz);
    assert.equal(r.ok, false, raiz);
    if (!r.ok) assert.match(r.error, /subdomínio/, raiz);
  }
});

test("recusa endereço inválido e IP", () => {
  for (const ruim of ["", "   ", "links..loja.com", "-links.loja.com", "links-.loja.com.br", "links_loja.com.br", "*.loja.com.br", "127.0.0.1", "links.loja.c0m"]) {
    assert.equal(normalizeHostname(ruim).ok, false, JSON.stringify(ruim));
  }
});

test("recusa host do próprio Girumo", () => {
  const r = normalizeHostname("app.girumo.com.br");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /Girumo/);
});

test("registros DNS: CNAME para a Vercel e TXT de posse com o token", () => {
  assert.deepEqual(dnsRecordsFor("links.sualoja.com.br", "abc123"), {
    cname: { tipo: "CNAME", nome: "links.sualoja.com.br", valor: "cname.vercel-dns.com" },
    txt: { tipo: "TXT", nome: "_girumo-verify.links.sualoja.com.br", valor: "girumo-verify=abc123" },
  });
});

test("domínio do site: a raiz com ou sem www, e o outro vira o par", () => {
  const raiz = { ok: true, hostname: "loja-exemplo.com.br", aliasHostname: "www.loja-exemplo.com.br" };
  assert.deepEqual(normalizeSiteHostname("loja-exemplo.com.br"), raiz);
  assert.deepEqual(normalizeSiteHostname(" https://Loja-Exemplo.com.br/produtos?x=1 "), raiz);
  assert.deepEqual(normalizeSiteHostname("www.loja-exemplo.com.br"), {
    ok: true,
    hostname: "www.loja-exemplo.com.br",
    aliasHostname: "loja-exemplo.com.br",
  });
  for (const host of ["loja-exemplo.com", "loja-exemplo.ind.br", "www.loja-exemplo.ind.br", "loja-exemplo.shop"]) {
    assert.equal(normalizeSiteHostname(host).ok, true, host);
  }
});

test("domínio do site: recusa subdomínio, final público, IP, lixo e host do Girumo", () => {
  for (const host of [
    "links.loja-exemplo.com.br", "links.loja-exemplo.com", "www.www.loja-exemplo.com.br", "www.www.loja-exemplo.io", "com.br", "www.com.br", "loja", "",
    "10.0.0.1", "loja_exemplo.com.br", "girumo.com.br", "www.girumo.com.br", "loja-exemplo.com.br,evil.com",
  ]) {
    assert.equal(normalizeSiteHostname(host).ok, false, host);
  }
});

test("a posse do site se prova na raiz, digitando com ou sem www", () => {
  const txt = { tipo: "TXT", nome: "_girumo-verify.loja-exemplo.com.br", valor: "girumo-verify=tok" };
  assert.deepEqual(siteOwnershipRecord("loja-exemplo.com.br", "tok"), txt);
  assert.deepEqual(siteOwnershipRecord("www.loja-exemplo.com.br", "tok"), txt);
});
