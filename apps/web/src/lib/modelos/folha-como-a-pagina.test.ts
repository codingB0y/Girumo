/** A frase que a folha de publicar mostra tem de ser a que a página escreve. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "./contexto";
import { lerMarca } from "./marca";
import { COMO_A_PAGINA_ESCREVE, faltaParaPublicar } from "./publicar";
import { MODELOS_PRONTOS } from "./registro";
import { lerVitrine } from "@/lib/stores/store-products";
import type { ArtigoNaLista, Campo, Conteudo, ItemDeLista, Modelo, ProdutoNaPagina } from "./tipos";

const MARCA = lerMarca({
  nome: "Loja Exemplo", whatsapp: "11999990000", cnpj: "11222333000181", endereco: "Rua Inventada, 10",
});
const PRODUTOS: ProdutoNaPagina[] = ["101", "102"].map((sku) => ({
  sku, produto: sku, nome: `Peça ${sku}`, slug: `peca-${sku}`, preco: 100, precoPromocional: null, temEstoque: true,
  fotos: [{ url: `https://fotos.exemplo.com.br/${sku}.jpg`, alt: "" }], categoria: "Conjuntos", vitrine: lerVitrine({}),
}));
/** O 101 sem estoque: há frase que só sai no produto esgotado. */
const ESGOTADOS: ProdutoNaPagina[] = PRODUTOS.map((p) => (p.sku === "101" ? { ...p, temEstoque: false, estoque: 0 } : p));
const ARTIGO: ArtigoNaLista = {
  caminho: "/blog/a", titulo: "Artigo", texto: "Resumo", categoria: "Guias", autor: "Autora", capa: null,
  publicadoEm: "2026-01-01T00:00:00Z", minutos: 3,
};

/** Curtas, para caber no campo de 24 letras. Cada uma prova uma mexida que a página pode fazer. */
const SONDAS = ["qx {mes} z", "qx {cnpj} z", "qx {endereco} z", "qx {loja} z", "qx **bb** z", "qx *bb* z", "qx [cc] z", "qx *b<b* z", "qx **b<b** z", "qx [c<c] z"];

type Promessa = { chave: string; caminho: readonly Campo[] };

function promessas(campos: readonly Campo[], antes: readonly Campo[] = []): Promessa[] {
  return campos.flatMap((c) => {
    const caminho = [...antes, c];
    if (c.tipo === "lista") return promessas(c.item, caminho);
    return c.tipo === "texto" && c.promessa ? [{ chave: caminho.map((x) => x.id).join("."), caminho }] : [];
  });
}
const doModelo = (m: Modelo) => promessas(m.partes.flatMap((p) => p.campos));

const FOTO = { midia: "foto_1", alt: "Foto" };

/**
 * O exemplo com o que falta para as seções aparecerem: foto, vídeo, produtos e, no item sondado, os textos e as chaves
 * vazios. O que o exemplo já diz fica como está.
 */
function cheio(campos: readonly Campo[], c: Conteudo | ItemDeLista, sondado: readonly Campo[], sonda: string, noItem: boolean): Conteudo {
  const novo: Conteudo = { ...c };
  for (const campo of campos) {
    const noCaminho = campo === sondado[0];
    if (campo.tipo === "foto") novo[campo.id] = FOTO;
    else if (campo.tipo === "video") novo[campo.id] = "https://youtu.be/dQw4w9WgXcQ";
    // Quem fica na página de compra não tem página no catálogo, e é nela que as promessas do produto saem.
    else if (campo.tipo === "produtos") novo[campo.id] = campo.id === "na_compra" ? [] : ["101", "102"].slice(0, campo.max);
    else if (campo.tipo === "lista") {
      const itens = (novo[campo.id] as ItemDeLista[] | undefined) ?? [];
      novo[campo.id] = (itens.length || !noCaminho ? itens : [{}]).map((item, i) =>
        cheio(campo.item, item, noCaminho && i === 0 ? sondado.slice(1) : [], sonda, noCaminho && i === 0));
    } else if (noItem && campo.tipo === "texto" && !campo.opcional) novo[campo.id] ??= "x";
    else if (noItem && campo.tipo === "liga") novo[campo.id] = true;
    if (noCaminho && sondado.length === 1) novo[campo.id] = sonda;
  }
  return novo;
}

/** O que o exemplo deixa para a loja escolher e sem o que a seção não aparece. */
const AJUSTES: Readonly<Record<string, Conteudo>> = {
  // A conta do lucro precisa das peças e do preço de revenda de cada produto.
  produto: { extras: ["101", "102"].map((sku) => ({ produto: [sku], pecas: "10", revenda: "20" })) },
  // A página de um produto dentro do catálogo, com a conta da revenda e o quadro de conferir.
  catalogo: {
    cartao_abre: "aqui", confere_titulo: "x", extras: ["101", "102"].map((sku) => ({ produto: [sku], pecas: "10", revenda: "20" })),
  },
  // A frase de fecho só sai para uma resposta que existe.
  quiz: { fecho_frases: [{ so_para: "comecando", texto: "x" }] },
};

const ENTIDADES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#x27;": "'" };
const solto = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (e) => ENTIDADES[e]!).replace(/\u00a0/g, " ");

/** Com e sem link de pagamento, com o produto esgotado e, no catálogo, a lista e o produto: há frase que só sai num destes casos. */
function pagina(modelo: Modelo, conteudo: Conteudo): string {
  const links = { "101": "https://pagar.exemplo.com.br/a", "102": "https://pagar.exemplo.com.br/b" };
  const filhos = modelo.filhos === "produto" ? ["peca-101"] : modelo.comPagina ? [null, "peca-101"] : [null];
  return filhos.flatMap((filho) => [PRODUTOS, ESGOTADOS].flatMap((produtos) => [links, { "101": links["101"] }, null].map((comLink) => modelo.corpo(montarContexto({
    modelo, modo: "publica", conteudo, marca: MARCA, lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
    produtos, filho, artigos: [ARTIGO], chats: ["gw_0123456789abcdef"],
    venda: comLink && { sacola: "s", links: comLink },
    brinde: { sku: "101", nome: "Meia", minimo: 150, foto: null },
  }))))).join("");
}

test("todo modelo com promessa tem linha em COMO_A_PAGINA_ESCREVE", () => {
  for (const [id, p] of Object.entries(MODELOS_PRONTOS)) {
    if (doModelo(p.modelo).length) {
      assert.ok(Object.hasOwn(COMO_A_PAGINA_ESCREVE, id), `${id}: diga em COMO_A_PAGINA_ESCREVE (publicar.ts) como a página escreve as promessas`);
    }
  }
});

for (const [id, { modelo }] of Object.entries(MODELOS_PRONTOS)) {
  const chaves = doModelo(modelo);
  if (!chaves.length) continue;
  test(`${id}: a folha mostra cada promessa como a página escreve`, () => {
    const erros: string[] = [];
    const campos = modelo.partes.flatMap((p) => p.campos);
    for (const { chave, caminho } of chaves) {
      // Número que a página só usa numa conta: nunca é escrito como frase.
      if (chave === "extras.revenda") continue;
      for (const sonda of SONDAS) {
        const conteudo = cheio(campos, { ...modelo.exemplo, ...AJUSTES[id] }, caminho, sonda, false);
        const falta = faltaParaPublicar({
          modelo, conteudo, marca: MARCA, confirmadas: [], escondidas: [], grupos: {}, chats: [], caminhos: [],
        }).find((f) => f.confirmar === chave);
        const mostrada = falta?.frases?.[0];
        const html = pagina(modelo, conteudo);
        const textos = [solto(html), solto(html.replace(/<[^>]*>/g, ""))];
        if (!mostrada) erros.push(`${chave} "${sonda}": a folha não mostra a frase`);
        else if (!textos.some((t) => t.includes(mostrada))) {
          const i = textos[0].indexOf("qx ");
          erros.push(`${chave} "${sonda}": folha="${mostrada}" página=${i < 0 ? "(nada)" : JSON.stringify(textos[0].slice(i, i + 50))}`);
        }
      }
    }
    assert.deepEqual(erros, []);
  });
}
