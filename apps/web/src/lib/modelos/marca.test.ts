import assert from "node:assert/strict";
import { test } from "node:test";

import { contraste } from "@/lib/bio/cores";

import { corNaPagina, dddDaLoja, lerMarca, variaveisDaMarca } from "./marca";
import { modeloDeTeste as M } from "./teste/modelo-de-teste";

const vars = (css: string) => Object.fromEntries([...css.matchAll(/(--[a-z-]+):(#[0-9A-F]{6})/g)].map((m) => [m[1], m[2]]));

test("marca vazia ou estragada: nada de fora do formato passa, e a página ainda abre", () => {
  const nada = { nome: "", logo: null, logoClaro: null, icone: null, cores: { principal: "", destaque: "", fundo: "", texto: "" }, cnpj: null, endereco: null, whatsapp: null, instagram: null, politicas: [], retirada: null };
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

test("trocar uma cor não mexe no par que a loja não tocou, mesmo que o original não passe no contraste", () => {
  const css = M.css.replace("--marca-principal:#0B6B4F", "--marca-principal:#25D366");
  assert.equal(variaveisDaMarca(lerMarca({ cores: { destaque: "#AA0000" } }), css).includes("principal"), false);
  assert.equal(variaveisDaMarca(lerMarca({ cores: { principal: "#25D366" } }), css), "", "a mesma cor do original não muda nada");
});

test("WhatsApp digitado sem o 55 ganha o 55", () => {
  assert.equal(lerMarca({ whatsapp: "(11) 90000-0000" }).whatsapp, "5511900000000");
  assert.equal(lerMarca({ whatsapp: "(11) 3000-0000" }).whatsapp, "551130000000");
  assert.equal(lerMarca({ whatsapp: "900000000" }).whatsapp, null);
});

test("o DDD do exemplo de número é o do WhatsApp da loja; sem número do Brasil, 11", () => {
  for (const [whatsapp, ddd] of [["(21) 90000-0000", "21"], ["+55 85 3000-0000", "85"], ["+351 900 000 001", "11"], ["", "11"]]) {
    assert.equal(dddDaLoja(lerMarca({ whatsapp })), ddd, whatsapp);
  }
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

test("a cor que a página mostra: a da loja, com o ajuste do contraste, ou a do original", () => {
  const css = ":root{--marca-principal:#173F68;--marca-fundo:#FFFFFF;--marca-texto:#16304F;--marca-sobre-principal:#FFFFFF}";
  const semCor = lerMarca(null);
  assert.equal(corNaPagina(semCor, css, "principal"), "#173F68");
  assert.equal(corNaPagina(semCor, css, "destaque"), null);
  const daLoja = lerMarca({ cores: { principal: "#ffee00", fundo: "#111111" } });
  assert.equal(corNaPagina(daLoja, css, "principal"), "#FFEE00");
  // O texto do original sumiria no fundo escuro da loja: vale o que `variaveisDaMarca` escreve na página.
  assert.notEqual(corNaPagina(daLoja, css, "texto"), "#16304F");
  assert.ok(variaveisDaMarca(daLoja, css).includes(`--marca-texto:${corNaPagina(daLoja, css, "texto")}`));
});

test("retirada na loja: sem nome não há, e o prazo é opcional", () => {
  assert.deepEqual(lerMarca({ retirada: { nome: " Retirar na loja ", prazo: " Pronto em 1 dia útil " } }).retirada, { nome: "Retirar na loja", prazo: "Pronto em 1 dia útil" });
  assert.deepEqual(lerMarca({ retirada: { nome: "Retirar", prazo: 3 } }).retirada, { nome: "Retirar", prazo: "" });
  assert.equal(lerMarca({ retirada: { nome: "n".repeat(80), prazo: "p".repeat(80) } }).retirada?.nome.length, 60);
  for (const ruim of [null, undefined, "x", [], {}, { prazo: "amanhã" }, { nome: "  " }]) assert.equal(lerMarca({ retirada: ruim }).retirada, null);
});
