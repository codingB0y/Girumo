import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActiveDomain } from "@/lib/stores/custom-domains";
import { hostsToRemoveFromVercel } from "./removal";

const LINKS = { tenantId: "loja-a", purpose: "links", hostname: "links.loja.com.br", aliasHostname: null } as const;
const SITE = { tenantId: "loja-a", purpose: "site", hostname: "loja.com.br", aliasHostname: "www.loja.com.br" } as const;
const DE_OUTRA: ActiveDomain = { ...LINKS, tenantId: "loja-b" };

test("ativo e dono é a própria conta: remove", () => {
  assert.deepEqual(hostsToRemoveFromVercel({ ...LINKS, status: "active", lastError: null }, [LINKS]), ["links.loja.com.br"]);
});

test("pendente que nunca foi verificado, ou parado no TXT: nunca pôs o host no projeto", () => {
  for (const lastError of [null, "txt"]) {
    assert.deepEqual(hostsToRemoveFromVercel({ ...LINKS, status: "pending", lastError }, []), []);
    assert.deepEqual(hostsToRemoveFromVercel({ ...SITE, status: "pending", lastError }, []), []);
  }
});

test("pendente que passou do TXT (dns) e ninguém mais usa o host: remove", () => {
  assert.deepEqual(hostsToRemoveFromVercel({ ...LINKS, status: "pending", lastError: "dns" }, []), ["links.loja.com.br"]);
});

test("pendente que passou do TXT mas outra conta tem o host ativo: não remove", () => {
  for (const lastError of ["dns", "em-uso"]) {
    assert.deepEqual(hostsToRemoveFromVercel({ ...LINKS, status: "pending", lastError }, [DE_OUTRA]), []);
  }
});

test("site ativo: sai o par e depois o principal", () => {
  assert.deepEqual(hostsToRemoveFromVercel({ ...SITE, status: "active", lastError: null }, [SITE]), ["www.loja.com.br", "loja.com.br"]);
});

test("site pendente cujo www é o domínio de links da própria loja: o de links fica no projeto", () => {
  const links: ActiveDomain = { ...LINKS, hostname: "www.loja.com.br" };
  assert.deepEqual(hostsToRemoveFromVercel({ ...SITE, status: "pending", lastError: "em-uso" }, [links]), ["loja.com.br"]);
});

test("links pendente no host que é o par do site ativo da própria loja: o par fica", () => {
  const links = { ...LINKS, hostname: "www.loja.com.br", status: "pending", lastError: "em-uso" } as const;
  assert.deepEqual(hostsToRemoveFromVercel(links, [SITE]), []);
});
