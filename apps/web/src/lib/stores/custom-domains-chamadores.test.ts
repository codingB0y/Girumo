import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { DEPS as DEPS_DO_CHAT } from "@/lib/chat/api-publica";
import { hostServesTenant } from "@/lib/custom-domains/serves-tenant";
import { linkDaCampanha, linkDoConvite } from "@/lib/ig/engine/link";
import { DEPS as DEPS_DA_LOJA } from "@/lib/rastreio/loja";
import { getActiveDomainTenant } from "@/lib/stores/custom-domains";

/**
 * Quem usa o domínio próprio, com os DOIS cadastrados e ativos: tudo de hoje continua no de links (Jornada, M14a). As
 * rotas do painel e do cadastro do site têm o mesmo caso no teste delas; `/api/dominio`, em `api/dominio/dominio.test.ts`.
 */

const base = { tenant_id: "loja-a", verification_token: "t", status: "active", last_error: null, checked_at: null, verified_at: null };
const DE_LINKS = { ...base, hostname: "links.loja-exemplo.com.br", alias_hostname: null, purpose: "links" };
const DO_SITE = { ...base, hostname: "loja-exemplo.com.br", alias_hostname: "www.loja-exemplo.com.br", purpose: "site" };
const LINK = { id: "link-1", tenant_id: "loja-a", slug: "vip", campaign_group_id: null, target_url: "x", clicks: 0, metadata: {}, created_at: "t", updated_at: "t" };
let dominios: Record<string, unknown>[] = [];
let siteLigado = true;

/** PostgREST falso que obedece aos filtros `eq.`. */
const postgrest = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://postgrest.falso");
  const tabela = url.pathname.endsWith("/custom_domains") ? dominios : url.pathname.endsWith("/tracked_links") ? [LINK]
    : url.pathname.endsWith("/tenant_settings") ? [{ tenant_id: "loja-a", site_enabled: siteLigado }] : [];
  const linhas = (tabela as Record<string, unknown>[]).filter((l) =>
    [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(l[k]) === v.slice(3)),
  );
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(linhas));
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.NEXT_PUBLIC_APP_URL = "https://app.girumo.com.br";
});
after(() => {
  postgrest.close();
});
beforeEach(() => {
  dominios = [DO_SITE, DE_LINKS];
  siteLigado = true;
});

test("Instagram: o convite e o link da campanha saem no domínio de links", async () => {
  assert.equal(await linkDoConvite("loja-a", "vip", "ref1234567"), "https://links.loja-exemplo.com.br/vip?ig=ref1234567");
  assert.equal(await linkDaCampanha("loja-a", "vip"), "https://links.loja-exemplo.com.br/vip");
  dominios = [DO_SITE];
  assert.equal(await linkDaCampanha("loja-a", "vip"), "https://app.girumo.com.br/r/vip");
});

test("Rastreio: o endereço da loja nos avisos é o de links", async () => {
  assert.equal((await DEPS_DA_LOJA.dominio("loja-a"))?.hostname, "links.loja-exemplo.com.br");
  dominios = [DO_SITE];
  assert.equal(await DEPS_DA_LOJA.dominio("loja-a"), null);
});

test("Chat do site: o destino `grupo` sai no domínio de links", async () => {
  assert.equal((await DEPS_DO_CHAT.linkDoGrupo("loja-a", "link-1"))?.dominioAtivo, "links.loja-exemplo.com.br");
  dominios = [DO_SITE];
  assert.equal((await DEPS_DO_CHAT.linkDoGrupo("loja-a", "link-1"))?.dominioAtivo, null);
});

test("Pelo host: bio e rastreio só no de links; /r, /c e /p também no do site; e a loja B não vê o da A", async () => {
  for (const host of ["links.loja-exemplo.com.br", "loja-exemplo.com.br"]) {
    assert.equal(await hostServesTenant(host, "loja-a"), true, host);
    assert.equal(await hostServesTenant(host, "loja-b"), false, host);
  }
  // É o `donoDoHost` da raiz da bio e do /rastreio.
  assert.equal(await getActiveDomainTenant("links.loja-exemplo.com.br"), "loja-a");
  assert.equal(await getActiveDomainTenant("loja-exemplo.com.br"), null);
  // O par nunca serve: a Vercel redireciona.
  assert.equal(await hostServesTenant("www.loja-exemplo.com.br", "loja-a"), false);
  siteLigado = false;
  assert.equal(await hostServesTenant("loja-exemplo.com.br", "loja-a"), false);
  assert.equal(await hostServesTenant("links.loja-exemplo.com.br", "loja-a"), true);
  dominios = [{ ...DO_SITE, status: "pending" }];
  assert.equal(await hostServesTenant("loja-exemplo.com.br", "loja-a"), false);
  assert.equal(await linkDaCampanha("loja-b", "vip"), "https://app.girumo.com.br/r/vip");
});
