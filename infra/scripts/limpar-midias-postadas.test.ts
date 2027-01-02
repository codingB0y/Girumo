import assert from "node:assert/strict";
import test from "node:test";

import {
  SQL_CANDIDATAS,
  emLotes,
  escolherChave,
  executar,
  lerCandidatas,
  resumir,
  sqlApagarUploads,
  type Candidata,
} from "./limpar-midias-postadas.ts";

const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";
const U1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const U2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const U3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const linha = (tenant: string, upload: string, arquivo: string, tamanho = 1048576) => ({
  name: `${tenant}/media/${arquivo}.mp4`,
  upload_id: upload,
  tenant_id: tenant,
  tamanho: String(tamanho),
});

test("lerCandidatas aceita caminho de midia da propria loja", () => {
  const [c] = lerCandidatas([linha(T1, U1, U1)]);
  assert.equal(c.tenantId, T1);
  assert.equal(c.tamanho, 1048576);
});

test("lerCandidatas recusa caminho de outra loja, LP ou fora do formato", () => {
  assert.throws(() => lerCandidatas([{ ...linha(T1, U1, U1), tenant_id: T2 }]));
  assert.throws(() => lerCandidatas([{ ...linha(T1, U1, U1), name: `${T1}/lp/${U1}.png` }]));
  assert.throws(() => lerCandidatas([{ ...linha(T1, U1, U1), name: `${T1}/media/../x.mp4` }]));
  assert.throws(() => lerCandidatas([{ ...linha(T1, U1, U1), upload_id: "1; drop table x" }]));
});

test("sqlApagarUploads filtra por tenant_id e so leva as linhas da loja", () => {
  const cands = lerCandidatas([linha(T1, U1, U1), linha(T2, U2, U2)]);
  const sql = sqlApagarUploads(T1, cands);
  assert.match(sql, new RegExp(`tenant_id = '${T1}'::uuid`));
  assert.match(sql, /kind::text = 'media'/);
  assert.ok(sql.includes(U1));
  assert.ok(!sql.includes(U2));
});

test("resumir nao vaza id de loja nem caminho", () => {
  const cands = lerCandidatas([linha(T1, U1, U1), linha(T1, U2, U2), linha(T2, U3, U3)]);
  const texto = resumir(cands).join("\n");
  assert.ok(!texto.includes(T1.slice(0, 8)) && !texto.includes(T2.slice(0, 8)));
  assert.match(texto, /total: 3 arquivo\(s\), 3\.0 MB/);
});

test("emLotes respeita o tamanho", () => {
  assert.deepEqual(emLotes([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test("escolherChave prefere service_role legada e cai na secreta nova", () => {
  const jwt = "eyJ" + "x".repeat(40);
  const nova = "sb_secret_" + "y".repeat(30);
  assert.equal(escolherChave([{ name: "anon", api_key: "eyJanon" }, { name: "service_role", api_key: jwt }]), jwt);
  assert.equal(escolherChave([{ name: "default", type: "secret", api_key: nova }]), nova);
  assert.throws(() => escolherChave([{ name: "anon", api_key: "eyJ" + "z".repeat(40) }]));
});

test("executar so apaga linha de uploads do que o Storage confirmou", async () => {
  const cands: Candidata[] = lerCandidatas([linha(T1, U1, U1), linha(T2, U2, U2)]);
  const sqls: string[] = [];
  const saiu = await executar({
    cands,
    consultar: async (sql) => {
      sqls.push(sql);
      return [];
    },
    // Storage so confirma o primeiro arquivo (e devolve um nome que nao foi pedido).
    apagarStorage: async () => [cands[0].name, `${T2}/media/intruso.mp4`],
    log: () => {},
  });
  assert.deepEqual(saiu.map((c) => c.uploadId), [U1]);
  assert.equal(sqls.length, 1);
  assert.ok(sqls[0].includes(T1) && !sqls[0].includes(U2));
});

test("SQL de candidatas so olha midia de disparo fechada e fora de uso", () => {
  assert.match(SQL_CANDIDATAS, /u\.kind::text = 'media'/);
  assert.match(SQL_CANDIDATAS, /not in \('sent', 'failed'\)/);
  for (const tabela of ["schedules", "templates", "group_bulk_jobs", "landing_pages", "campaign_groups", "engine_commands"]) {
    assert.ok(SQL_CANDIDATAS.includes(`public.${tabela}`), tabela);
  }
  assert.match(SQL_CANDIDATAS, /E'\\n'/);
});
