import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "./contexto";
import { lerMarca } from "./marca";
import { MODELOS_PRONTOS } from "./registro";
import { renderPagina } from "./render";
import type { Campo, Conteudo, IdDoModelo, Modelo, ProdutoNaPagina } from "./tipos";

/** A foto e o selo que a loja põe na linha de um produto valem só no cartão daquela página. */
const FOTO = { midia: Buffer.from("loja/cartao.jpg").toString("base64url"), alt: "Foto do cartão" };
const NO_HTML = encodeURIComponent(`/api/p/media/${FOTO.midia}`);

const produto = (sku: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: "p1", nome: `Conjunto - ${sku}`, slug: "conjunto", preco: 100, precoPromocional: null, temEstoque: true,
  fotos: [{ url: "https://loja-exemplo.com.br/do-produto.jpg", alt: "Do produto" }], categoria: "Conjuntos",
  vitrine: { resumo: null, selo: "Selo do produto", ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] }, ...o,
});
const PRODUTOS = [produto("101"), produto("102")];

/** O exemplo do modelo com o produto 101 nos campos de produto e a linha dada no campo de detalhes. */
function pagina(id: IdDoModelo, linha: Record<string, unknown>, campoDaLinha: string): string {
  const modelo = MODELOS_PRONTOS[id]!.modelo as Modelo;
  const com = (campos: readonly Campo[], dono: Conteudo): Conteudo => {
    const novo: Conteudo = { ...dono };
    for (const campo of campos) {
      const v = novo[campo.id];
      if (campo.tipo === "produtos") novo[campo.id] = ["101", "102"].slice(0, campo.max);
      else if (campo.tipo === "lista" && Array.isArray(v)) novo[campo.id] = (v as Conteudo[]).map((item) => com(campo.item, item));
    }
    return novo;
  };
  const conteudo = com(modelo.partes.flatMap((p) => p.campos), modelo.exemplo);
  // O produto da linha é a OUTRA variação: o empréstimo entre variações tem de valer.
  conteudo[campoDaLinha] = id === "quiz" ? [{ produto: ["101"], ...linha }] : ([{ produto: ["102"], ...linha }] as Conteudo[string]);
  const contexto = montarContexto({
    modelo, modo: "publica", conteudo, marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos: PRODUTOS,
  });
  return renderPagina(
    { modelo, contexto, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2U" },
  ).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "");
}

const CARTOES: [IdDoModelo, RegExp][] = [
  ["loja", /<li class="cartao">[\s\S]*?<\/li>/],
  ["catalogo", /<article class="card rv">[\s\S]*?<\/article>/],
  ["inicio", /<li class="vend rv">[\s\S]*?<\/li>/],
];

for (const [id, cartao] of CARTOES) {
  test(`${id}: a foto do cartão nesta página entra no lugar da primeira foto do produto`, () => {
    const sem = cartao.exec(pagina(id, {}, "extras"))![0];
    assert.match(sem, /do-produto\.jpg/);
    const com = cartao.exec(pagina(id, { foto: FOTO }, "extras"))![0];
    assert.ok(com.includes(NO_HTML));
    assert.doesNotMatch(com, /do-produto\.jpg/);
    assert.match(com, /<img[^>]* alt=""/, "o nome está ao lado");
  });
}

test("catálogo: a ficha continua com as fotos do produto", () => {
  const html = pagina("catalogo", { foto: FOTO }, "extras");
  assert.match(/<div class="fotos-p">[\s\S]*?<\/div>/.exec(html)![0], /do-produto\.jpg/);
});

for (const id of ["catalogo", "inicio"] as const) {
  test(`${id}: a esteira usa a mesma foto do cartão, e o selo da linha troca o do produto só no cartão`, () => {
    const html = pagina(id, { foto: FOTO, selo: "Selo desta página" }, "extras");
    const esteira = /<div class="esteira"[\s\S]*?<\/ul>/.exec(html)![0];
    assert.ok(esteira.includes(NO_HTML));
    assert.doesNotMatch(esteira, /do-produto\.jpg/);
    assert.match(html, /Selo desta página/);
    assert.doesNotMatch(html, /Selo do produto/);
    assert.match(pagina(id, {}, "extras"), /Selo do produto/);
  });
}

test("quiz: o cartão do resultado usa a foto do produto indicado", () => {
  const cartao = (html: string) => /<article class="kit-card"[\s\S]*?<\/article>/.exec(html)![0];
  assert.match(cartao(pagina("quiz", {}, "indicados")), /do-produto\.jpg/);
  const com = cartao(pagina("quiz", { foto: FOTO }, "indicados"));
  assert.ok(com.includes(NO_HTML));
  assert.doesNotMatch(com, /do-produto\.jpg/);
});

test("catálogo: a linha de detalhes não exige o número de peças", () => {
  const extras = MODELOS_PRONTOS.catalogo!.modelo.partes.flatMap((p) => p.campos).find((c) => c.id === "extras") as Extract<Campo, { tipo: "lista" }>;
  assert.equal(extras.item.find((c) => c.id === "pecas")!.opcional, true);
});
