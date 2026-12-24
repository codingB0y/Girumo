import assert from "node:assert/strict";
import { test } from "node:test";

import { campanhasDoConteudo, naIdade, tagDaLoja, tagDaPagina, tagDoEndereco, tagDoMapa, tagsDaPagina } from "./cache";

/** `unstable_cache` e `revalidateTag` só rodam dentro do Next: aqui se provam as tags e o que decide a leitura. */

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C1 = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
const C2 = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6e";

test("as tags separam lojas e páginas, e cabem no teto de 256 do Next", () => {
  assert.notEqual(tagDaLoja(A), tagDaLoja(B));
  assert.notEqual(tagDaPagina(A, "/vip"), tagDaPagina(B, "/vip"));
  assert.notEqual(tagDaPagina(A, "/vip"), tagDaPagina(A, "/vip/x"));
  assert.ok(tagDaPagina(A, `/${"a".repeat(119)}`).length <= 256);
  assert.equal(tagDoEndereco("loja-a"), "site-endereco:loja-a");
});

test("mexer numa página derruba o mapa da loja, o caminho velho e o novo; caminho torto fica de fora", () => {
  assert.deepEqual(tagsDaPagina(A, ["/novo", "/velho", "/novo", "//x"]), [tagDoMapa(A), tagDaPagina(A, "/novo"), tagDaPagina(A, "/velho")]);
});

test("acha as campanhas usadas em qualquer lugar do conteúdo, sem repetir e sem lixo", () => {
  const conteudo = {
    botao: { tipo: "grupo", campanha: C1 }, campanha: C1,
    itens: [{ botao: { tipo: "grupo", campanha: C2 } }, { botao: { tipo: "grupo", campanha: "x" } }, { botao: { tipo: "url", campanha: C2 } }, null, 3],
  };
  assert.deepEqual(campanhasDoConteudo(conteudo), [C1, C2]);
  assert.deepEqual(campanhasDoConteudo(null), []);
});

test("produto guardado há mais de 60 s não serve: lê agora", async () => {
  const ler = async () => ({ v: "agora" });
  const guardada = async () => ({ v: "guardado", em: 1_000 });
  assert.equal((await naIdade(guardada, ler, 61_000)).v, "guardado");
  assert.equal((await naIdade(guardada, ler, 61_001)).v, "agora");
});
