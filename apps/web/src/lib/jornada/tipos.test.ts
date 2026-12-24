import assert from "node:assert/strict";
import { test } from "node:test";

import { SUPERFICIES, TIPOS_DE_EVENTO, TIPOS_DO_SERVIDOR, certezaDaVia, type ViaDaLigacao } from "./tipos";

test("certeza de cada via", () => {
  const casos: [ViaDaLigacao | null, string][] = [
    ["codigo", "confirmada"],
    ["conversa", "confirmada"],
    ["yampi", "confirmada"],
    ["instagram", "confirmada"],
    ["cadastro", "telefone"],
    ["chat", "telefone"],
    ["formulario", "telefone"],
    ["bling", "telefone"],
    ["retroativo", "telefone"],
    [null, "nenhuma"],
  ];
  for (const [via, certeza] of casos) assert.equal(certezaDaVia(via), certeza, String(via));
});

test("as listas são as do contrato, e o navegador não tem os tipos do servidor", () => {
  assert.deepEqual([...SUPERFICIES], ["site", "pagina", "bio", "link", "chat", "instagram", "whatsapp"]);
  assert.deepEqual(
    [...TIPOS_DE_EVENTO],
    ["pagina", "clique", "whatsapp", "produto", "sacola", "frete", "checkout", "video", "form_inicio", "form", "grupo"],
  );
  assert.deepEqual([...TIPOS_DO_SERVIDOR], ["chat", "conversa"]);
});
