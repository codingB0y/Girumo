import assert from "node:assert/strict";
import { test } from "node:test";
import type { CustomDomain } from "@/lib/stores/custom-domains";
import { customLinkOrigin, textoDoProblema, toDominioView } from "./view";

test("visão do domínio traz o estado e os dois registros, sem campos internos", () => {
  const view = toDominioView({
    id: "id-1",
    tenantId: "loja-a",
    hostname: "links.loja.com.br",
    verificationToken: "tok",
    status: "pending",
    lastError: "txt",
    checkedAt: "2026-10-04T12:00:00.000Z",
    verifiedAt: null,
    purpose: "links",
    aliasHostname: null,
    frontPaths: null,
  });
  assert.deepEqual(view, {
    hostname: "links.loja.com.br",
    status: "pending",
    problema: "txt",
    verificadoEm: null,
    registros: [
      { tipo: "CNAME", nome: "links.loja.com.br", valor: "cname.vercel-dns.com" },
      { tipo: "TXT", nome: "_girumo-verify.links.loja.com.br", valor: "girumo-verify=tok" },
    ],
  });
  assert.equal("tenantId" in view, false);
});

test("problema vira frase para o lojista; código desconhecido não", () => {
  assert.match(textoDoProblema("txt") ?? "", /TXT/);
  assert.match(textoDoProblema("dns") ?? "", /CNAME/);
  assert.equal(textoDoProblema(null), null);
  assert.equal(textoDoProblema("toString"), null);
  assert.equal(textoDoProblema("qualquer"), null);
});

test("origem dos links só com domínio ativo", () => {
  assert.equal(customLinkOrigin({ dominio: { hostname: "links.loja.com.br", status: "active" } }), "https://links.loja.com.br");
  assert.equal(customLinkOrigin({ dominio: { hostname: "links.loja.com.br", status: "pending" } }), null);
  assert.equal(customLinkOrigin({ habilitado: false, dominio: null }), null);
  assert.equal(customLinkOrigin(null), null);
});

test("visão do domínio do site: só o TXT da raiz e o par; o A e o CNAME vêm da verificação", () => {
  const site: CustomDomain = {
    id: "id-1",
    tenantId: "loja-a", hostname: "loja-exemplo.com.br", aliasHostname: "www.loja-exemplo.com.br", purpose: "site",
    verificationToken: "tok", status: "pending", lastError: null, checkedAt: null, verifiedAt: null, frontPaths: null,
  };
  const view = toDominioView(site);
  assert.equal(view.par, "www.loja-exemplo.com.br");
  assert.deepEqual(view.registros, [{ tipo: "TXT", nome: "_girumo-verify.loja-exemplo.com.br", valor: "girumo-verify=tok" }]);
  assert.equal("frente" in view, false);
  for (const frontPaths of [[], ["/comprar"]]) assert.deepEqual(toDominioView({ ...site, frontPaths }), { ...view, frente: frontPaths });
});

test("o problema do site tem frase própria onde muda o que fazer", () => {
  assert.match(textoDoProblema("dns", "site") ?? "", /Verificar agora/);
  assert.match(textoDoProblema("em-uso", "site") ?? "", /domínio de links/);
  assert.equal(textoDoProblema("txt", "site"), textoDoProblema("txt"));
  assert.equal(textoDoProblema("toString", "site"), null);
});
