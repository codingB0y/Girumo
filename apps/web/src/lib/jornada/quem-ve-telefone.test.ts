import assert from "node:assert/strict";
import { test } from "node:test";

import { MODULOS_OPCIONAIS, podeAcessar, type ModuloOpcional } from "@/lib/auth/modulos";

/** Quem vê telefone é quem abre os Contatos (`GET /api/leads`). A ficha da Jornada leva telefone: a mesma regra. */

const ID = "30a70000-0000-4000-8000-0000000000a1";
const COMBINACOES: ModuloOpcional[][] = MODULOS_OPCIONAIS.reduce<ModuloOpcional[][]>(
  (todas, m) => [...todas, ...todas.map((c) => [...c, m])],
  [[]],
);
const ROTAS_DA_JORNADA = [
  ["GET", "/api/jornada/pessoas"], ["POST", "/api/jornada/pessoas"], ["GET", `/api/jornada/pessoas/${ID}`],
  ["POST", `/api/jornada/pessoas/${ID}/unir`], ["POST", `/api/jornada/pessoas/${ID}/esquecer`],
  ["GET", `/api/jornada/pessoas/${ID}/baixar`],
] as const;

test("a vendedora, com qualquer módulo, não alcança os Contatos nem a ficha da Jornada", () => {
  assert.equal(COMBINACOES.length, 4);
  for (const modules of COMBINACOES) {
    for (const [metodo, caminho] of [["GET", "/api/leads"] as const, ...ROTAS_DA_JORNADA]) {
      assert.equal(podeAcessar({ role: "seller", modules }, caminho, metodo), false, `${metodo} ${caminho} [${modules.join()}]`);
    }
  }
});
