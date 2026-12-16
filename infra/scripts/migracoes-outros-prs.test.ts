import assert from "node:assert/strict";
import test from "node:test";
import { diffAssinaturas } from "./check-schema-drift";
import { buscarObjetosDeOutrosPrs, objetosDoSql, prsAlheios } from "./migracoes-outros-prs";

const REPO = "dono/repo";

test("le tabelas e funcoes criadas, alteradas ou apagadas", () => {
  const sql = `
    -- alter table public.comentada add x int;
    /* drop table public.bloco; */
    create table if not exists public.nova (id uuid references public.tenants(id));
    ALTER TABLE ONLY "public"."ig_runs" add column y int;
    create or replace function public.move_card(a text) returns void language sql as $$ select 1 from plans $$;
    drop function if exists antiga(text);`;
  assert.deepEqual(
    [...objetosDoSql(sql)].sort(),
    ["f|antiga", "f|move_card", "t|ig_runs", "t|nova"],
  );
});

test("PR de fork e o proprio PR nao contam", () => {
  const pull = (number: number, full_name: string | null) => ({
    number,
    head: { repo: full_name ? { full_name } : null },
  });
  const pulls = [pull(1, REPO), pull(2, "estranho/repo"), pull(3, REPO), pull(4, null)];
  assert.deepEqual(prsAlheios(pulls, REPO, 3), [1]);
  assert.deepEqual(prsAlheios(pulls, REPO, null), [1, 3]);
});

test("tolera so o objeto do outro PR; drift de verdade continua REPROVANDO", () => {
  const prod = { "t|ig_runs": "a", "t|plans": "a", "f|move_card(text)": "a" };
  const dev = { "t|ig_runs": "b", "t|plans": "b", "f|move_card(text, text)": "b" };
  const r = diffAssinaturas(prod, dev, [], new Map([["t|ig_runs", 677], ["f|move_card", 677]]));
  assert.deepEqual(r.bloqueantes.map((d) => d.objeto), ["t|plans"]);
  assert.equal(r.toleradas.length, 3);
  assert.match(r.toleradas[0].detalhe, /#677/);
});

test("sem token nao consulta nada, e o gate fica estrito", async () => {
  assert.equal((await buscarObjetosDeOutrosPrs({ GITHUB_REPOSITORY: REPO } as NodeJS.ProcessEnv)).size, 0);
});
