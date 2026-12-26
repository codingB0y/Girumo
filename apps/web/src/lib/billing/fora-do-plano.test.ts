import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import { recusaForaDoPlano, tamanhoQueFalta } from "./fora-do-plano";

let resposta: [number, unknown] = [200, []];
const supabase = createServer((_req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.statusCode = resposta[0];
  res.end(JSON.stringify(resposta[1]));
});
before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => void supabase.close());

test("lista nula, sem linha ou com o recurso: nada falta", async () => {
  for (const linhas of [[], [{ plan_features: null }], [{ plan_features: ["ads"] }]]) {
    resposta = [200, linhas];
    assert.equal(await tamanhoQueFalta("loja-b", "ads"), null);
    assert.equal(await recusaForaDoPlano("loja-b", "ads"), null);
  }
});

test("sem o recurso: 403 com o tamanho que falta, sem cache", async () => {
  resposta = [200, [{ plan_features: ["ads"] }]];
  assert.equal(await tamanhoQueFalta("loja-b", "bling"), "g");
  const r = await recusaForaDoPlano("loja-b", "bling");
  assert.deepEqual([r?.status, r?.headers.get("cache-control")], [403, "no-store"]);
  assert.deepEqual(await r?.json(), { code: "fora_do_plano", size: "g", error: "Bling vem no plano G." });
});

test("erro de leitura lança: não libera nem trava", async () => {
  resposta = [500, { message: "banco fora" }];
  await assert.rejects(tamanhoQueFalta("loja-b", "ads"));
  await assert.rejects(recusaForaDoPlano("loja-b", "ads"));
});
