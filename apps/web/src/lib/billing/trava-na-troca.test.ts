import assert from "node:assert/strict";
import { test } from "node:test";

import { travaDaCobranca } from "./trava-na-troca";

test("trava o que não é leitura em /api/billing, em qualquer profundidade e escrita do caminho", () => {
  for (const metodo of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "post"]) {
    assert.equal(travaDaCobranca("/api/billing/portal", metodo), true, metodo);
  }
  for (const caminho of ["/api/billing", "/api/billing/", "/api/billing/instagram/assinar", "/api/billing/rota-de-amanha", "/api//billing/portal", "/api/%62illing/portal", "/API/Billing/portal", "/api/%"]) {
    assert.equal(travaDaCobranca(caminho, "POST"), true, caminho);
  }
});

test("a leitura e as outras rotas passam", () => {
  for (const metodo of ["GET", "HEAD", "get"]) assert.equal(travaDaCobranca("/api/billing/trocar", metodo), false, metodo);
  for (const caminho of ["/api/groups", "/api/members", "/api/billing-resumo", "/api/settings/billing", "/"]) {
    assert.equal(travaDaCobranca(caminho, "POST"), false, caminho);
  }
});
