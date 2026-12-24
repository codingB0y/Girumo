import assert from "node:assert/strict";
import { test } from "node:test";

import { emitirEstadoDaMeta, lerEstadoDaMeta } from "@/lib/jornada/gasto/meta-estado";

import { emitirEstado, lerEstado, segredoDoAviso, VALIDADE_DO_ESTADO_MS } from "./estado";

const SEGREDO = "segredo-de-teste-com-24-caracteres";
const QUEM = { tenantId: "loja-1", userId: "pessoa-1", numeroId: "numero-1" };
const AGORA = Date.parse("2026-12-24T12:00:00Z");

test("vai e volta, e dura mais que os 60 minutos da página", () => {
  const t = emitirEstado(QUEM, SEGREDO, AGORA);
  assert.deepEqual(lerEstado(t, SEGREDO, AGORA + 61 * 60_000), { ...QUEM, exp: AGORA + VALIDADE_DO_ESTADO_MS });
  assert.equal(lerEstado(t, SEGREDO, AGORA + VALIDADE_DO_ESTADO_MS + 1), null);
});

test("mexido, de outro segredo, de outro recurso ou torto: nada", () => {
  const t = emitirEstado(QUEM, SEGREDO, AGORA);
  const [corpo, sig] = t.split(".");
  const outro = Buffer.from(JSON.stringify({ ...QUEM, tenantId: "loja-2", exp: AGORA + 1 })).toString("base64url");
  for (const ruim of [null, "", corpo, `${outro}.${sig}`, `${t}.x`, `${corpo}.`, emitirEstadoDaMeta("loja-1", "pessoa-1", SEGREDO, AGORA)]) {
    assert.equal(lerEstado(ruim, SEGREDO, AGORA), null);
  }
  assert.equal(lerEstado(t, "outro-segredo", AGORA), null);
  assert.equal(lerEstadoDaMeta(t, SEGREDO, AGORA), null);
  assert.throws(() => emitirEstado(QUEM, ""));
});

test("o segredo do aviso sai do AUTH_SECRET e não é ele", () => {
  assert.match(segredoDoAviso(SEGREDO), /^[0-9a-f]{64}$/);
  assert.notEqual(segredoDoAviso(SEGREDO), segredoDoAviso(`${SEGREDO}x`));
  assert.throws(() => segredoDoAviso(""));
});
