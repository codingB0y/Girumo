import assert from "node:assert/strict";
import { before, test } from "node:test";

import { ADMIN, servirAdmin } from "@/test/admin-falso";

/** As duas rotas da tela Encerramentos que mudam alguma coisa: a chave e os registros de acesso vencidos. */

const acesso = (dias: number) => ({ id: `ha-${dias}-dias`, accessed_at: new Date(Date.now() - dias * 86_400_000).toISOString() });
const tabelas = { store_deletion_settings: [], access_records: [acesso(400), acesso(185), acesso(183), acesso(1)] };
const mundo = servirAdmin(tabelas);
let POST: { chave: typeof import("./chave/route").POST; acessos: typeof import("./acessos/route").POST };

before(async () => {
  POST = { chave: (await import("./chave/route")).POST, acessos: (await import("./acessos/route")).POST };
});

const chave = (corpo: string) => mundo.comoAdmin(() => POST.chave(new Request("http://girumo.test/", { method: "POST", body: corpo })));
const acessos = () => mundo.comoAdmin(() => POST.acessos());

test("quem não é admin da plataforma não liga a chave nem apaga registro", async () => {
  mundo.conta = "comum";
  assert.deepEqual([(await chave('{"ligada":true}')).status, (await acessos()).status], [401, 401]);
  assert.deepEqual(mundo.escritas, []);
});

test("a chave só muda com um sim ou um não por extenso", async () => {
  for (const corpo of ["", "nada", "{}", "null", '{"ligada":"true"}', '{"ligada":1}']) assert.equal((await chave(corpo)).status, 400, corpo);
  assert.deepEqual(mundo.escritas, []);
});

test("ligar e desligar grava quem foi e quando, sempre na mesma linha", async () => {
  for (const [ligada, message] of [[true, /^Chave ligada\.$/], [false, /^Chave desligada\. Se uma loja já estava saindo, ela ainda pode terminar;/]] as const) {
    const r = await chave(JSON.stringify({ ligada }));
    assert.equal(r.status, 200);
    assert.match(((await r.json()) as { message: string }).message, message);
  }
  const linhas = mundo.escritas.map((e) => e.corpo as Record<string, unknown>);
  assert.deepEqual(linhas.map((l) => [l.only_row, l.automatic, l.changed_by]), [[true, true, ADMIN.id], [true, false, ADMIN.id]]);
  assert.ok(linhas.every((l) => Math.abs(Date.now() - Date.parse(String(l.changed_at))) < 60_000));
});

test("os registros de acesso com mais de 6 meses saem, e os outros ficam", async () => {
  const r = await acessos();
  assert.deepEqual([r.status, await r.json()], [200, { success: true, message: "2 registros de acesso apagados." }]);
  assert.deepEqual(mundo.escritas.map((e) => `${e.metodo} ${e.tabela}`), ["DELETE access_records"]);
});

test("banco fora: 500 sem a mensagem dele", async (t) => {
  t.mock.method(console, "error", () => {});
  const { store_deletion_settings, access_records } = tabelas;
  for (const tabela of Object.keys(tabelas)) delete (tabelas as Record<string, unknown>)[tabela];
  try {
    for (const r of [await chave('{"ligada":true}'), await acessos()]) {
      assert.equal(r.status, 500);
      assert.match(((await r.json()) as { error: string }).error, /^Não deu para (salvar|apagar)\. Tente de novo\.$/);
    }
  } finally {
    Object.assign(tabelas, { store_deletion_settings, access_records });
  }
});
