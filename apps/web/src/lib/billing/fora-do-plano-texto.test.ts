import assert from "node:assert/strict";
import { test } from "node:test";

import { ehForaDoPlano, O_QUE_FAZ, planoQueTem, type RecursoComTrava } from "./fora-do-plano-texto";

test("o menor tamanho que dá cada recurso sai do catálogo", () => {
  const casos: Array<[RecursoComTrava, string]> = [["full_site", "m"], ["ads", "m"], ["yampi", "m"], ["bling", "g"], ["audiences", "g"]];
  for (const [recurso, size] of casos) assert.equal(planoQueTem(recurso).size, size, recurso);
});

test("cada recurso tem título e frase, sem travessão", () => {
  assert.equal(O_QUE_FAZ.ads.texto, "Quanto cada campanha de anúncio gastou, vendeu e voltou.");
  for (const { titulo, texto } of Object.values(O_QUE_FAZ)) {
    assert.ok(titulo && texto.endsWith("."));
    assert.doesNotMatch(`${titulo} ${texto}`, /—|–/);
  }
});

test("a guarda só aceita o corpo da trava", () => {
  assert.equal(ehForaDoPlano({ code: "fora_do_plano", size: "m", error: "x" }), true);
  for (const ruim of [null, "x", {}, { error: "Sem permissão." }, { code: "fora_do_plano", size: "p", error: "x" }, { code: "fora_do_plano", size: "g" }]) {
    assert.equal(ehForaDoPlano(ruim), false, JSON.stringify(ruim));
  }
});
