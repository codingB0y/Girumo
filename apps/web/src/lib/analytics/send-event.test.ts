import { test } from "node:test";
import assert from "node:assert/strict";

import { isSectionSeen } from "./send-event";

test("a seção conta com metade dela, ou meia tela dela, à vista", () => {
  assert.equal(isSectionSeen(200, 400, 800), true); // metade de uma seção curta
  assert.equal(isSectionSeen(199, 400, 800), false);
  assert.equal(isSectionSeen(400, 3000, 800), true); // meia tela de uma seção alta
  assert.equal(isSectionSeen(399, 3000, 800), false);
  assert.equal(isSectionSeen(0, 0, 800), false); // escondida
});
