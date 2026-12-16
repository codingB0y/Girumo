import assert from "node:assert/strict";
import { test } from "node:test";
import { InboxError } from "@/lib/ig/zernio-inbox";
import { mensagensDaConversa } from "./mensagens-da-conversa";

const cai = (status: number) => ({ listMessages: async () => { throw new InboxError(status, "api_error", `http_${status}`, null, "x"); } });

test("conversa que a Zernio não acha (404) vale como nova; qualquer outra falha sobe", async () => {
  assert.deepEqual(await mensagensDaConversa(cai(404), "acc", "conv"), []);
  for (const s of [0, 401, 429, 500]) await assert.rejects(mensagensDaConversa(cai(s), "acc", "conv"), InboxError);
});
