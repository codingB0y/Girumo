import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { GET } from "./route";

const CRON_SECRET = "segredo-do-cron-com-mais-de-24-caracteres";
beforeEach(() => { process.env.CRON_SECRET = CRON_SECRET; });

test("sem o secret certo: 401", async () => {
  for (const auth of [null, "Bearer outro-segredo-qualquer-com-24-chars", CRON_SECRET]) {
    const r = await GET(new Request("http://girumo.test/api/cron/ig-lembretes", { headers: auth === null ? {} : { authorization: auth } }));
    assert.equal(r.status, 401, String(auth));
  }
});
