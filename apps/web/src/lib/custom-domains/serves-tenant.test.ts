import assert from "node:assert/strict";
import { test } from "node:test";
import { hostServesTenant } from "./serves-tenant";

type Deps = NonNullable<Parameters<typeof hostServesTenant>[2]>;
const DOMAINS: Record<string, Awaited<ReturnType<Deps["domain"]>>> = {
  "links.loja-a.com.br": { tenantId: "loja-a", purpose: "links" },
  "loja-a.com.br": { tenantId: "loja-a", purpose: "site" },
};
function deps(siteEnabled = true) {
  const calls: string[] = [];
  const d: Deps = {
    domain: async (h) => (calls.push(h), DOMAINS[h] ?? null),
    siteEnabled: async (t) => (calls.push(`site:${t}`), siteEnabled),
  };
  return { d, calls };
}

test("host do Girumo serve qualquer tenant sem consultar o banco", async () => {
  const { d, calls } = deps();
  assert.equal(await hostServesTenant("app.girumo.com.br", "loja-a", d), true);
  assert.equal(await hostServesTenant("localhost", "loja-b", d), true);
  assert.deepEqual(calls, []);
});

test("domínio de links serve só o próprio tenant, com uma consulta só", async () => {
  const { d, calls } = deps(false);
  assert.equal(await hostServesTenant("Links.Loja-A.com.br", "loja-a", d), true);
  assert.deepEqual(calls, ["links.loja-a.com.br"]);
  assert.equal(await hostServesTenant("links.loja-a.com.br", "loja-b", d), false);
  assert.equal(await hostServesTenant("desconhecido.loja.com.br", "loja-a", d), false);
});

test("domínio do site serve só o próprio tenant, e só com as páginas prontas liberadas", async () => {
  assert.equal(await hostServesTenant("loja-a.com.br", "loja-a", deps().d), true);
  assert.equal(await hostServesTenant("loja-a.com.br", "loja-b", deps().d), false);
  assert.equal(await hostServesTenant("loja-a.com.br", "loja-a", deps(false).d), false);
});

test("erro na consulta nega", async (t) => {
  t.mock.method(console, "error", () => {});
  const domain: Deps["domain"] = async () => {
    throw new Error("banco fora");
  };
  assert.equal(await hostServesTenant("links.loja-a.com.br", "loja-a", { ...deps().d, domain }), false);
});
