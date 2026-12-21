import assert from "node:assert/strict";
import { test } from "node:test";

import { TEMPLATE_LIST, isRetiredTemplate, isTemplateKey } from "./templates-v3";

test("modelo aposentado sai da galeria, mas a chave segue válida para as páginas que já existem", () => {
  const chaves = TEMPLATE_LIST.map((t) => t.key);
  assert.ok(!chaves.includes("promo-relampago"));
  assert.deepEqual(chaves, ["evento-ao-vivo", "acesso-vip", "lista-de-espera", "vitrine"]);
  assert.ok(isTemplateKey("promo-relampago"));
  assert.ok(isRetiredTemplate("promo-relampago"));
  assert.ok(!isRetiredTemplate("vitrine"));
  assert.ok(!isRetiredTemplate(null));
});
