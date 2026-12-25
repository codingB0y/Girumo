import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { modeloInicio } from "@/lib/modelos/inicio";
import type { Conteudo } from "@/lib/modelos/tipos";

import { CamposDaParte } from "./campos";
import type { Formulario } from "./formulario";

const PAGINAS: Formulario["paginas"] = [
  { caminho: "/catalogo", nome: "Catálogo", modelo: "catalogo", situacao: "no_ar" },
  { caminho: "/blog/um", nome: "Artigo", modelo: "artigo", situacao: "no_ar" },
  { caminho: "/blog/parado", nome: "Artigo 2", modelo: "artigo", situacao: "pausada" },
  { caminho: "/blog/novo-artigo", nome: "Artigo 3", modelo: "artigo", situacao: "rascunho" },
];
const FORM: Formulario = {
  conteudo: {}, modeloId: "inicio", campanhas: [], chats: [], paginas: PAGINAS, produtos: [], produtosFalharam: false,
  recarregarProdutos: () => {}, erros: new Map(), aplicar: () => {},
  artigos: [{ caminho: "/blog/um", titulo: "Como escolher" }],
  avisos: { paginas: PAGINAS, redirecionamentos: {}, produtos: null, produtosDoLink: null, whatsapp: true },
};
const campos = modeloInicio.partes.find((p) => p.id === "blog")!.campos.filter((c) => c.id === "artigos");
const html = (conteudo: Conteudo, o: Partial<Formulario> = {}) =>
  renderToStaticMarkup(createElement(CamposDaParte, { campos, conteudo, form: { ...FORM, ...o } }));
const escolhido = (caminho: string): Conteudo => ({ artigos: [{ artigo: { tipo: "pagina", caminho } }] });

test("a escolha lista só os artigos no ar, pelo título", () => {
  const h = html({ artigos: [{}] });
  assert.match(h, /<option value="" selected="">Nenhum<\/option><option value="\/blog\/um">Como escolher<\/option><\/select>/);
});

test("artigo escolhido que saiu do ar continua escrito e avisa o que entra no lugar", () => {
  const h = html(escolhido("/blog/parado"));
  assert.match(h, /<option value="\/blog\/parado" selected="">Fora do ar \(\/blog\/parado\)<\/option>/);
  assert.match(h, /Esse artigo não está no ar\. No lugar dele entra o mais novo\./);
  assert.doesNotMatch(html(escolhido("/blog/um")), /não está no ar/);
});

test("loja sem artigo no ar: diz isso, sem seletor vazio", () => {
  const h = html({ artigos: [{}] }, { artigos: [] });
  assert.match(h, /A loja ainda não tem artigo no ar\./);
  assert.doesNotMatch(h, /<select/);
});

test("artigo que mudou de endereço aparece escolhido no novo", () => {
  const avisos = { ...FORM.avisos, redirecionamentos: { "/blog/velho": "/blog/um" } };
  assert.match(html(escolhido("/blog/velho"), { avisos }), /<option value="\/blog\/um" selected="">Como escolher<\/option>/);
});

test("o que o botão de compra faz: sem valor, mostra o carrinho, sem opção vazia", () => {
  const abre = modeloInicio.partes.find((p) => p.id === "vendidos")!.campos.filter((c) => c.id === "botao_comprar_abre");
  const h = renderToStaticMarkup(createElement(CamposDaParte, { campos: abre, conteudo: {}, form: FORM }));
  assert.match(h, /<option value="carrinho"( selected="")?>Pôr no carrinho<\/option><option value="produto">Abrir a página do produto<\/option>/);
  assert.doesNotMatch(h, /value=""/);
});
