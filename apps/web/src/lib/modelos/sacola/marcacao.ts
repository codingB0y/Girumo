/**
 * O que um modelo põe na página para vender: o botão de comprar, o que abre a sacola e a gaveta. Junto vão
 * `CSS_DA_SACOLA` no `css` e `SCRIPT_DA_SACOLA` no `script` do modelo. Puro.
 *
 * Os eventos saem dos atributos que a etiqueta já lê (`data-girumo-evento`, `data-girumo-produto`): nada aqui os conta.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import type { ContextoDaPagina } from "../tipos";
import { precoDeVenda } from "./conferir";

/**
 * "Comprar": um link de pagamento com um item. Com JavaScript ele põe na sacola; sem, leva direto ao pagamento.
 * `direto`: leva sempre ao pagamento, sem sacola (M12). Dentro de `[data-sacola-ficha]`, a quantidade é a do campo
 * `[data-sacola-quantidade]`.
 *
 * "" quando não dá para comprar (sem estoque, sem link): quem chama diz "acabou".
 */
export function comprar(c: ContextoDaPagina, sku: string, o: { classe?: string; direto?: true }, html: string): string {
  const classe = o.classe ? ` class="${o.classe}"` : "";
  if (c.modo === "previa") return `<a${classe}>${html}</a>`;
  const link = c.venda && Object.hasOwn(c.venda.links, sku) ? c.venda.links[sku] : null;
  const p = c.produtos.find((q) => q.sku === sku);
  if (!link || !p) return "";
  const id = escapeHtml(sku);
  const jeito = o.direto
    ? " data-sacola-direto"
    : ` data-sacola-por="${id}" data-sacola-preco="${precoDeVenda(p)}" data-girumo-evento="sacola"`;
  return `<a${classe} href="${escapeHtml(link)}" data-girumo-produto="${id}"${jeito}>${html}</a>`;
}

/** Abre a gaveta e mostra quantas peças há nela. Só aparece com JavaScript. `html` é o rótulo (ou `aria-label` do ícone). */
export function botaoDaSacola(c: ContextoDaPagina, o: { classe?: string }, html: string): string {
  const escondido = c.modo === "previa" ? "" : " hidden";
  return `<button type="button"${o.classe ? ` class="${o.classe}"` : ""} data-sacola-abrir aria-haspopup="dialog"${escondido}>${html} <span class="gs-conta" data-sacola-conta hidden></span></button>`;
}

/**
 * O frete de um produto só, sem sacola (M11, M12): o campo do CEP e as opções. Dentro de `[data-sacola-ficha]`, segue a
 * quantidade de `[data-sacola-quantidade]`. Vale o mesmo `CSS_DA_SACOLA` e `SCRIPT_DA_SACOLA`; sem JavaScript não aparece.
 *
 * "" na prévia, sem venda ou quando não dá para comprar o produto.
 */
export function freteDoProduto(c: ContextoDaPagina, sku: string): string {
  return freteDasOpcoes(c, [{ nome: "", skus: [sku] }]);
}

/**
 * O frete de uma página que vende conjuntos (M12): cada opção é cotada inteira, e com mais de uma a pessoa escolhe qual.
 * Fora de uma ficha, cada SKU segue a quantidade da ficha em que ele é vendido. `rotulo` troca "Calcular frete" e `campo`, o "CEP" de dentro
 * do campo.
 *
 * Opção que não dá para comprar fica de fora; sem nenhuma, "".
 */
export function freteDasOpcoes(c: ContextoDaPagina, opcoes: readonly { nome: string; skus: readonly string[] }[], rotulo = "", campo = ""): string {
  const links = c.modo === "previa" ? undefined : c.venda?.links;
  const aVenda = opcoes.filter((o) => links && o.skus.length && o.skus.every((sku) => Object.hasOwn(links, sku) && links[sku]));
  if (!aVenda.length) return "";
  const valor = (o: (typeof aVenda)[number]) => escapeHtml(o.skus.join(","));
  const uma = aVenda.length === 1;
  const lista = uma
    ? ""
    : `<select aria-label="Qual opção">${aVenda.map((o) => `<option value="${valor(o)}">${escapeHtml(o.nome)}</option>`).join("")}</select>`;
  const nome = (rotulo ? ` data-frete-rotulo="${escapeHtml(rotulo)}"` : "") + (campo ? ` data-frete-campo="${escapeHtml(campo)}"` : "");
  return `<div data-frete-sku="${uma ? valor(aVenda[0]!) : ""}"${nome} hidden>${lista}</div>`;
}

/**
 * A gaveta, uma por página, no fim do `corpo`. O script a preenche; o frete (M9b) entra em `data-sacola-frete`.
 *
 * `titulo`, `nota` e `continuar` (botão que fecha) são textos da loja, para o modelo que os tem; sem eles, a de sempre.
 * As frases fixas do script dizem "pedido": a loja escolhe entre sacola e carrinho nos textos dela.
 * `contas`: a gaveta com as três linhas (produtos, frete, total) e a entrega escolhida (M10b); os textos vão no atributo,
 * e quem a desenha é `SCRIPT_DA_GAVETA` (`loja/gaveta.ts`). `meta`: HTML pronto, antes dos itens (o brinde).
 */
export function gavetaDaSacola(
  c: ContextoDaPagina,
  o: { titulo?: string; nota?: string; continuar?: string; contas?: Record<string, string>; meta?: string } = {},
): string {
  if (c.modo === "previa" || !c.venda) return "";
  const rodape =
    (o.continuar ? `<button type="button" class="gs-continuar" data-sacola-fechar>${escapeHtml(o.continuar)}</button>` : "") +
    (o.nota ? `<p class="gs-nota">${escapeHtml(o.nota)}</p>` : "");
  const fim = `<div class="gs-fim" data-sacola-fim></div>${rodape ? `<div class="gs-rodape">${rodape}</div>` : ""}`;
  const contas = o.contas ? ` data-sacola-textos="${escapeHtml(JSON.stringify(o.contas))}"` : "";
  return (
    `<dialog class="gs${o.contas ? " gs-c" : ""}" aria-labelledby="gs-titulo" data-girumo-sacola="${escapeHtml(c.venda.sacola)}"${contas}>` +
    `<div class="gs-topo"><h2 id="gs-titulo" tabindex="-1">${escapeHtml(o.titulo || "Sua sacola")}</h2><button type="button" class="gs-fechar" data-sacola-fechar aria-label="Fechar a janela">&times;</button></div>` +
    '<p class="gs-aviso" role="status" data-sacola-aviso></p>' +
    (o.meta ?? "") +
    '<ul class="gs-itens" data-sacola-itens></ul>' +
    '<div data-sacola-frete hidden></div>' +
    (o.contas ? `<div class="gs-pe" hidden>${fim}</div>` : fim) +
    "</dialog>"
  );
}
