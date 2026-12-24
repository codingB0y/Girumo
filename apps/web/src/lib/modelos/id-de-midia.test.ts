import assert from "node:assert/strict";
import { test } from "node:test";

import { urlDaImagem } from "@/lib/bio/render/partes";
import { buildMediaStoragePath } from "@/lib/media-mime";
import { encodeMediaId } from "@/lib/media-store";

import { ID_DE_MIDIA_RE } from "./campos";
import { lerMarca } from "./marca";

/** O id que a biblioteca devolve de verdade, e não um texto curto inventado. */
const ID = encodeMediaId(buildMediaStoragePath("00000000-0000-4000-8000-000000000001", "image/webp"));

test("o id de uma foto enviada passa no campo, no logo da marca e vira endereço de imagem", () => {
  assert.ok(ID.length > 100);
  assert.match(ID, ID_DE_MIDIA_RE);
  assert.equal(lerMarca({ logo: ID }).logo, ID);
  assert.ok(urlDaImagem(ID, 384));
});
