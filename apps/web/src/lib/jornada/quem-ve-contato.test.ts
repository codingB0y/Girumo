import assert from "node:assert/strict";
import { test } from "node:test";

import { MODULOS_OPCIONAIS, podeAcessar, type ModuloOpcional } from "@/lib/auth/modulos";

import { contatoPara, veContato } from "./quem-ve-contato";

/** Quem vê nome e telefone é quem abre os Contatos (`GET /api/leads`). A ficha da Jornada leva os dois: a mesma regra. */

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

test("dono, administração e operação veem o contato; vendedora e papel desconhecido, não", () => {
  for (const role of ["owner", "admin", "operator"] as const) assert.equal(veContato({ role, modules: [] }), true, role);
  for (const modules of COMBINACOES) assert.equal(veContato({ role: "seller", modules }), false, modules.join());
  assert.equal(veContato({ role: "outro" as never, modules: [] }), false);
});

test("sem permissão, nome e telefone saem nulos e o resto fica", () => {
  const pessoa = { id: ID, nome: "Cliente Exemplo", telefone: "+5511900000000", codigo: "7K3F2" };
  assert.deepEqual(contatoPara(pessoa, true), pessoa);
  assert.deepEqual(contatoPara(pessoa, false), { id: ID, nome: null, telefone: null, codigo: "7K3F2" });
});
