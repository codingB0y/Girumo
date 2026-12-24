import assert from "node:assert/strict";
import { test } from "node:test";

import { contraste } from "@/lib/bio/cores";

import { lerMarca, variaveisDaMarca } from "./marca";
import { modeloDeTeste as M } from "./teste/modelo-de-teste";

const vars = (css: string) => Object.fromEntries([...css.matchAll(/(--[a-z-]+):(#[0-9A-F]{6})/g)].map((m) => [m[1], m[2]]));

test("marca vazia ou estragada: nada de fora do formato passa, e a página ainda abre", () => {
  const nada = { nome: "", logo: null, cores: { principal: "", destaque: "", fundo: "", texto: "" }, cnpj: null, endereco: null, whatsapp: null, instagram: null, politicas: [] };
  for (const ruim of [null, undefined, 3, [], {}, { nome: 3, logo: "../x", cores: { principal: "red;}body{", fundo: 1 }, cnpj: "12", whatsapp: "abc", instagram: "a b", politicas: "x" }]) {
    assert.deepEqual(lerMarca(ruim), nada);
  }
});

test("marca certa é lida e normalizada", () => {
  const m = lerMarca({
    nome: " Loja Exemplo ", logo: "abc_1", cores: { principal: "#aa0000", destaque: "" }, cnpj: "00.000.000/0001-91",
    endereco: "Rua Exemplo, 1", whatsapp: "+55 11 90000-0000", instagram: "@loja.exemplo",
    politicas: [{ nome: "Trocas", url: "https://loja-exemplo.com.br/trocas" }, { nome: "Privacidade", url: "/privacidade" }, { nome: "x", url: "javascript:alert(1)" }, 3],
  });
  assert.equal(m.nome, "Loja Exemplo");
  assert.equal(m.cores.principal, "#AA0000");
  assert.equal(m.cnpj, "00000000000191");
  assert.equal(m.whatsapp, "5511900000000");
  assert.equal(m.instagram, "loja.exemplo");
  assert.deepEqual(m.politicas.map((p) => p.url), ["https://loja-exemplo.com.br/trocas", "/privacidade"]);
});

test("loja sem cor escolhida: nenhuma variável, a página fica igual ao original", () => {
  assert.equal(variaveisDaMarca(lerMarca({}), M.css), "");
});

test("cor da marca entra, e todo texto sobre ela passa no contraste", () => {
  const casos = [
    { principal: "#FFEE00" }, { principal: "#777777", destaque: "#888888" }, { fundo: "#111111" },
    { fundo: "#FFFFFF", texto: "#FFFFFF" }, { principal: "#FFFFFF", fundo: "#FFFFFF" }, { texto: "#EEEEEE" },
  ];
  for (const cores of casos) {
    const v = { ...vars(M.css), ...vars(variaveisDaMarca(lerMarca({ cores }), M.css)) };
    const nome = JSON.stringify(cores);
    assert.ok(contraste(v["--marca-texto"], v["--marca-fundo"]) >= 4.5, nome);
    assert.ok(contraste(v["--marca-sobre-principal"], v["--marca-principal"]) >= 4.5, nome);
    assert.ok(contraste(v["--marca-sobre-destaque"], v["--marca-destaque"]) >= 4.5, nome);
  }
  assert.match(variaveisDaMarca(lerMarca({ cores: { principal: "#ffee00" } }), M.css), /--marca-principal:#FFEE00/);
});
