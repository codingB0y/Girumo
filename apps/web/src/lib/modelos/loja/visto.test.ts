import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { renderPagina } from "../render";
import { modeloProduto } from "../produto";
import { problemasDoHtml } from "../teste/conferir";
import type { Conteudo, Modelo, ModoDaPagina, ProdutoNaPagina } from "../tipos";
import { modeloLoja } from "./index";

const produto = (sku: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: sku, nome: `Kit ${sku}`, slug: `kit-${sku}`, preco: 100, precoPromocional: null, temEstoque: true,
  fotos: [{ url: "https://images.yampi.me/a.jpg", alt: "" }], categoria: null,
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] }, ...o,
});

function pagina(modelo: Modelo, conteudo: Conteudo, o: { modo?: ModoDaPagina; escondidas?: string[]; comProduto?: boolean; filho?: string } = {}) {
  const contexto = montarContexto({
    modelo, modo: o.modo ?? "publica", conteudo: { ...modelo.exemplo, destaque_produtos: ["1", "2"], ...conteudo },
    marca: lerMarca({ nome: "Loja Exemplo" }), lugar: { uso: "girumo", loja: "loja-a" }, escondidas: o.escondidas ?? [],
    produtos: [produto("1"), produto("2", { temEstoque: false })], filho: o.filho ?? null, venda: { sacola: "girumo_sacola_abc", links: {} },
    ...(o.comProduto ? { mapa: { paginas: { "/produto": "no_ar" as const }, redirecionamentos: {}, produto: "/produto" } } : {}),
  });
  return renderPagina(
    { modelo, contexto, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: o.modo ?? "publica", nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
}
const semMiolo = (html: string) => html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "");
const tira = (html: string) => /<a class="visto"[^>]*>[\s\S]*?<\/a>/.exec(semMiolo(html))?.[0] ?? null;
const itens = (a: string) => JSON.parse(/data-itens="([^"]*)"/.exec(a)![1]!.replaceAll("&quot;", '"')) as Record<string, string>;
const CAMPOS = { visto_olho: "Você estava vendo", visto_botao: "Continuar" };

test("a tira nasce escondida, antes dos destaques, só com o que está à venda, e o script vem logo depois com nonce", () => {
  const html = pagina(modeloLoja, CAMPOS);
  const a = tira(html)!;
  assert.match(a, / hidden[ >]/);
  assert.match(a, /data-visto="girumo_visto_abc"/);
  assert.deepEqual(Object.keys(itens(a)), ["kit-1"]);
  assert.match(html, /<main id="topo"><a class="visto"[\s\S]*?<\/a><script nonce="bm9uY2UtZG8tdGVzdGUtMTIz">/);
  assert.deepEqual(problemasDoHtml(html), []);
  assert.match(itens(a)["kit-1"]!, /^#vc-\d+$/, "sem página de produto, leva ao cartão");
  assert.match(html, new RegExp(`id="${itens(a)["kit-1"]!.slice(1)}"`));
  assert.equal(itens(tira(pagina(modeloLoja, CAMPOS, { comProduto: true }))!)["kit-1"], "/s/loja-a/produto/kit-1");
});

test("sem a frase, ou com a parte escondida, a Loja sai como antes; o exemplo traz as frases", () => {
  for (const html of [pagina(modeloLoja, { visto_olho: "", visto_botao: "" }), pagina(modeloLoja, CAMPOS, { escondidas: ["visto"] })]) {
    assert.equal(tira(html), null);
    assert.doesNotMatch(semMiolo(html), /data-visto|id="vc-/);
  }
  assert.equal(modeloLoja.exemplo.visto_olho, "Você estava vendo");
});

test("a página do produto diz o que guardar: endereço, nome e foto do próprio host", () => {
  const html = pagina(modeloProduto, {}, { filho: "kit-1" });
  const main = /<main[^>]*>/.exec(html)![0];
  assert.match(main, /data-visto="girumo_visto_abc"/);
  assert.match(main, /data-visto-slug="kit-1"/);
  assert.match(main, /data-visto-nome="Kit 1"/);
  assert.match(main, /data-visto-foto="\/_next\/image\?url=https%3A%2F%2Fimages\.yampi\.me%2Fa\.jpg&amp;w=256&amp;q=75"/);
});
