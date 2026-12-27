import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import {
  activeDomainsAt,
  claimCustomDomain,
  deleteCustomDomain,
  getActiveDomainTenant,
  getCustomDomain,
  levarEnderecoNaFrente,
  saveVerification,
} from "./custom-domains";

// PostgREST falso: o supabase-js real roda e só a rede é trocada.
type Pedido = { metodo: string; url: URL; corpo: unknown };
const pedidos: Pedido[] = [];
let resposta: { status: number; corpo: unknown } = { status: 200, corpo: [] };
/** Respostas em ordem, para quem lê e grava mais de uma vez; vazia, vale `resposta`. */
const fila: (typeof resposta)[] = [];

const postgrest = createServer((req, res) => {
  let bruto = "";
  req.on("data", (pedaco) => {
    bruto += pedaco;
  });
  req.on("end", () => {
    pedidos.push({
      metodo: req.method ?? "GET",
      url: new URL(req.url ?? "/", "http://postgrest.falso"),
      corpo: bruto ? JSON.parse(bruto) : undefined,
    });
    const agora = fila.shift() ?? resposta;
    res.statusCode = agora.status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(agora.corpo));
  });
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  const { port } = postgrest.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});

after(() => {
  postgrest.close();
});

beforeEach(() => {
  pedidos.length = 0;
  fila.length = 0;
});

const LINHA = {
  id: "id-links",
  tenant_id: "loja-a",
  hostname: "links.loja.com.br",
  verification_token: "tok",
  status: "pending",
  last_error: null,
  checked_at: null,
  verified_at: null,
  purpose: "links",
  alias_hostname: null as string | null,
  front_paths: null as string[] | null,
};
const DO_SITE = { ...LINHA, id: "id-site", hostname: "loja.com.br", alias_hostname: "www.loja.com.br", purpose: "site", verification_token: "tok-site" };

function filtros(url: URL): Record<string, string> {
  return Object.fromEntries([...url.searchParams].filter(([k]) => k !== "select"));
}

test("lê o domínio da conta filtrando pelo tenant", async () => {
  resposta = { status: 200, corpo: [LINHA] };
  const d = await getCustomDomain("loja-a", "links");
  assert.equal(d?.hostname, "links.loja.com.br");
  assert.equal(d?.verificationToken, "tok");
  assert.equal(pedidos[0].url.pathname, "/rest/v1/custom_domains");
  assert.deepEqual(filtros(pedidos[0].url), { tenant_id: "eq.loja-a" });
});

test("com os dois domínios, cada uso lê o seu", async () => {
  for (const corpo of [[LINHA, DO_SITE], [DO_SITE, LINHA]]) {
    resposta = { status: 200, corpo };
    assert.equal((await getCustomDomain("loja-a", "links"))?.hostname, "links.loja.com.br");
    const site = await getCustomDomain("loja-a", "site");
    assert.deepEqual([site?.hostname, site?.aliasHostname, site?.purpose, site?.frontPaths], ["loja.com.br", "www.loja.com.br", "site", null]);
  }
  for (const front_paths of [[], ["/comprar"]]) {
    resposta = { status: 200, corpo: [{ ...DO_SITE, front_paths }] };
    assert.deepEqual((await getCustomDomain("loja-a", "site"))?.frontPaths, front_paths);
  }
  resposta = { status: 200, corpo: [DO_SITE] };
  assert.equal(await getCustomDomain("loja-a", "links"), null);
});

test("banco ainda sem a coluna `purpose` (deploy antes da migração): os links seguem no ar", async () => {
  const antiga: Partial<typeof LINHA> = { ...LINHA, status: "active" };
  delete antiga.purpose;
  delete antiga.alias_hostname;
  resposta = { status: 200, corpo: [antiga] };
  assert.equal((await getCustomDomain("loja-a", "links"))?.hostname, "links.loja.com.br");
  assert.equal(await getCustomDomain("loja-a", "site"), null);
  assert.equal(await getActiveDomainTenant("links.loja.com.br"), "loja-a");
  // Pedir uma coluna que não existe daria erro no banco: as leituras do caminho vivo não nomeiam a nova.
  for (const p of pedidos) assert.doesNotMatch(p.url.search, /purpose|alias_hostname/);
});

test("banco ainda sem `front_paths` (deploy antes da migração): lê como loja sem site na frente", async () => {
  const antiga: Partial<typeof DO_SITE> = { ...DO_SITE };
  delete antiga.front_paths;
  resposta = { status: 200, corpo: [antiga] };
  assert.equal((await getCustomDomain("loja-a", "site"))?.frontPaths, null);
  assert.doesNotMatch(pedidos[0].url.search, /front_paths/);
});

test("domínio do site ativo não é domínio de links: não serve /r, bio nem rastreio", async () => {
  resposta = { status: 200, corpo: [{ ...DO_SITE, status: "active" }] };
  assert.equal(await getActiveDomainTenant("loja.com.br"), null);
});

test("quem está ativo no endereço: com e sem www, em qualquer conta", async () => {
  resposta = { status: 200, corpo: [{ ...DO_SITE, status: "active" }] };
  for (const host of ["loja.com.br", "www.loja.com.br"]) {
    assert.deepEqual(await activeDomainsAt(host), [
      { tenantId: "loja-a", purpose: "site", hostname: "loja.com.br", aliasHostname: "www.loja.com.br" },
    ]);
    assert.deepEqual(filtros(pedidos.pop()!.url), { hostname: "in.(loja.com.br,www.loja.com.br)", status: "eq.active" });
  }
});

test("remover apaga só aquela linha, com a loja no filtro", async () => {
  resposta = { status: 200, corpo: [] };
  await deleteCustomDomain({ tenantId: "loja-a", id: "id-site" });
  assert.equal(pedidos[0].metodo, "DELETE");
  assert.deepEqual(filtros(pedidos[0].url), { tenant_id: "eq.loja-a", id: "eq.id-site" });
});

test("dono do host: só linha ativa, filtrando pelo host", async () => {
  resposta = { status: 200, corpo: [{ tenant_id: "loja-a" }] };
  assert.equal(await getActiveDomainTenant("links.loja.com.br"), "loja-a");
  assert.deepEqual(filtros(pedidos[0].url), { hostname: "eq.links.loja.com.br", status: "eq.active" });
});

test("host desconhecido ou pendente: null", async () => {
  resposta = { status: 200, corpo: [] };
  assert.equal(await getActiveDomainTenant("x.loja.com.br"), null);
});

test("cadastro grava pendente com o token", async () => {
  resposta = { status: 201, corpo: LINHA };
  assert.deepEqual(await claimCustomDomain("loja-a", { purpose: "links", hostname: "links.loja.com.br", aliasHostname: null }, "tok"), {
    ok: true,
    domain: {
      id: "id-links",
      tenantId: "loja-a",
      hostname: "links.loja.com.br",
      verificationToken: "tok",
      status: "pending",
      lastError: null,
      checkedAt: null,
      verifiedAt: null,
      purpose: "links",
      aliasHostname: null,
      frontPaths: null,
    },
  });
  assert.equal(pedidos[0].metodo, "POST");
  assert.deepEqual(pedidos[0].corpo, {
    tenant_id: "loja-a",
    hostname: "links.loja.com.br",
    verification_token: "tok",
    status: "pending",
  });
});

test("cadastro do site leva o par", async () => {
  resposta = { status: 201, corpo: DO_SITE };
  const r = await claimCustomDomain("loja-a", { purpose: "site", hostname: "loja.com.br", aliasHostname: "www.loja.com.br" }, "tok-site");
  assert.equal(r.ok && r.domain.aliasHostname, "www.loja.com.br");
  const corpo = pedidos[0].corpo as Record<string, unknown>;
  assert.deepEqual([corpo.purpose, corpo.alias_hostname], ["site", "www.loja.com.br"]);
});

test("segundo domínio do mesmo uso na conta: exists", async () => {
  resposta = {
    status: 409,
    corpo: { code: "23505", message: 'duplicate key value violates unique constraint "custom_domains_tenant_purpose_unique"', details: null, hint: null },
  };
  assert.deepEqual(await claimCustomDomain("loja-a", { purpose: "links", hostname: "outro.loja.com.br", aliasHostname: null }, "tok"), { ok: false, reason: "exists" });
});

test("ativar host já ativo em outra conta: taken, com filtro de tenant e só linha pendente no update", async () => {
  resposta = {
    status: 409,
    corpo: { code: "23505", message: 'duplicate key value violates unique constraint "custom_domains_hostname_ativo"', details: null, hint: null },
  };
  assert.deepEqual(await saveVerification({ tenantId: "loja-a", id: "id-links" }, { status: "active", lastError: null }), { ok: false, reason: "taken" });
  assert.equal(pedidos[0].metodo, "PATCH");
  assert.deepEqual(filtros(pedidos[0].url), { tenant_id: "eq.loja-a", id: "eq.id-links", status: "eq.pending" });
});

test("verificação pendente grava o problema e não marca verified_at", async () => {
  resposta = { status: 200, corpo: [{ ...LINHA, last_error: "txt", checked_at: "2026-10-04T12:00:00.000Z" }] };
  const r = await saveVerification({ tenantId: "loja-a", id: "id-links" }, { status: "pending", lastError: "txt" });
  assert.equal(r.ok, true);
  const corpo = pedidos[0].corpo as Record<string, unknown>;
  assert.equal(corpo.status, "pending");
  assert.equal(corpo.last_error, "txt");
  assert.equal(corpo.verified_at, null);
  assert.equal(typeof corpo.checked_at, "string");
  // Verificar só promove: nunca rebaixa uma linha que outra verificação ativou.
  assert.deepEqual(filtros(pedidos[0].url), { tenant_id: "eq.loja-a", id: "eq.id-links", status: "eq.pending" });
});

test("ativação marca verified_at", async () => {
  resposta = { status: 200, corpo: [{ ...LINHA, status: "active", verified_at: "2026-10-04T12:00:00.000Z" }] };
  const r = await saveVerification({ tenantId: "loja-a", id: "id-links" }, { status: "active", lastError: null });
  assert.equal(r.ok && r.domain.status, "active");
  assert.equal(typeof (pedidos[0].corpo as Record<string, unknown>).verified_at, "string");
});

test("domínio apagado no meio da verificação: gone", async () => {
  resposta = { status: 200, corpo: [] };
  assert.deepEqual(await saveVerification({ tenantId: "loja-a", id: "id-links" }, { status: "pending", lastError: "txt" }), { ok: false, reason: "gone" });
});

const lida = (front_paths: string[] | null) => ({ status: 200, corpo: [{ ...DO_SITE, front_paths }] });
const GRAVOU = { status: 200, corpo: [{ id: "id-site" }] };
const NAO_GRAVOU = { status: 200, corpo: [] };
const gravadas = () => pedidos.filter((p) => p.metodo === "PATCH");

test("endereço novo na frente: acrescenta sem tirar o antigo, na loja, no site e só sobre o que leu", async () => {
  fila.push(lida(["/comprar", "/comprar/*"]), GRAVOU);
  await levarEnderecoNaFrente("loja-a", "/comprar", "/loja");
  assert.deepEqual(gravadas().map((p) => p.corpo), [{ front_paths: ["/comprar", "/comprar/*", "/loja", "/loja/*"] }]);
  assert.deepEqual(filtros(gravadas()[0].url), { tenant_id: "eq.loja-a", purpose: "eq.site", front_paths: "eq.{/comprar,/comprar/*}" });
});

test("sem site na frente, ou endereço que não era dele: nada é gravado", async () => {
  for (const front_paths of [null, [], ["/vip"]]) {
    resposta = lida(front_paths);
    await levarEnderecoNaFrente("loja-a", "/comprar", "/loja");
  }
  assert.deepEqual(gravadas(), []);
});

test("a lista mudou no meio: lê de novo e grava por cima da nova, uma vez só", async (t) => {
  const ditos: unknown[] = [];
  t.mock.method(console, "error", (...a: unknown[]) => void ditos.push(...a));
  fila.push(lida(["/comprar"]), NAO_GRAVOU, lida(["/comprar", "/outra"]), GRAVOU);
  await levarEnderecoNaFrente("loja-a", "/comprar", "/loja");
  assert.deepEqual(gravadas().at(-1)?.corpo, { front_paths: ["/comprar", "/outra", "/loja"] });
  assert.equal(filtros(gravadas().at(-1)!.url).front_paths, "eq.{/comprar,/outra}");
  assert.deepEqual(ditos, []);

  pedidos.length = 0;
  fila.push(lida(["/comprar"]), NAO_GRAVOU, lida(["/comprar"]), NAO_GRAVOU);
  await levarEnderecoNaFrente("loja-a", "/comprar", "/loja");
  assert.equal(gravadas().length, 2);
  assert.deepEqual(ditos, ["[site] endereço na frente loja-a: não gravado"]);
});

test("teto de 100 do banco: entra o que cabe, e o resto só vai para o log", async (t) => {
  const ditos: unknown[] = [];
  t.mock.method(console, "error", (...a: unknown[]) => void ditos.push(...a));
  const cheia = (n: number) => ["/comprar", "/comprar/*", ...Array.from({ length: n - 2 }, (_, i) => `/p${i}`)];
  fila.push(lida(cheia(100)));
  await levarEnderecoNaFrente("loja-a", "/comprar", "/loja");
  assert.deepEqual(gravadas(), []);
  fila.push(lida(cheia(99)), GRAVOU);
  await levarEnderecoNaFrente("loja-a", "/comprar", "/loja");
  assert.deepEqual(gravadas()[0].corpo, { front_paths: [...cheia(99), "/loja"] });
  assert.deepEqual(ditos, Array(2).fill("[site] endereço na frente loja-a: lista cheia"));
});

test("erro do banco, na leitura ou na escrita: não lança, e o log não leva dado da loja", async (t) => {
  const ditos: unknown[] = [];
  t.mock.method(console, "error", (...a: unknown[]) => void ditos.push(...a));
  const erro = { status: 500, corpo: { code: "23514", message: "Failing row contains (loja-exemplo.com.br)" } };
  for (const respostas of [[erro], [lida(["/comprar"]), erro]]) {
    fila.push(...respostas);
    await levarEnderecoNaFrente("loja-a", "/comprar", "/loja");
  }
  assert.deepEqual(ditos, Array(2).fill("[site] endereço na frente loja-a: não gravado"));
});
