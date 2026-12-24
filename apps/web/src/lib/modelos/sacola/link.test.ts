import assert from "node:assert/strict";
import { test } from "node:test";

import { lerLink } from "@/lib/jornada/medidor/links";

import { comQuantidade, comQuantidades, linkDoPagamento } from "./link";

const PAGINA = "https://www.girumo.com.br/s/loja-exemplo/loja";
const HOST = "pagar.loja-exemplo.com.br";
const VISITANTE = "0123456789abcdefghjkmnpqrs";

test("o link leva os itens e a página, e a etiqueta reconhece e põe o visitante", () => {
  const link = linkDoPagamento(HOST, [{ token: "ABC1234567", quantidade: 2 }, { token: "DEF1234567", quantidade: 1 }], PAGINA);
  assert.equal(link, `https://${HOST}/r/ABC1234567:2,DEF1234567:1?metadata[pagina]=${encodeURIComponent(PAGINA)}`);
  // Sem o host na configuração: o token sozinho basta.
  const lido = lerLink(link!, { base: PAGINA, aqui: "www.girumo.com.br", dominios: [], checkout: [], visitante: VISITANTE, gv: "" });
  assert.equal(lido?.tipo, "checkout");
  assert.equal(lido?.href, `${link}&metadata[gj]=${VISITANTE}`);
});

test("host, token ou quantidade fora do formato, ou nada: sem link", () => {
  const um = [{ token: "ABC1234567", quantidade: 1 }];
  for (const host of ["", "loja", "a.com/x", "a.com:81", "u@a.com", "A.com", "a.com?x", "a.com#"]) assert.equal(linkDoPagamento(host, um, PAGINA), null, host);
  for (const token of ["", "abc", "ABC/../x", "ABC1234567:9", "ABC1234567,X", "ABC 1234567"]) assert.equal(linkDoPagamento(HOST, [{ token, quantidade: 1 }], PAGINA), null, token);
  for (const quantidade of [0, -1, 1.5, 100, NaN]) assert.equal(linkDoPagamento(HOST, [{ token: "ABC1234567", quantidade }], PAGINA), null, String(quantidade));
  assert.equal(linkDoPagamento(HOST, [], PAGINA), null);
});

test("comQuantidade troca só a quantidade do link de um item, mesmo já com o visitante", () => {
  const link = `${linkDoPagamento(HOST, [{ token: "ABC1234567", quantidade: 1 }], PAGINA)}&metadata[gj]=${VISITANTE}`;
  assert.equal(comQuantidade(link, 12), link.replace("ABC1234567:1?", "ABC1234567:12?"));
  assert.equal(comQuantidade(link, 0), link.replace(":1?", ":1?"));
  assert.ok(comQuantidade(link, 1000).includes("ABC1234567:99?"));
  const dois = linkDoPagamento(HOST, [{ token: "ABC1234567", quantidade: 1 }, { token: "DEF1234567", quantidade: 1 }], PAGINA)!;
  assert.equal(comQuantidade(dois, 3), dois);
});

test("comQuantidades refaz o link de vários: muda, tira com zero e mantém o resto", () => {
  const link = `${linkDoPagamento(HOST, [{ token: "ABC1234567", quantidade: 1 }, { token: "DEF1234567", quantidade: 2 }], PAGINA)}&metadata[gj]=${VISITANTE}`;
  assert.equal(comQuantidades(link, [3, 2]), link.replace("ABC1234567:1", "ABC1234567:3"));
  assert.equal(comQuantidades(link, [0, 2]), link.replace("ABC1234567:1,", ""));
});
