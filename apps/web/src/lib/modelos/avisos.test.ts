import assert from "node:assert/strict";
import { test } from "node:test";

import { avisoDoCampo, avisosDaPublicacao, produtosPorSlug, type DadosDosAvisos, type SituacaoDoProduto } from "./avisos";
import { modeloCatalogo } from "./catalogo";
import { modeloInicio } from "./inicio";
import { modeloLoja } from "./loja";
import { montarContexto } from "./contexto";
import { lerMarca } from "./marca";
import { modeloOferta } from "./oferta";
import { modeloProduto } from "./produto";
import { modeloQuiz } from "./quiz";
import { conferirSacola } from "./sacola/conferir";
import { modeloDeTeste } from "./teste/modelo-de-teste";
import { modeloTexto } from "./texto";
import type { Campo, Conteudo, ItemDeLista, Modelo, PapelDosProdutos } from "./tipos";

const P = (nome: string, o: Partial<SituacaoDoProduto> = {}): SituacaoDoProduto => ({ nome, aparece: true, temEstoque: true, temLink: true, ...o });
const DADOS: DadosDosAvisos = {
  paginas: [
    { caminho: "/no-ar", nome: "No ar", modelo: "oferta", situacao: "no_ar" },
    { caminho: "/rascunho", nome: "Página nova", modelo: "oferta", situacao: "rascunho" },
    { caminho: "/pausada", nome: "Página de Natal", modelo: "oferta", situacao: "pausada" },
  ],
  redirecionamentos: { "/antiga": "/no-ar", "/antiga-pausada": "/pausada", "/antiga-solta": "/sumiu" },
  produtos: new Map([
    ["1", P("Kit Body")], ["2", P("Kit Moletom", { aparece: false })], ["3", P("Vestido", { temEstoque: false })], ["4", P("Conjunto", { temLink: false })],
    ["5", P("Calça", { aparece: false })], ["6", P("Blusa", { aparece: false })], ["7", P("Meia", { aparece: false })], ["8", P("Saia", { temEstoque: false })],
  ]),
  produtosDoLink: null,
  whatsapp: true,
};
const LINK: Campo = { id: "botao", nome: "Botão", tipo: "link" };
const produtos = (papel?: PapelDosProdutos): Campo => ({ id: "produtos", nome: "Produtos", tipo: "produtos", min: 1, max: 9, ...(papel ? { papel } : {}) });
const link = (valor: unknown, o: Partial<DadosDosAvisos> = {}) => avisoDoCampo(LINK, valor, { ...DADOS, ...o });
const escolha = (skus: string[], papel?: PapelDosProdutos, o: Partial<DadosDosAvisos> = {}) => avisoDoCampo(produtos(papel), skus, { ...DADOS, ...o });

test("botão para página: só avisa quando ela existe e não está no ar", () => {
  const pagina = (caminho: string) => link({ tipo: "pagina", caminho });
  assert.equal(pagina("/no-ar"), null);
  assert.equal(pagina("/rascunho"), "“Página nova” ainda não está no ar. Este botão só aparece depois que você publicar essa página.");
  assert.equal(pagina("/pausada"), "“Página de Natal” está pausada. Este botão só aparece quando ela voltar ao ar.");
  // Endereço antigo vale pela página para onde ele leva.
  assert.equal(pagina("/antiga"), null);
  assert.match(pagina("/antiga-pausada")!, /^“Página de Natal” está pausada/);
  // Endereço antigo que não leva a página nenhuma: publicar não trava nele, e o botão some.
  assert.equal(pagina("/antiga-solta"), "/antiga-solta não leva mais a uma página da loja, e este botão não aparece. Escolha outra página.");
  // A que não existe em lugar nenhum é pendência, e trava: aqui não repete.
  for (const caminho of ["/sumiu", "/constructor"]) assert.equal(pagina(caminho), null);
});

test("rascunho num endereço antigo: até ir ao ar, o botão segue para a página que mudou dali", () => {
  const para = (destino: string) => link({ tipo: "pagina", caminho: "/rascunho" }, { redirecionamentos: { "/rascunho": destino } });
  assert.equal(para("/no-ar"), "“Página nova” ainda não está no ar. Até você publicar essa página, este botão leva a “No ar”.");
  for (const destino of ["/pausada", "/sumiu"]) assert.match(para(destino)!, /^“Página nova” ainda não está no ar\. Este botão só aparece depois/);
});

test("outros destinos não têm aviso; campo vazio também não", () => {
  for (const v of [null, undefined, "", { tipo: "whatsapp" }, { tipo: "url", url: "https://loja-exemplo.com.br" }, { tipo: "grupo", campanha: "x" }]) {
    assert.equal(link(v), null);
  }
  assert.equal(avisoDoCampo({ id: "t", nome: "Título", tipo: "texto", max: 80 }, "/rascunho", DADOS), null);
  assert.equal(escolha([], "compra"), null);
});

const PARA_PRODUTO = { tipo: "produto", slug: "kit-body" };
const emProduto = (situacao: "no_ar" | "rascunho" | "pausada", modelo = "produto") => [{ caminho: "/produto", nome: "Produto", modelo, situacao }];
const doLink = produtosPorSlug([
  { slug: "kit-body", nome: "Kit Body - 2", ativo: true, visivel: true }, { slug: "kit-body", nome: "Kit Body - 4", ativo: true, visivel: true },
  { slug: "escondido", nome: "Vestido", ativo: true, visivel: false },
  { slug: "antigo", nome: "Saia", ativo: false, visivel: true },
  // Variação escondida à venda e outra visível fora do catálogo: a página não abre.
  { slug: "misto", nome: "Meia", ativo: true, visivel: false }, { slug: "misto", nome: "Meia", ativo: false, visivel: true },
]);
const produtoNoBotao = (slug: string, o: Partial<DadosDosAvisos> = {}) =>
  link({ tipo: "produto", slug }, { paginas: emProduto("no_ar"), produtosDoLink: doLink, ...o });

test("botão para produto: primeiro a regra da página em /produto", () => {
  const sem = "A loja não tem página de produto, e este botão não aparece. Crie uma com o modelo Produto no endereço /produto.";
  assert.equal(link(PARA_PRODUTO), sem);
  assert.equal(link(PARA_PRODUTO, { redirecionamentos: { "/produto": "/sumiu" } }), sem);
  assert.equal(link(PARA_PRODUTO, { paginas: emProduto("no_ar", "oferta") }),
    "“Produto”, no endereço /produto, não é do modelo Produto, e este botão não aparece.");
  assert.equal(link(PARA_PRODUTO, { paginas: emProduto("rascunho") }),
    "“Produto” ainda não está no ar. Este botão só aparece depois que você publicar essa página.");
  assert.equal(link(PARA_PRODUTO, { paginas: emProduto("pausada") }), "“Produto” está pausada. Este botão só aparece quando ela voltar ao ar.");
  assert.equal(link(PARA_PRODUTO, { paginas: emProduto("no_ar") }), null);
  // A página que mudou de endereço leva o botão junto.
  const mudou = { paginas: [{ caminho: "/peca", nome: "Peça", modelo: "produto", situacao: "no_ar" as const }], redirecionamentos: { "/produto": "/peca" } };
  assert.equal(link(PARA_PRODUTO, mudou), null);
});

test("botão para produto: depois, o produto escolhido", () => {
  assert.equal(produtoNoBotao("kit-body"), null);
  assert.equal(produtoNoBotao("sumiu"), "O produto deste botão não existe na loja. Escolha outro.");
  assert.equal(produtoNoBotao("escondido"), "“Vestido” está escondido na loja: este botão leva a uma página que não abre.");
  assert.equal(produtoNoBotao("misto"), "“Meia” está escondido na loja: este botão leva a uma página que não abre.");
  assert.equal(produtoNoBotao("antigo"), "“Saia” saiu do catálogo: a página dele avisa que acabou.");
  assert.equal(produtoNoBotao("sumiu", { produtosDoLink: null }), null);
});

test("produto escondido ou fora do catálogo: a mesma frase em todo papel, no singular e no plural", () => {
  for (const papel of [undefined, "compra", "indica"] as const) {
    assert.equal(escolha(["1"], papel), null);
    assert.equal(escolha(["2"], papel), "“Kit Moletom”: escondido ou fora do catálogo. Não aparece na página.");
  }
  assert.equal(escolha(["1", "2", "5"]), "“Kit Moletom” e “Calça”: escondidos ou fora do catálogo. Não aparecem na página.");
  assert.equal(escolha(["2", "5", "6", "7"]), "“Kit Moletom”, “Calça”, “Blusa” e mais 1: escondidos ou fora do catálogo. Não aparecem na página.");
  // SKU que a loja não tem mais: sai pelo número.
  assert.match(escolha(["99"])!, /^“99”: escondido ou fora do catálogo\./);
});

test("sem estoque e sem link: cada papel diz o que a página faz, e a que só mostra não diz nada", () => {
  assert.equal(escolha(["3"], "compra"), "Sem estoque agora: “Vestido”. Não dá para comprar até o estoque voltar.");
  assert.equal(escolha(["3"], "indica"), "Sem estoque agora: “Vestido”. Não aparece na página até o estoque voltar.");
  assert.equal(escolha(["3", "8"], "indica"), "Sem estoque agora: “Vestido” e “Saia”. Não aparecem na página até o estoque voltar.");
  assert.equal(escolha(["4"], "compra"), "Sem link de pagamento: “Conjunto”. O botão leva ao WhatsApp da loja.");
  assert.equal(escolha(["4"], "compra", { whatsapp: false }), "Sem link de pagamento: “Conjunto”. Sem o WhatsApp da loja cadastrado, o botão aparece como “Indisponível”.");
  assert.equal(
    escolha(["2", "3", "4"], "compra"),
    "“Kit Moletom”: escondido ou fora do catálogo. Não aparece na página. Sem estoque agora: “Vestido”. Não dá para comprar até o estoque voltar. " +
    "Sem link de pagamento: “Conjunto”. O botão leva ao WhatsApp da loja.",
  );
  assert.equal(escolha(["3", "4"]), null);
  assert.equal(escolha(["4"], "indica"), null);
});

test("compra junta: vale só o que acontece com a opção inteira", () => {
  assert.equal(escolha(["1", "2", "3", "4"], "compra_junta"), "“Kit Moletom”: escondido ou fora do catálogo. Esta opção não aparece na página.");
  assert.equal(escolha(["3", "4"], "compra_junta"), "Sem estoque agora: “Vestido”. Esta opção fica sem botão de comprar até o estoque voltar.");
  assert.equal(escolha(["1", "4"], "compra_junta"), "Sem link de pagamento: “Conjunto”. O botão leva ao WhatsApp da loja.");
  assert.equal(escolha(["1"], "compra_junta"), null);
});

test("produtos ainda não lidos: nada a dizer; campo que só acrescenta dado, também não", () => {
  assert.equal(escolha(["2", "99"], "compra", { produtos: null }), null);
  assert.equal(escolha(["2", "3"], "dados"), null);
});

test("a página inteira: na ordem da tela, dentro de lista, e parte escondida fica de fora", () => {
  const modelo: Modelo = {
    ...modeloDeTeste,
    partes: [
      { id: "topo", nome: "Topo", campos: [LINK] },
      { id: "opcoes", nome: "Opções", campos: [{ id: "opcoes", nome: "Opções", tipo: "lista", min: 1, max: 4, item: [produtos("compra_junta")] }] },
      { id: "fim", nome: "Fim", podeEsconder: true, campos: [{ ...LINK, id: "fim_botao", nome: "Botão do fim" }] },
    ],
  };
  const conteudo: Conteudo = {
    botao: { tipo: "pagina", caminho: "/pausada" },
    opcoes: [{ produtos: ["1"] }, { produtos: ["2"] }],
    fim_botao: { tipo: "pagina", caminho: "/rascunho" },
  };
  const pagina = { modelo, conteudo, escondidas: [] as string[] };
  assert.deepEqual(avisosDaPublicacao(pagina, DADOS).map((a) => [a.parte, a.campo, a.nome]), [
    ["topo", "botao", "Botão"], ["opcoes", "opcoes.1.produtos", "Produtos"], ["fim", "fim_botao", "Botão do fim"],
  ]);
  assert.deepEqual(avisosDaPublicacao({ ...pagina, escondidas: ["fim"] }, DADOS).map((a) => a.campo), ["botao", "opcoes.1.produtos"]);
  // Só vale esconder o que o modelo deixa.
  assert.equal(avisosDaPublicacao({ ...pagina, escondidas: ["topo"] }, DADOS).length, 3);
  assert.deepEqual(avisosDaPublicacao({ ...pagina, conteudo: {} }, DADOS), []);
  // A parte da página de um produto só avisa com a opção dela ligada.
  const comOpcao = { ...modelo, partes: modelo.partes.map((p) => (p.id === "fim" ? { ...p, doProduto: { campo: "abre", valor: "aqui" } } : p)) };
  const daOpcao = (abre: string) => avisosDaPublicacao({ ...pagina, modelo: comOpcao, conteudo: { ...conteudo, abre } }, DADOS).map((a) => a.parte);
  assert.deepEqual([daOpcao("compra"), daOpcao("aqui")], [["topo", "opcoes"], ["topo", "opcoes", "fim"]]);
});

/** A página que a visita recebe, montada com o mesmo catálogo de `DADOS`, e os avisos dela por campo. */
function noAr(modelo: Modelo, conteudo: Conteudo, whatsapp = true) {
  const visiveis = [...DADOS.produtos!].filter(([, p]) => p.aparece);
  const tabela = visiveis.map(([sku, p]) => ({
    sku, nome: p.nome, foto: null, preco: 100, precoPromocional: null, estoque: p.temEstoque ? 5 : 0, peso: null, altura: null, largura: null, comprimento: null,
    checkoutHost: p.temLink ? "pagar.loja-exemplo.com.br" : null, checkoutToken: p.temLink ? `TOKEN00${sku}` : null,
  }));
  const pagar = (skus: string[]) => conferirSacola(skus.map((sku) => ({ sku, quantidade: 1 })), tabela, "https://www.girumo.com.br/s/loja-a/x");
  const html = modelo.corpo(montarContexto({
    modelo, modo: "publica", conteudo, marca: lerMarca({ nome: "Loja Exemplo", whatsapp: whatsapp ? "11900000000" : null }),
    lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [],
    produtos: visiveis.map(([sku, p]) => ({
      sku, produto: sku, nome: p.nome, slug: `p-${sku}`, preco: 100, precoPromocional: null, temEstoque: p.temEstoque,
      fotos: [{ url: `https://loja-exemplo.com.br/${sku}.jpg`, alt: p.nome }], categoria: null,
      vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
    })),
    venda: {
      sacola: "girumo_sacola_aaaaaaaa", conjunto: (itens) => pagar(itens.map((i) => i.sku)),
      links: Object.fromEntries(visiveis.flatMap(([sku]) => pagar([sku]).pagamentos.map((p) => [sku, p.url]))),
    },
  }));
  const avisos = avisosDaPublicacao({ modelo, conteudo, escondidas: [] }, { ...DADOS, whatsapp });
  return { html, avisos: Object.fromEntries(avisos.map((a) => [a.campo, a.texto])) };
}

test("oferta: cada frase é o que a página faz com a opção", () => {
  const com = (skus: string[], whatsapp = true) => {
    const conteudo: Conteudo = { ...modeloOferta.exemplo, kits: [{ produtos: ["1"], pecas: "10" }, { produtos: skus, pecas: "10", nome: "A opção" }] };
    const { html, avisos } = noAr(modeloOferta, conteudo, whatsapp);
    const ficha = (html.match(/<article class="ficha[\s\S]*?<\/article>/g) ?? []).find((f) => f.includes("A opção"));
    return { ficha, aviso: avisos["kits.1.produtos"] };
  };
  const boa = com(["1"]);
  assert.equal(boa.aviso, undefined);
  assert.match(boa.ficha!, /href="https:\/\/pagar\.loja-exemplo\.com\.br/);

  const escondida = com(["1", "2"]);
  assert.match(escondida.aviso, /Esta opção não aparece na página\.$/);
  assert.equal(escondida.ficha, undefined);

  // Um sem estoque e outro sem link: a opção só diz que acabou.
  const acabou = com(["3", "4"]);
  assert.match(acabou.aviso, /Esta opção fica sem botão de comprar até o estoque voltar\.$/);
  assert.doesNotMatch(acabou.ficha!, /href=/);

  const semLink = com(["4"]);
  assert.match(semLink.aviso, /O botão leva ao WhatsApp da loja\.$/);
  assert.match(semLink.ficha!, /href="https:\/\/wa\.me\//);
  const semNada = com(["4"], false);
  assert.match(semNada.aviso, /o botão aparece como “Indisponível”\.$/);
  assert.match(semNada.ficha!, /Indisponível/);
  assert.doesNotMatch(semNada.ficha!, /href=/);
});

test("quiz: sem estoque ou escondido, o produto sai do resultado", () => {
  const [item] = modeloQuiz.exemplo.indicados as ItemDeLista[];
  const { html, avisos } = noAr(modeloQuiz, { ...modeloQuiz.exemplo, indicados: ["1", "3", "2"].map((sku) => ({ ...item, produto: [sku] })) });
  assert.deepEqual([...html.matchAll(/data-cartao="(\d+)"/g)].map((m) => m[1]), ["0"]);
  assert.deepEqual(avisos, {
    "indicados.1.produto": "Sem estoque agora: “Vestido”. Não aparece na página até o estoque voltar.",
    "indicados.2.produto": "“Kit Moletom”: escondido ou fora do catálogo. Não aparece na página.",
  });
});

test("quiz: num pedido com mais de um produto, o que falta leva a indicação inteira", () => {
  const [item] = modeloQuiz.exemplo.indicados as ItemDeLista[];
  const pedido = (extra: string) => ({ ...item, produto: ["1"], mais: [{ produto: [extra], quantidade: "2" }] });
  const { html, avisos } = noAr(modeloQuiz, { ...modeloQuiz.exemplo, indicados: [pedido("3"), pedido("2"), pedido("4")] });
  // Sem estoque e escondido tiram o pedido; sem link de pagamento ele continua, só pelo WhatsApp, e não há o que avisar.
  assert.deepEqual([...html.matchAll(/data-cartao="(\d+)"/g)].map((m) => m[1]), ["2"]);
  assert.deepEqual(avisos, {
    "indicados.0.mais.0.produto": "Sem estoque agora: “Vestido”. Não aparece na página até o estoque voltar.",
    "indicados.1.mais.0.produto": "“Kit Moletom”: escondido ou fora do catálogo. Não aparece na página.",
  });
});

test("catálogo: nas fotos que passam só o escondido sai; na conta por peça, nada a dizer", () => {
  const conteudo: Conteudo = { ...modeloCatalogo.exemplo, esteira: ["1", "2", "3"], extras: [{ produto: ["2"], pecas: "10" }, { produto: ["3"], pecas: "10" }] };
  const { html, avisos } = noAr(modeloCatalogo, conteudo);
  const fotos = /<div class="esteira"[\s\S]*?<\/ul>/.exec(html)![0];
  assert.deepEqual([...new Set([...fotos.matchAll(/exemplo\.com\.br\/(\d)\.jpg/g)].map((m) => m[1]))], ["1", "3"]);
  assert.deepEqual(avisos, { esteira: "“Kit Moletom”: escondido ou fora do catálogo. Não aparece na página." });
});

test("loja: esgotado não se compra, sem link vira conversa, escondido sai; detalhes por produto não avisam", () => {
  const conteudo: Conteudo = {
    ...modeloLoja.exemplo, botao_esgotado: "", destaque_produtos: ["1", "2", "3", "4"], extras: [{ produto: ["2"], pecas: "10" }, { produto: ["3"], pecas: "10" }],
  };
  const { html, avisos } = noAr(modeloLoja, conteudo);
  const cartao = (nome: string) => (html.match(/<li class="cartao">[\s\S]*?<\/li>/g) ?? []).find((c) => c.includes(`<h3>${nome}</h3>`));
  assert.match(cartao("Kit Body")!, /href="https:\/\/pagar\.loja-exemplo\.com\.br/);
  assert.equal(cartao("Kit Moletom"), undefined);
  assert.match(cartao("Vestido")!, /class="acabou"/);
  assert.doesNotMatch(cartao("Vestido")!, /href="https:/);
  assert.match(cartao("Conjunto")!, /href="https:\/\/wa\.me\//);
  assert.deepEqual(avisos, {
    destaque_produtos:
      "“Kit Moletom”: escondido ou fora do catálogo. Não aparece na página. Sem estoque agora: “Vestido”. Não dá para comprar até o estoque voltar. " +
      "Sem link de pagamento: “Conjunto”. O botão leva ao WhatsApp da loja.",
  });
});

test("produto: os detalhes por produto só acrescentam dado, então não há o que avisar", () => {
  const conteudo: Conteudo = { ...modeloProduto.exemplo, extras: ["2", "3", "4"].map((sku) => ({ produto: [sku], pecas: "10" })) };
  const { html, avisos } = noAr(modeloProduto, conteudo);
  assert.match(html, /<h1 id="kit-nome">Kit Body<\/h1>/);
  assert.deepEqual(avisos, {});
});

test("os modelos como vêm de exemplo não têm aviso", () => {
  for (const modelo of [modeloOferta, modeloQuiz, modeloCatalogo, modeloLoja, modeloProduto]) {
    assert.deepEqual(avisosDaPublicacao({ modelo, conteudo: modelo.exemplo, escondidas: [] }, DADOS), [], modelo.id);
  }
});

test("texto do artigo: o produto ligado num bloco avisa como botão de comprar", () => {
  const texto: Campo = { id: "corpo", nome: "Texto do artigo", tipo: "rico", max: 300 };
  const blocos = [{ tipo: "paragrafo", texto: "Antes." }, { tipo: "produto", sku: "2" }, { tipo: "produto", sku: "3" }, { tipo: "produto", sku: "" }];
  assert.equal(avisoDoCampo(texto, blocos, DADOS), escolha(["2", "3"], "compra"));
  assert.equal(avisoDoCampo(texto, [{ tipo: "paragrafo", texto: "Sem produto." }], DADOS), null);
});

test("início: o aviso do produto escolhido é o que o cartão faz; esteira e vídeo só mostram", () => {
  const conteudo: Conteudo = { ...modeloInicio.exemplo, vendidos_produtos: ["1", "3", "4"], esteira: ["3"] };
  const { html, avisos } = noAr(modeloInicio, conteudo);
  assert.equal(avisos["vendidos_produtos"], "Sem estoque agora: “Vestido”. Não dá para comprar até o estoque voltar. Sem link de pagamento: “Conjunto”. O botão leva ao WhatsApp da loja.");
  assert.equal(avisos["esteira"], undefined);
  const cartoes = html.match(/<li class="vend[\s\S]*?<\/li>/g) ?? [];
  assert.equal(cartoes.length, 3);
  assert.match(cartoes[0]!, /href="https:\/\/pagar\.loja-exemplo\.com\.br/);
  assert.match(cartoes[1]!, /class="acabou"/);
  assert.match(cartoes[2]!, /href="https:\/\/wa\.me/);
});

test("um cartão por produto: vários tamanhos sem página de produto vão para a conversa, e o aviso diz", () => {
  const campo: Campo = { id: "p", nome: "Produtos", tipo: "produtos", min: 0, max: 6, papel: "compra", porProduto: true };
  const produtos = new Map([["a", P("Kit P", { grupo: "1" })], ["b", P("Kit M", { grupo: "1", temLink: false })]]);
  const aviso = (o: Partial<DadosDosAvisos>) => avisoDoCampo(campo, ["a", "b"], { ...DADOS, produtos, ...o });
  assert.equal(aviso({ paginas: [] }), "“Kit P” e “Kit M” são do mesmo produto e a loja não tem página de produto no ar: o botão leva ao WhatsApp da loja.");
  assert.equal(aviso({ paginas: [], whatsapp: false }),
    "“Kit P” e “Kit M” são do mesmo produto e a loja não tem página de produto no ar: sem o WhatsApp da loja cadastrado, o botão abre o chat da página ou, sem chat, aparece como “Indisponível”.");
  assert.equal(aviso({ paginas: emProduto("no_ar") }), null);
  assert.equal(avisoDoCampo(campo, ["4"], { ...DADOS, whatsapp: false }),
    "Sem link de pagamento: “Conjunto”. Sem o WhatsApp da loja cadastrado, o botão abre o chat da página ou, sem chat, aparece como “Indisponível”.");
});

test("página de texto sem link nas políticas da loja: avisa por último, e só ela", () => {
  const conteudo: Conteudo = { ...modeloTexto.exemplo, topo_destino: { tipo: "pagina", caminho: "/rascunho" } };
  const avisos = (politicas: string[] | undefined, modelo = modeloTexto) =>
    avisosDaPublicacao({ modelo, conteudo: modelo === modeloTexto ? conteudo : modelo.exemplo, escondidas: [] }, { ...DADOS, pagina: "/no-ar", politicas });
  assert.deepEqual(avisos([]).map((a) => [a.campo, a.link?.href]), [["topo_destino", undefined], ["politica", "/painel/pages/site/dados"]]);
  assert.match(avisos(["/outra"])[1]!.texto, /escreva \/no-ar no link\.$/);
  // O caminho, um endereço antigo dele ou o endereço inteiro levam à página. Fora da publicação não se sabe, e não se diz nada.
  for (const politicas of [["/outra", "/no-ar"], ["/antiga"], ["https://loja-exemplo.com.br/no-ar"], undefined]) {
    assert.deepEqual(avisos(politicas).map((a) => a.campo), ["topo_destino"], String(politicas));
  }
  assert.deepEqual(avisos([], modeloOferta), []);
});
