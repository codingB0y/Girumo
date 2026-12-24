/** Modelo que só existe nos testes: uma prateleira com sacola e uma ficha de compra direta. Não entra em `registro.ts`. */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { parte, produtosDoCampo } from "../partes";
import { CSS_DA_SACOLA } from "../sacola/css";
import { botaoDaSacola, comprar, freteDoProduto, gavetaDaSacola } from "../sacola/marcacao";
import { SCRIPT_DA_SACOLA } from "../sacola/script.gerado";
import type { Modelo } from "../tipos";

export const modeloDaSacola: Modelo = {
  id: "loja",
  versao: 1,
  nome: "Modelo de teste da sacola",
  descricao: "Só nos testes",
  funil: "loja",
  partes: [
    {
      id: "vitrine",
      nome: "Vitrine",
      campos: [
        { id: "produtos", nome: "Produtos", tipo: "produtos", min: 0, max: 40, opcional: true },
        { id: "direto", nome: "Compra direta", tipo: "produtos", min: 0, max: 4, opcional: true },
      ],
    },
  ],
  exemplo: { produtos: [], direto: [] },
  css:
    ":root{--marca-principal:#0B6B4F;--marca-destaque:#F2B705;--marca-fundo:#FFFFFF;--marca-texto:#1A1A1A;" +
    "--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#1A1A1A}" +
    "body{margin:0;background:var(--marca-fundo);color:var(--marca-texto);font:16px/1.5 system-ui,sans-serif}" +
    ".ms-comprar{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;background:var(--marca-principal);color:var(--marca-sobre-principal)}" +
    CSS_DA_SACOLA,
  corpo(c) {
    const fichas = produtosDoCampo(c, "produtos")
      .map((p) => `<article data-sacola-ficha><h2>${escapeHtml(p.nome)}</h2>${comprar(c, p.sku, { classe: "ms-comprar" }, "Comprar") || "<p>Acabou</p>"}</article>`)
      .join("");
    const diretas = produtosDoCampo(c, "direto")
      .map((p) =>
        `<article data-sacola-ficha><h2>Direto: ${escapeHtml(p.nome)}</h2><label>Quantidade <input type="number" min="1" max="99" value="1" data-sacola-quantidade></label>` +
        `${comprar(c, p.sku, { classe: "ms-comprar", direto: true }, "Comprar agora")}${freteDoProduto(c, p.sku)}</article>`)
      .join("");
    return `<header>${botaoDaSacola(c, {}, "Sacola")}</header><main>${parte(c, "vitrine", { tag: "section" }, fichas + diretas)}</main>${gavetaDaSacola(c)}`;
  },
  script: SCRIPT_DA_SACOLA,
};
