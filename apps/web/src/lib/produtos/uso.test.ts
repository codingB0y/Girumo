import assert from "node:assert/strict";
import { test } from "node:test";

import type { Modelo } from "@/lib/modelos/tipos";

import { paginasQueUsam, type PaginaComConteudo } from "./uso";

const modelo = (o: Partial<Modelo> = {}) =>
  ({
    id: "loja", versao: 1,
    partes: [
      { id: "vitrine", nome: "Vitrine", campos: [{ id: "itens", nome: "Produtos", tipo: "produtos", min: 0, max: 9 }] },
      {
        id: "extra", nome: "Extra", podeEsconder: true,
        campos: [{ id: "cartoes", nome: "Cartões", tipo: "lista", min: 0, max: 3, item: [{ id: "ir", nome: "Link", tipo: "link" }] }],
      },
    ],
    ...o,
  }) as unknown as Modelo;

const pagina = (o: Partial<PaginaComConteudo>): PaginaComConteudo => ({
  id: "a", nome: "A", caminho: "/a", modelo: "loja", situacao: "rascunho", rascunho: {}, publicada: null, escondidas: [], ...o,
});
const PRODUTOS = [{ sku: "1", slug: "um" }, { sku: "2", slug: "dois" }, { sku: "3", slug: "dois" }];
const acha = (id: string) => (id === "loja" ? modelo() : id === "produto" ? modelo({ filhos: "produto", partes: [] }) : null);

test("usa o conteúdo publicado quando há; senão o rascunho; link de produto conta pelo slug", () => {
  const r = paginasQueUsam(
    [
      pagina({ id: "p", situacao: "no_ar", rascunho: { itens: ["2"] }, publicada: { conteudo: { itens: ["1"] }, escondidas: [] } }),
      pagina({ id: "r", rascunho: { cartoes: [{ ir: { tipo: "produto", slug: "dois" } }] } }),
      pagina({ id: "e", rascunho: { cartoes: [{ ir: { tipo: "produto", slug: "um" } }] }, escondidas: ["extra"] }),
      pagina({ id: "f", modelo: "produto" }),
      pagina({ id: "x", modelo: "sumiu", rascunho: { itens: ["1"] } }),
    ],
    PRODUTOS,
    acha,
  );
  assert.deepEqual(r, [
    { id: "p", nome: "A", caminho: "/a", noAr: true, skus: ["1"], todos: false },
    { id: "r", nome: "A", caminho: "/a", noAr: false, skus: ["2", "3"], todos: false },
    { id: "f", nome: "A", caminho: "/a", noAr: false, skus: [], todos: true },
  ]);
});
