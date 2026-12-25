import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "./contexto";
import { lerMarca } from "./marca";
import { MODELOS_PRONTOS } from "./registro";
import { renderPagina } from "./render";
import type { Campo, Conteudo, Modelo, ProdutoNaPagina } from "./tipos";

/** Todo modelo da lista, com o produto em todos os lugares que o pedem: o título cru da Yampi não pode sobrar. */
const CRU = "TITULO CRU DA YAMPI";
const PROPRIO = "Conjunto Lua";

const produto = (sku: string, tam: string, nome: string | null): ProdutoNaPagina => ({
  sku, produto: "p1", nome: `${CRU} - ${tam}`, slug: "kit-1", preco: 100, precoPromocional: null, temEstoque: true,
  fotos: [{ url: "https://loja-exemplo.com.br/a.jpg", alt: nome ? "" : `${CRU} - ${tam}` }], categoria: "Conjuntos",
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: "https://youtu.be/dQw4w9WgXcQ", nome, fotos: [] },
  ...(nome ? { variacao: tam } : {}),
});

/** O exemplo com os campos de produto preenchidos. */
function comProdutos(campos: readonly Campo[], conteudo: Conteudo): Conteudo {
  const novo: Conteudo = { ...conteudo };
  for (const campo of campos) {
    const v = novo[campo.id];
    if (campo.tipo === "produtos") novo[campo.id] = ["101", "102"].slice(0, campo.max);
    else if (campo.tipo === "rico" && Array.isArray(v)) novo[campo.id] = [...v, { tipo: "produto", sku: "101" }] as Conteudo[string];
    else if (campo.tipo === "lista" && Array.isArray(v)) novo[campo.id] = (v as Conteudo[]).map((item) => comProdutos(campo.item, item));
  }
  return novo;
}

function pagina(modelo: Modelo, produtos: ProdutoNaPagina[]): string {
  const conteudo = comProdutos(modelo.partes.flatMap((p) => p.campos), modelo.exemplo);
  const contexto = montarContexto({
    modelo, modo: "publica", conteudo, marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos, filho: modelo.filhos === "produto" ? "kit-1" : null,
  });
  return renderPagina(
    { modelo, contexto, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
}

/** O que a pessoa lê: sem o dado estruturado, que guarda o nome da Yampi de propósito. */
const lida = (html: string) => html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "");

for (const [id, pronto] of Object.entries(MODELOS_PRONTOS)) {
  const { modelo } = pronto;
  test(`${id}: com nome próprio, o título da Yampi não aparece na página`, () => {
    const antes = lida(pagina(modelo, [produto("101", "P", null), produto("102", "M", null)]));
    const depois = lida(pagina(modelo, [produto("101", "P", PROPRIO), produto("102", "M", PROPRIO)]));
    assert.doesNotMatch(depois, new RegExp(CRU));
    assert.doesNotMatch(depois, new RegExp(encodeURIComponent(CRU)), "nem na mensagem do WhatsApp");
    if (["quiz", "catalogo", "loja", "produto", "inicio", "artigo"].includes(id)) assert.ok(antes.includes(CRU), "o teste precisa ver o nome");
    if (antes.includes(CRU)) assert.ok(depois.includes(PROPRIO), "onde o nome aparecia, aparece o próprio");
  });
}

// Página já gravada: sem os campos novos ou com eles vazios, o HTML é o mesmo.
for (const [id, { modelo }] of Object.entries(MODELOS_PRONTOS)) {
  test(`${id}: campos novos vazios não mudam o HTML`, () => {
    const vazios = [produto("101", "P", null), produto("102", "M", null)];
    const semAsChaves = vazios.map((p) => {
      const { nome, fotos, ...vitrine } = p.vitrine;
      assert.deepEqual([nome, fotos], [null, []]);
      return { ...p, vitrine: { ...vitrine, nome: undefined, fotos: [] } as unknown as ProdutoNaPagina["vitrine"] };
    });
    assert.equal(pagina(modelo, vazios), pagina(modelo, semAsChaves));
  });
}
