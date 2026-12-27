import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { iniciarHistorico } from "@/lib/modelos/editor";
import type { RespostaDoEditor } from "@/lib/modelos/painel-api";
import { modeloCatalogo } from "@/lib/modelos/catalogo";
import { modeloInicio } from "@/lib/modelos/inicio";
import { modeloLoja } from "@/lib/modelos/loja";
import { modeloProduto } from "@/lib/modelos/produto";
import { modeloDeTeste } from "@/lib/modelos/teste/modelo-de-teste";

import { TelaDoEditor } from "./editor";
import { lerRespostaDoPatch, type EditorPagina } from "./use-editor-pagina";

const noop = () => {};
// Dados fictícios (repo público).
const RESPOSTA: RespostaDoEditor = {
  pagina: {
    id: "22222222-2222-4222-8222-222222222222",
    modelo: "grupo-vip",
    nome: "Página de Natal",
    caminho: "/grupo-vip",
    situacao: "rascunho",
    atualizadaEm: "2026-12-24T12:00:00.000Z",
    criadaEm: "2026-12-24T12:00:00.000Z",
    publicadaEm: null,
    versao: null,
    rev: 1,
    versaoDoModelo: 1,
    rascunho: modeloDeTeste.exemplo,
    escondidas: [],
    confirmadas: [],
    busca: {},
  } as RespostaDoEditor["pagina"],
  marca: { nome: "Loja Exemplo", logo: null, cores: { principal: "", destaque: "", fundo: "", texto: "" }, cnpj: null, endereco: null, whatsapp: "5511900000000", instagram: null, politicas: [] },
  endereco: null,
  campanhas: [],
  chats: [],
  paginas: [],
  redirecionamentos: {},
  publicada: null,
  dominio: null,
  dominioDoSite: null,
};

function editor(over: Partial<EditorPagina> = {}): EditorPagina {
  return {
    carga: "ok",
    resposta: RESPOSTA,
    modelo: modeloDeTeste,
    rascunho: iniciarHistorico({ conteudo: modeloDeTeste.exemplo, escondidas: [] }).atual,
    invalidos: [],
    erros: [],
    produtos: [],
    produtosFalharam: false,
    recarregarProdutos: noop,
    descartar: noop,
    situacao: "salvo",
    falha: null,
    campoDaFalha: null,
    sujo: false,
    podeDesfazer: false,
    carregar: noop,
    aplicar: noop,
    alternarEscondida: noop,
    desfazer: noop,
    tentarDeNovo: noop,
    carregarASalva: noop,
    excluir: noop,
    emAcao: false,
    acao: async () => ({ tipo: "ocupado" }),
    ...over,
  };
}
function html(over: Partial<EditorPagina> = {}, parte = "chamada"): string {
  return renderToStaticMarkup(createElement(TelaDoEditor, {
    editor: editor(over), selecao: { parte, daLista: 0 }, aba: "campos", largura: "celular",
    aoEscolherParte: noop, aoEscolherAba: noop, aoTrocarLargura: noop,
  }));
}

test("cabeçalho, partes, prévia e campos da parte escolhida", () => {
  const h = html();
  assert.match(h, /href="\/painel\/pages"[^>]*>[\s\S]*?Páginas</);
  assert.match(h, /<h1[^>]*>Página de Natal<\/h1>/);
  assert.match(h, /aria-live="polite"[^>]*>[\s\S]*?Rascunho salvo/);
  assert.match(h, /A ordem e o desenho são do modelo\./);
  assert.match(h, /aria-pressed="true"[\s\S]*?Chamada/);
  assert.match(h, /Role para ver tudo\. Escreva ao lado e veja mudar aqui\./);
  assert.match(h, /sandbox="allow-same-origin"/);
  assert.doesNotMatch(h, /allow-scripts/);
  assert.match(h, /<h2[^>]*>Chamada<\/h2>/);
  assert.match(h, /id="campo-titulo"/);
  assert.match(h, /role="tablist"/);
  assert.match(h, />Ver no computador</);
  assert.match(h, />Excluir rascunho</);
  assert.match(h, /<button[^>]*disabled=""[^>]*>Desfazer</);
  assert.doesNotMatch(h, /Publicar|Esconder esta parte/);
});

test("no computador, a lista de partes e a prévia ficam à vista enquanto os campos rolam", () => {
  const h = html();
  assert.match(h, /<div class="xl:sticky xl:top-\[72px\]"><nav [^>]*class="[^"]*xl:max-h-\[calc\(100dvh-168px\)\] xl:overflow-y-auto"/);
  assert.match(h, /id="modelo-painel-previa"[^>]*class="[^"]*xl:sticky xl:top-\[72px\]/);
  // Os campos rolam com a página, sem caixa própria.
  assert.doesNotMatch(/<section id="modelo-painel-campos"[^>]*>/.exec(h)![0], /sticky|overflow/);
});

test("página publicada não oferece excluir; parte que pode esconder oferece", () => {
  const publicada = { ...RESPOSTA, pagina: { ...RESPOSTA.pagina, versao: 1 } as RespostaDoEditor["pagina"] };
  assert.doesNotMatch(html({ resposta: publicada }), /Excluir rascunho/);
  assert.match(html({}, "beneficios"), />Esconder esta parte</);
  const escondida = html({ rascunho: { conteudo: modeloDeTeste.exemplo, escondidas: ["beneficios"] } }, "beneficios");
  assert.match(escondida, />Mostrar esta parte</);
  assert.match(escondida, />escondida</);
});

test("catálogo com página por produto: as partes dela só com a opção ligada, e escolher uma abre um produto na prévia", () => {
  const vitrine = { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] };
  const produtos = ["Alfa", "Beta"].map((nome, i) => ({
    sku: `10${i}`, produto: `p${i}`, nome: `Kit ${nome}`, slug: `kit-${nome.toLowerCase()}`, preco: 100, precoPromocional: null, temEstoque: true, fotos: [], categoria: null, vitrine,
  }));
  const tela = (cartao_abre: string, parte: string) => html({
    modelo: modeloCatalogo, produtos, rascunho: { conteudo: { ...modeloCatalogo.exemplo, cartao_abre }, escondidas: [] },
    resposta: { ...RESPOSTA, pagina: { ...RESPOSTA.pagina, modelo: "catalogo", caminho: "/catalogo" } },
  }, parte);
  const naPrevia = (h: string) => /srcDoc="([^"]*)"/i.exec(h)![1]!;
  const daLista = tela("aqui", "ficha");
  assert.match(daLista, />Página do produto</);
  assert.doesNotMatch(naPrevia(daLista), /k-hero/);
  assert.doesNotMatch(daLista, /Ver com o produto/);
  const doProduto = tela("aqui", "pagina-conta");
  assert.match(doProduto, /<h2[^>]*>Página do produto: conta da revenda<\/h2>/);
  assert.match(naPrevia(doProduto), /k-hero[\s\S]*Kit Alfa/);
  assert.match(doProduto, /Ver com o produto[\s\S]*Kit Alfa[\s\S]*Kit Beta/);
  // Desligada depois de escolhida: o editor volta à primeira parte, e a prévia, à lista.
  const desligada = tela("compra", "pagina-conta");
  assert.doesNotMatch(desligada, />Página do produto/);
  assert.match(desligada, new RegExp(`<h2[^>]*>${modeloCatalogo.partes[0]!.nome}</h2>`));
  assert.doesNotMatch(naPrevia(desligada), /k-hero/);
});

test("situação do salvamento", () => {
  assert.match(html({ situacao: "pendente" }), /Alterações não salvas/);
  assert.match(html({ situacao: "salvando" }), /Salvando…/);
  const invalido = html({ situacao: "invalido", erros: [{ campo: "titulo", nome: "Título", mensagem: "Até 80 caracteres." }] });
  assert.match(invalido, /aria-live="polite"[^>]*><button[^>]*>Corrija Título em Chamada<\/button>/);
  assert.match(invalido, />Chamada<\/span><span[^>]*>[^<]*<\/span><span[^>]*>corrigir 1 campo</);
  assert.match(invalido, /id="campo-titulo-erro"/);
  const conflito = html({ situacao: "conflito" });
  assert.match(conflito, /Outra pessoa salvou antes\. O que você digitou continua na tela\./);
  assert.match(conflito, />Carregar a versão salva</);
  const falhou = html({ situacao: "falhou" });
  assert.match(falhou, /Não salvou/);
  assert.match(falhou, />Tentar de novo</);
});

test("campo que voltou ao exemplo é avisado", () => {
  assert.match(html({ invalidos: [{ campo: "titulo", nome: "Título" }] }), /pn-aviso[\s\S]*voltaram ao texto de exemplo[\s\S]*Título[\s\S]*A troca é salva na sua próxima mudança\./);
});

test("carregando, erro, página que não existe e modelo desconhecido", () => {
  const sem = { resposta: null, modelo: null, rascunho: null };
  assert.match(html({ ...sem, carga: "carregando" }), /Carregando a página…/);
  assert.match(html({ ...sem, carga: "erro" }), />Tentar de novo</);
  assert.match(html({ ...sem, carga: "nao_achou" }), /Esta página não existe[\s\S]*href="\/painel\/pages"/);
  assert.match(html({ ...sem, carga: "sem_modelo" }), /modelo desta página[\s\S]*href="\/painel\/pages"/);
});

test("resposta do PATCH", () => {
  assert.deepEqual(lerRespostaDoPatch(200, { rev: 3 }), { tipo: "ok", rev: 3 });
  assert.deepEqual(lerRespostaDoPatch(409, { error: "Outra pessoa salvou antes.", motivo: "rev" }), { tipo: "conflito" });
  assert.deepEqual(lerRespostaDoPatch(409, { error: "O modelo não está disponível." }), { tipo: "falhou", mensagem: "O modelo não está disponível." });
  assert.deepEqual(lerRespostaDoPatch(500, null), { tipo: "falhou", mensagem: null });
  assert.deepEqual(lerRespostaDoPatch(200, {}), { tipo: "falhou", mensagem: null });
});

// ---- brinde recusado (F3) ----

function comBrinde(modelo: typeof modeloLoja, parte: string, brindeRecusado?: RespostaDoEditor["brindeRecusado"]): string {
  return html({
    modelo,
    resposta: { ...RESPOSTA, pagina: { ...RESPOSTA.pagina, modelo: modelo.id }, ...(brindeRecusado ? { brindeRecusado } : {}) },
    rascunho: iniciarHistorico({ conteudo: modelo.exemplo, escondidas: [] }).atual,
  }, parte);
}
const AVISO = /Tem um brinde cadastrado na Yampi/;

test("brinde recusado: o aviso fica na parte do brinde e na da sacola", () => {
  assert.match(comBrinde(modeloLoja, "brinde", "desativado"), /Tem um brinde cadastrado na Yampi, mas ele está desligado lá\. Ligue na Yampi: se as datas, o estoque e a regra deixarem, ele aparece aqui\./);
  for (const modelo of [modeloLoja, modeloInicio, modeloProduto]) assert.match(comBrinde(modelo, "gaveta", "prazo"), /acaba hoje/);
  assert.match(comBrinde(modeloLoja, "brinde", "produto"), /esgotado ou saiu do catálogo/);
  for (const motivo of ["regra", "quantidade", "tipo", "valor", "restricao"] as const) {
    assert.match(comBrinde(modeloLoja, "brinde", motivo), /A regra dele na Yampi é de um tipo que a página ainda não mostra\./);
  }
});

test("brinde recusado: nada muda nas outras partes, sem recusa ou em modelo sem brinde", () => {
  assert.doesNotMatch(comBrinde(modeloLoja, "topo", "desativado"), AVISO);
  assert.doesNotMatch(comBrinde(modeloLoja, "brinde"), AVISO);
  assert.doesNotMatch(comBrinde({ ...modeloLoja, mostraBrinde: false }, "brinde", "desativado"), AVISO);
});
