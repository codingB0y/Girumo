import assert from "node:assert/strict";
import { test } from "node:test";

import { TEMPLATE_LIST, isTemplateKey } from "./templates-v3";

test("a galeria tem os quatro modelos e promo-relampago não é mais um modelo", () => {
  assert.deepEqual(
    TEMPLATE_LIST.map((t) => t.key),
    ["evento-ao-vivo", "acesso-vip", "lista-de-espera", "vitrine"],
  );
  assert.ok(!isTemplateKey("promo-relampago"));
});
