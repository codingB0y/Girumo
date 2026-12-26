import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { PLAN_CATALOG, planLabel } from "./plan-catalog";

/** O que a migração escreve em `plans` é o catálogo do código: um não muda sem o outro. */

const RAIZ = join(import.meta.dirname, "..", "..", "..", "..", "..");
const ler = (caminho: string) => readFileSync(join(RAIZ, caminho), "utf8");

/** `('CODE', 'Nome', 123, '{...}'::jsonb)` da segunda parte da migração. */
function linhasDaMigracao(sql: string) {
  return [...sql.matchAll(/\('(\w+)',\s*'([^']+)',\s*(\d+),\s*'(\{[^']+\})'::jsonb\)/g)].map(([, code, name, cents, limits]) => ({
    code,
    name,
    price_cents: Number(cents),
    limits: JSON.parse(limits) as unknown,
  }));
}

test("a migração escreve em plans o mesmo que o catálogo do código", () => {
  assert.deepEqual(
    linhasDaMigracao(ler("apps/web/supabase/migrations/20261226140000_plan_catalog_pmg.sql")),
    PLAN_CATALOG.map((p) => ({ code: p.code, name: planLabel(p), price_cents: p.priceCents, limits: { ...p.limits } })),
  );
});

test("as sementes de banco novo trazem os mesmos nomes e limites", () => {
  for (const arquivo of ["infra/seeds/202606240003_seed_plans.sql", "infra/dev-setup/04_storage_rpc_seed.sql"]) {
    const sql = ler(arquivo);
    for (const plano of PLAN_CATALOG) {
      const achado = sql.match(new RegExp(`'${plano.code}',\\s*'([^']+)',\\s*null,\\s*'(\\{[^']+\\})'::jsonb`));
      assert.ok(achado, `${arquivo} sem ${plano.code}`);
      assert.equal(achado[1], planLabel(plano), arquivo);
      assert.deepEqual(JSON.parse(achado[2]), { ...plano.limits }, arquivo);
    }
  }
});
