import assert from "node:assert/strict";
import { test } from "node:test";

import { lerVitrine } from "@/lib/stores/store-products";

import { camposDoModelo } from "../campos";
import { modeloCatalogo } from "../catalogo";
import { mesDeAgora, montarContexto, type EntradaDoContexto } from "../contexto";
import { modeloInicio } from "../inicio";
import { lerMarca } from "../marca";
import { modeloProduto } from "../produto";
import type { LojaNoAr, Modelo, ProdutoNaPagina } from "../tipos";
import { atalhosDaLoja, modeloLoja } from "./index";

const sku = (id: string, temEstoque = true): ProdutoNaPagina => ({
  sku: id, produto: id, nome: `Peça ${id}`, slug: `peca-${id}`, preco: 100, precoPromocional: null, temEstoque,
  fotos: [], categoria: null, vitrine: lerVitrine({}),
});
const LOJA: LojaNoAr = {
  caminho: "/loja",
  escondidas: [],
  conteudo: {
    destaque_menu: "Novidades da {loja} em {mes}", destaque_titulo: "Vitrine", destaque_produtos: ["1"],
    prateleiras: [
      { titulo: "Acabou tudo", produtos: ["2"] },
      { titulo: "Inverno <quente>", menu: "Frio", produtos: ["3"] },
      { titulo: "Sem produto", produtos: [] },
      { titulo: "Só o título", produtos: ["1"] },
    ],
  },
};
const PRODUTOS = [sku("1"), sku("2", false), sku("3")];

const contexto = (modelo: Modelo, o: Partial<EntradaDoContexto> = {}) =>
  montarContexto({
    modelo, modo: "publica", conteudo: modelo.exemplo, marca: lerMarca({ nome: "Loja Exemplo" }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos: PRODUTOS, loja: LOJA, filho: "peca-1", ...o,
  });
const gaveta = (modelo: Modelo, o: Partial<EntradaDoContexto> = {}) =>
  /<nav class="cab-gaveta"[\s\S]*?<\/nav>/.exec(modelo.corpo(contexto(modelo, o)))![0];
const links = (html: string) => /<ul>([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "";

const ESPERADOS =
  `<li><a href="/s/loja-exemplo/loja#destaque">Novidades da Loja Exemplo em ${mesDeAgora()}</a></li>` +
  '<li><a href="/s/loja-exemplo/loja#p-2">Frio</a></li>' +
  '<li><a href="/s/loja-exemplo/loja#p-4">Só o título</a></li>';

for (const modelo of [modeloInicio, modeloProduto]) {
  test(`${modelo.id}: o menu do celular lista as prateleiras da Loja que têm o que vender, abaixo do primeiro item`, () => {
    const g = gaveta(modelo);
    assert.equal(links(g), ESPERADOS);
    assert.ok(g.indexOf("cab-forte") < g.indexOf("<ul>"));
  });

  test(`${modelo.id}: na prévia os atalhos aparecem sem endereço`, () => {
    assert.match(links(gaveta(modelo, { modo: "previa" })), /^<li><a>Novidades da Loja Exemplo em [^<]+<\/a><\/li><li><a>Frio<\/a>/);
  });

  test(`${modelo.id}: sem a Loja no ar, o menu fica como antes`, () => {
    assert.doesNotMatch(gaveta(modelo, { loja: null }), /<ul>/);
    assert.doesNotMatch(gaveta(modelo, { mapa: { paginas: { "/loja": "pausada" }, redirecionamentos: {} } }), /<ul>/);
  });
}

test("a Loja que mudou de endereço leva os atalhos ao novo", () => {
  const c = contexto(modeloInicio, { mapa: { paginas: { "/atacado": "no_ar" }, redirecionamentos: { "/loja": "/atacado" } } });
  assert.deepEqual(atalhosDaLoja(c).map((a) => a.href.split("loja-exemplo")[1]), ["/atacado#destaque", "/atacado#p-2", "/atacado#p-4"]);
});

test("com os produtos das prateleiras lidos à parte, são eles que dizem o que está à venda", () => {
  const c = contexto(modeloProduto, { produtos: [sku("1")], produtosDaLoja: [sku("3")] });
  assert.deepEqual(atalhosDaLoja(c).map((a) => a.nome), ["Frio"]);
});

const MENU = [
  { texto: "Novo", destino: "topo", texto_gaveta: "Acabou de chegar <hoje>" },
  { texto: "Contato", destino: "link", link: { tipo: "url", url: "https://exemplo.com.br" }, texto_gaveta: "  " },
];

for (const modelo of [modeloLoja, modeloProduto, modeloInicio]) {
  test(`${modelo.id}: o nome do menu do celular vale só na gaveta; em branco, vale o curto`, () => {
    const conteudo = { ...modelo.exemplo, menu: MENU };
    const html = modelo.corpo(contexto(modelo, { conteudo }));
    const g = /<nav class="cab-gaveta"[\s\S]*?<\/nav>/.exec(html)![0];
    const topo = /<nav class="cab-links"[\s\S]*?<\/nav>/.exec(html)![0];
    assert.match(g, />Acabou de chegar &lt;hoje&gt; <i/);
    assert.match(g, />Contato<\/a>/);
    assert.match(topo, />Novo<\/a>/);
    assert.doesNotMatch(topo, /Acabou de chegar/);
    const lido = camposDoModelo(modelo).find((f) => f.id === "menu");
    assert.ok(lido?.tipo === "lista");
    const campo = lido.item.find((f) => f.id === "texto_gaveta");
    assert.ok(campo?.tipo === "texto" && campo.max === 40 && campo.opcional && campo.nome === "Nome no menu do celular");
  });
}

test("catálogo: o menu do celular também lista as prateleiras, abaixo do primeiro item, com alvos de 44px", () => {
  const conteudo = { ...modeloCatalogo.exemplo, menu: [
    { texto: "Um", link: { tipo: "url", url: "https://exemplo.com.br/1" } }, { texto: "Dois", link: { tipo: "url", url: "https://exemplo.com.br/2" } },
  ] };
  const g = gaveta(modeloCatalogo, { conteudo, filho: null });
  assert.equal(links(g), ESPERADOS);
  assert.ok(g.indexOf(">Um ") < g.indexOf("<ul>") && g.indexOf("</ul>") < g.indexOf(">Dois<"));
  assert.doesNotMatch(gaveta(modeloCatalogo, { conteudo, filho: null, loja: null }), /<ul>/);
  assert.match(modeloCatalogo.css, /\.cab-gaveta ul a\{min-height:44px;/);
});
