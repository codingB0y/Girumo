import assert from "node:assert/strict";
import { test } from "node:test";

import { avisoDoCampo, avisosDaPublicacao, campoSemProdutoNenhum, type DadosDosAvisos, type SituacaoDoProduto } from "./avisos";
import { modeloCatalogo } from "./catalogo";
import { modeloOferta } from "./oferta";
import { modeloDeTeste } from "./teste/modelo-de-teste";
import type { Campo, Conteudo, Modelo, Parte } from "./tipos";

const P = (nome: string, o: Partial<SituacaoDoProduto> = {}): SituacaoDoProduto => ({ nome, aparece: true, temEstoque: true, temLink: true, ...o });
const DADOS: DadosDosAvisos = {
  paginas: [
    { caminho: "/no-ar", nome: "No ar", situacao: "no_ar" },
    { caminho: "/rascunho", nome: "Página nova", situacao: "rascunho" },
    { caminho: "/pausada", nome: "Página de Natal", situacao: "pausada" },
  ],
  redirecionamentos: { "/antiga": "/no-ar", "/antiga-pausada": "/pausada", "/antiga-solta": "/sumiu" },
  produtos: new Map([
    ["1", P("Kit Body")], ["2", P("Kit Moletom", { aparece: false })], ["3", P("Vestido", { temEstoque: false })], ["4", P("Conjunto", { temLink: false })],
    ["5", P("Calça", { aparece: false })], ["6", P("Blusa", { aparece: false })], ["7", P("Meia", { aparece: false })],
  ]),
  whatsapp: true,
};
const LINK: Campo = { id: "botao", nome: "Botão", tipo: "link" };
const produtos = (compra?: "cada" | "juntos"): Campo => ({ id: "produtos", nome: "Produtos", tipo: "produtos", min: 1, max: 9, ...(compra ? { compra } : {}) });
const link = (valor: unknown, o: Partial<DadosDosAvisos> = {}) => avisoDoCampo(LINK, valor, { ...DADOS, ...o });
const escolha = (skus: string[], compra?: "cada" | "juntos", o: Partial<DadosDosAvisos> = {}) => avisoDoCampo(produtos(compra), skus, { ...DADOS, ...o });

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

test("outros destinos não têm aviso; campo vazio também não", () => {
  for (const v of [null, undefined, "", { tipo: "whatsapp" }, { tipo: "url", url: "https://loja-exemplo.com.br" }, { tipo: "grupo", campanha: "x" }]) {
    assert.equal(link(v), null);
  }
  assert.equal(avisoDoCampo({ id: "t", nome: "Título", tipo: "texto", max: 80 }, "/rascunho", DADOS), null);
  assert.equal(escolha([]), null);
});

test("botão para produto depende da página de produto", () => {
  const produto = { tipo: "produto", slug: "kit-body" };
  const com = (situacao: "no_ar" | "rascunho" | "pausada") => link(produto, { paginas: [{ caminho: "/produto", nome: "Produto", situacao }] });
  assert.match(link(produto)!, /ainda não tem a página de produto \(\/produto\)/);
  assert.equal(com("no_ar"), null);
  assert.match(com("rascunho")!, /“Produto” ainda não está no ar/);
  assert.match(com("pausada")!, /“Produto” está pausada/);
  // Mudou de endereço: o botão continua funcionando.
  assert.equal(link(produto, { redirecionamentos: { "/produto": "/no-ar" } }), null);
  assert.match(link(produto, { redirecionamentos: { "/produto": "/rascunho" } })!, /“Página nova” ainda não está no ar/);
});

test("produtos: escondido, sem estoque e sem link, cada um com a sua frase", () => {
  assert.equal(escolha(["1"], "cada"), null);
  assert.equal(escolha(["2"]), "“Kit Moletom”: escondido ou fora do catálogo. Não aparece na página.");
  assert.equal(escolha(["1", "2", "5"]), "“Kit Moletom” e “Calça”: escondidos ou fora do catálogo. Não aparecem na página.");
  assert.equal(escolha(["2", "5", "6", "7"]), "“Kit Moletom”, “Calça”, “Blusa” e mais 1: escondidos ou fora do catálogo. Não aparecem na página.");
  // SKU que a loja não tem mais: sai pelo número.
  assert.match(escolha(["99"])!, /^“99”: escondido ou fora do catálogo\./);
  assert.equal(escolha(["3"], "cada"), "Sem estoque agora: “Vestido”.");
  assert.equal(escolha(["4"], "cada"), "Sem link de pagamento: “Conjunto”. O botão leva ao WhatsApp da loja.");
  assert.equal(escolha(["4"], "cada", { whatsapp: false }), "Sem link de pagamento: “Conjunto”. Sem o WhatsApp da loja cadastrado, o botão aparece como “Indisponível”.");
  assert.equal(escolha(["2", "3", "4"], "cada")!.split(". ").length, 5);
});

test("sem botão de pagar no modelo, o link de pagamento não interessa", () => {
  assert.equal(escolha(["4"]), null);
  assert.equal(escolha(["4"], undefined, { whatsapp: false }), null);
});

test("compra junta: faltou um, a opção inteira sai, e só isso importa", () => {
  assert.equal(escolha(["1", "2", "4"], "juntos"), "“Kit Moletom”: escondido ou fora do catálogo. Esta opção não aparece na página.");
  assert.match(escolha(["1", "4"], "juntos")!, /^Sem link de pagamento: “Conjunto”\./);
});

test("produtos ainda não lidos: nada a dizer; campo que só acrescenta dado, também não", () => {
  assert.equal(escolha(["2", "99"], "cada", { produtos: null }), null);
  assert.equal(avisoDoCampo({ ...produtos(), semAviso: true } as Campo, ["2", "3"], DADOS), null);
});

const COM_LISTA: Modelo = {
  ...modeloDeTeste,
  partes: [
    { id: "topo", nome: "Topo", campos: [LINK] },
    { id: "opcoes", nome: "Opções", campos: [{ id: "opcoes", nome: "Opções", tipo: "lista", min: 1, max: 4, item: [produtos("juntos")] }] },
    { id: "fim", nome: "Fim", podeEsconder: true, campos: [{ ...LINK, id: "fim_botao", nome: "Botão do fim" }] },
  ],
};
const CONTEUDO: Conteudo = {
  botao: { tipo: "pagina", caminho: "/pausada" },
  opcoes: [{ produtos: ["1"] }, { produtos: ["2"] }],
  fim_botao: { tipo: "pagina", caminho: "/rascunho" },
};

test("a página inteira: na ordem da tela, dentro de lista, e parte escondida fica de fora", () => {
  const pagina = { modelo: COM_LISTA, conteudo: CONTEUDO, escondidas: [] as string[] };
  assert.deepEqual(avisosDaPublicacao(pagina, DADOS).map((a) => [a.parte, a.campo, a.nome]), [
    ["topo", "botao", "Botão"], ["opcoes", "opcoes.1.produtos", "Produtos"], ["fim", "fim_botao", "Botão do fim"],
  ]);
  assert.deepEqual(avisosDaPublicacao({ ...pagina, escondidas: ["fim"] }, DADOS).map((a) => a.campo), ["botao", "opcoes.1.produtos"]);
  // Só vale esconder o que o modelo deixa.
  assert.equal(avisosDaPublicacao({ ...pagina, escondidas: ["topo"] }, DADOS).length, 3);
  assert.deepEqual(avisosDaPublicacao({ ...pagina, conteudo: {} }, DADOS), []);
});

test("nenhum produto sobrou: aponta o primeiro campo; sobrou um, não trava", () => {
  const opcoes = (...listas: string[][]): Conteudo => ({ opcoes: listas.map((p) => ({ produtos: p })) });
  const qual = (conteudo: Conteudo) => campoSemProdutoNenhum({ modelo: COM_LISTA, conteudo, escondidas: [] }, DADOS.produtos!);
  assert.equal(qual(opcoes(["2"], ["5", "99"])), "opcoes.0.produtos");
  // Compra junta: a opção com um fora do catálogo não conta como viva.
  assert.equal(qual(opcoes(["1", "2"], ["5"])), "opcoes.0.produtos");
  assert.equal(qual(opcoes(["2"], ["1"])), null);
  // Sem estoque aparece: a página diz que acabou.
  assert.equal(qual(opcoes(["3"])), null);
  // Ainda sem escolher é outra pendência ("poucos").
  assert.equal(qual(opcoes([])), null);
  assert.equal(qual({}), null);
});

test("campo que a página não exige não trava: opcional, em lista opcional ou em parte que se pode esconder", () => {
  const com = (parte: Partial<Parte>, campo: Campo, conteudo: Conteudo) => campoSemProdutoNenhum(
    { modelo: { ...modeloDeTeste, partes: [{ id: "um", nome: "Um", campos: [campo], ...parte }] }, conteudo, escondidas: [] }, DADOS.produtos!,
  );
  const lista = (min: number, opcional?: true): Campo => ({ id: "l", nome: "L", tipo: "lista", min, max: 3, item: [produtos()], ...(opcional && { opcional }) });
  const escolhido: Conteudo = { produtos: ["2"], l: [{ produtos: ["2"] }] };
  assert.equal(com({}, produtos(), escolhido), "produtos");
  assert.equal(com({ podeEsconder: true }, produtos(), escolhido), null);
  assert.equal(com({}, { ...produtos(), opcional: true }, escolhido), null);
  assert.equal(com({}, { ...produtos(), min: 0 } as Campo, escolhido), null);
  assert.equal(com({}, lista(1), escolhido), "l.0.produtos");
  assert.equal(com({}, lista(0), escolhido), null);
  assert.equal(com({}, lista(1, true), escolhido), null);
});

test("catálogo: produto escondido na conta por peça não trava nem avisa; nas fotos que passam, avisa", () => {
  const conteudo: Conteudo = { extras: [{ produto: ["2"], pecas: "10" }], esteira: ["2"] };
  const pagina = { modelo: modeloCatalogo, conteudo, escondidas: [] };
  assert.equal(campoSemProdutoNenhum(pagina, DADOS.produtos!), null);
  assert.deepEqual(avisosDaPublicacao(pagina, DADOS).map((a) => a.campo), ["esteira"]);
});

test("oferta: as opções vendem juntas", () => {
  const conteudo: Conteudo = { kits: [{ produtos: ["1", "2"] }, { produtos: ["5"] }] };
  assert.equal(campoSemProdutoNenhum({ modelo: modeloOferta, conteudo, escondidas: [] }, DADOS.produtos!), "kits.0.produtos");
  assert.match(avisosDaPublicacao({ modelo: modeloOferta, conteudo, escondidas: [] }, DADOS)[0].texto, /Esta opção não aparece/);
});
