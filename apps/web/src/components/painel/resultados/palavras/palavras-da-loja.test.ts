import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { Prontas } from "@/components/painel/modelos/prontas";
import type { ModeloDaGaleria } from "@/lib/modelos/painel-api";
import { lerMarca } from "@/lib/modelos/marca";
import { CriarComOBlog } from "./palavras-da-loja";

const blog: ModeloDaGaleria = { id: "blog", nome: "Blog", descricao: "", funil: "conteudo" as ModeloDaGaleria["funil"] };
const html = (modelo: ModeloDaGaleria, podePedir = true) => {
  const prontas: Extract<Prontas, { tipo: "ok" }> = {
    tipo: "ok", modelos: [modelo], paginas: [], marca: lerMarca(null), criando: null, erro: null, aoUsar: () => {},
  };
  return renderToStaticMarkup(createElement(CriarComOBlog, { prontas, podePedir }));
};

test("com o modelo no plano (ou loja de antes), o botão de criar", () => {
  assert.match(html(blog), /<button[^>]*>Criar com o modelo de blog<\/button>/);
  assert.doesNotMatch(html(blog), /vem no M/);
});

test("fora do plano: o tamanho no lugar do botão; o link só para quem pode pedir", () => {
  assert.match(html({ ...blog, foraDoPlano: "m" }), /Este modelo vem no M, R\$ 297 por mês\..*Quero o M/);
  const operador = html({ ...blog, foraDoPlano: "m" }, false);
  assert.match(operador, /vem no M/);
  assert.doesNotMatch(operador, /<button|<a /);
});
