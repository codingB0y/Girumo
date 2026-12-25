import assert from "node:assert/strict";
import { test } from "node:test";

import { conferirSacola } from "@/lib/modelos/sacola/conferir";
import type { ItemDoCarrinho } from "@/lib/stores/store-products";

import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { renderPagina } from "../render";
import type { Conteudo, Marca, ProdutoNaPagina } from "../tipos";
import { modeloOferta } from "./index";

const PAGINA = "https://www.girumo.com.br/s/loja-a/oferta";
const NOME_LONGO = "Pacote com um nome bem comprido para ver se as fichas continuam alinhadas";

const item = (sku: string, o: Partial<ItemDoCarrinho> = {}): ItemDoCarrinho => ({
  sku, nome: `Produto ${sku}`, foto: null, preco: 200, precoPromocional: null, estoque: 10, checkoutHost: "pagar.loja-exemplo.com.br",
  checkoutToken: `TOKEN00${sku}`, peso: null, altura: null, largura: null, comprimento: null, ...o,
});

const opcao = (skus: string[], o: Record<string, unknown> = {}) => ({ produtos: skus, pecas: "20", ...o });

const MARCA = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" });
const BASE: Conteudo = {
  titulo: "Ofertas", botao: "Comprar por {preco}", peca_nome: "cada peça", pecas_nome: "peças", pecas_curto: "peças",
  total_nome: "no total", economia: "Poupa {valor}", economia_nota: "contra o de {pecas}", nota: "Paga em {pagamento}.",
  fecho_titulo: "Pedir", barra_botao: "Ver", barra_titulo: "Desde {preco}", vazio: "Nada à venda agora.",
  kits: [opcao(["1"]), opcao(["2"], { pecas: "40", nome: NOME_LONGO, selo: "Mais pedido" })],
};

type Mapa = Parameters<typeof montarContexto>[0]["mapa"];
type Cenario = { conteudo?: Conteudo; tabela?: ItemDoCarrinho[]; marca?: Marca; escondidos?: string[]; mapa?: Mapa };

function pagina({ conteudo = BASE, tabela = [item("1"), item("2", { preco: 360 })], marca = MARCA, escondidos = [], mapa }: Cenario = {}): string {
  const visiveis = tabela.filter((i) => !escondidos.includes(i.sku));
  const produtos: ProdutoNaPagina[] = visiveis.map((i) => ({
    sku: i.sku, produto: i.sku, nome: i.nome, slug: `p-${i.sku}`, preco: i.preco, precoPromocional: i.precoPromocional,
    temEstoque: i.estoque !== 0, fotos: [], categoria: null,
    vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
  }));
  const links = Object.fromEntries(
    visiveis.flatMap((i) => conferirSacola([{ sku: i.sku, quantidade: 1 }], visiveis, PAGINA).pagamentos.map((p) => [i.sku, p.url])),
  );
  const contexto = montarContexto({
    mapa, modelo: modeloOferta, modo: "publica", conteudo, marca, lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [], produtos,
    venda: { sacola: "girumo_sacola_aaaaaaaa", links, conjunto: (p) => conferirSacola(p, visiveis, PAGINA) },
  });
  return renderPagina(
    { modelo: modeloOferta, contexto, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  ).split("<body>")[1].split("<script")[0];
}

const ficha = (html: string, i: number): string => fichas(html)[i] ?? "";
const fichas = (html: string): string[] => [...(html.match(/<article class="ficha[\s\S]*?<\/article>/g) ?? [])];
const links = (html: string) => [...html.matchAll(/href="(https:\/\/pagar[^"]+)"/g)].map((m) => m[1] ?? "");

test("preço, preço por peça, economia, menor preço e link saem da tabela", () => {
  const html = pagina();
  const [primeira, segunda] = [ficha(html, 0), ficha(html, 1)];
  assert.match(primeira, /R\$ 10<\/span><span class="u">cada peça/);
  assert.match(primeira, /<b>R\$ 200<\/b> no total/);
  assert.match(primeira, /Comprar por R\$ 200/);
  assert.match(segunda, /R\$ 9<\/span>/);
  assert.match(segunda, /Poupa R\$ 40/);
  assert.doesNotMatch(primeira, /Poupa/);
  assert.match(html, /Desde R\$ 9</);
  assert.match(links(primeira)[0] ?? "", /\/r\/TOKEN001:1\?metadata\[pagina\]=/);
  assert.match(html, /Paga em pagar\.loja-exemplo\.com\.br\./);
});

test("preço mudado na tabela muda a ficha, o topo, o fecho e o link; promoção risca o cheio", () => {
  const html = pagina({ tabela: [item("1", { precoPromocional: 150 }), item("2", { preco: 360, checkoutToken: "NOVOTOKEN2" })] });
  const [primeira, segunda] = [ficha(html, 0), ficha(html, 1)];
  assert.match(primeira, /<s>R\$ 200<\/s><b>R\$ 150<\/b>/);
  assert.equal([...html.matchAll(/R\$ 150/g)].length >= 3, true);
  assert.match(links(segunda)[0] ?? "", /NOVOTOKEN2:1/);
});

test("sem estoque diz que acabou e não há link; as outras seguem", () => {
  const semUm = pagina({ tabela: [item("1", { estoque: 0 }), item("2")] });
  const [primeira, segunda] = [ficha(semUm, 0), ficha(semUm, 1)];
  assert.match(primeira, /class="acabou">Acabou/);
  assert.deepEqual(links(primeira), []);
  assert.equal(links(segunda).length, 1);
});

test("tudo esgotado: a página diz e oferece o WhatsApp, sem link de pagamento nem barra", () => {
  const html = pagina({ tabela: [item("1", { estoque: 0 }), item("2", { estoque: 0 })] });
  assert.match(html, /Nada à venda agora\./);
  assert.match(html, /href="https:\/\/wa\.me\/5511900000001/);
  assert.deepEqual(links(html), []);
  assert.doesNotMatch(html, /class="barra"/);
});

test("produto escondido ou fora do catálogo tira a ficha; sem produto nenhum sobra o WhatsApp", () => {
  const html = pagina({ escondidos: ["2"] });
  assert.equal(fichas(html).length, 1);
  assert.doesNotMatch(html, new RegExp(NOME_LONGO));
  const vazia = pagina({ tabela: [] });
  assert.equal(fichas(vazia).length, 0);
  assert.match(vazia, /Nada à venda agora\./);
  assert.match(vazia, /wa\.me/);
});

test("sem link de pagamento (Yampi não ligada) a compra vira WhatsApp", () => {
  const primeira = ficha(pagina({ tabela: [item("1", { checkoutToken: null }), item("2")] }), 0);
  assert.deepEqual(links(primeira), []);
  assert.match(primeira, /wa\.me[^"]*"[^>]*>Pedir pelo WhatsApp/);
});

test("conjunto de vários produtos: um total, um link; hosts diferentes viram dois pagamentos ditos na tela", () => {
  const conteudo = { ...BASE, kits: [opcao(["1", "2"]), opcao(["3"])] };
  const junto = ficha(pagina({ conteudo, tabela: [item("1"), item("2", { preco: 100 }), item("3")] }), 0);
  assert.match(junto, /<b>R\$ 300<\/b>/);
  assert.deepEqual([...new Set(links(junto))].length, 1);
  assert.match(links(junto)[0] ?? "", /TOKEN001:1,TOKEN002:1\?/);
  const dois = ficha(pagina({ conteudo, tabela: [item("1"), item("2", { checkoutHost: "pagar.outra-exemplo.com.br" }), item("3")] }), 0);
  assert.match(dois, /: 2 pagamentos separados/);
  assert.match(dois, /Pagar 1 de 2: R\$ 200/);
  const falta = ficha(pagina({ conteudo, tabela: [item("1"), item("2", { estoque: 0 }), item("3")] }), 0);
  assert.match(falta, /Acabou/);
  assert.deepEqual(links(falta), []);
});

test("quantidade e sacola só aparecem quando a loja liga; a compra direta continua", () => {
  const desligado = pagina();
  assert.doesNotMatch(desligado, /data-sacola-quantidade|data-sacola-por|data-girumo-sacola/);
  const ligado = pagina({ conteudo: { ...BASE, quantidade: true, sacola: true } });
  const primeira = ficha(ligado, 0);
  assert.match(primeira, /data-sacola-quantidade/);
  assert.match(primeira, /data-sacola-direto/);
  assert.match(primeira, /data-sacola-por="1"/);
  assert.match(ligado, /<dialog class="gs"/);
});

test("o recebedor do Pix é um campo só, repetido onde o texto o cita; bloco vazio some inteiro", () => {
  const html = pagina({ conteudo: { ...BASE, recebedor: "Loja Exemplo Ltda", passos: [{ titulo: "Pague", texto: "Recebe {pix}." }] } });
  assert.equal([...html.matchAll(/Loja Exemplo Ltda/g)].length, 2);
  for (const parte of ["faixa", "loja", "prova", "duvidas", "perguntas"]) assert.doesNotMatch(html, new RegExp(`data-parte="${parte}"`), parte);
});

test("texto da loja não vira HTML, nem pelas marcas", () => {
  const html = pagina({ conteudo: { ...BASE, titulo: "**<img src=x onerror=1>** [<b>]" } });
  assert.doesNotMatch(html, /<img src=x/);
});

const DOIS_HOSTS = [item("1"), item("2", { checkoutHost: "pagar.outra-exemplo.com.br" }), item("3")];
const CONJUNTO = { ...BASE, kits: [opcao(["1", "2"], { nome: "Dupla" }), opcao(["3"])] };

test("conjunto em dois pagamentos: os botões ficam num bloco só e dizem de que opção são, também no topo e no fecho", () => {
  const html = pagina({ conteudo: CONJUNTO, tabela: DOIS_HOSTS });
  assert.equal([...html.matchAll(/<div class="varios">/g)].length, 3);
  assert.equal([...html.matchAll(/<span class="sr">Dupla: <\/span>/g)].length, 6);
});

test("linha que cita um dado que a loja não preencheu some, em vez de sair com um buraco", () => {
  const html = pagina({
    conteudo: {
      ...BASE, avisos: [{ texto: "CNPJ {cnpj}" }, { texto: "Aberto" }], passos: [{ titulo: "Pague", texto: "Recebe {pix}." }],
      pix_dados: [{ rotulo: "Site", valor: "{pagamento}" }], pix_aviso: "Outro que não {pix} não vale.",
      perguntas: [{ pergunta: "Quem recebe?", resposta: "É {pix}." }],
    },
  });
  assert.doesNotMatch(html, /CNPJ|Recebe |não vale|Quem recebe|<p><\/p>/);
  assert.match(html, /Aberto/);
});

test("as marcas valem em qualquer texto da página", () => {
  const html = pagina({ conteudo: { ...BASE, sob: "Paga em {pagamento}!", duvidas_texto: "Recebe {pix}?", recebedor: "Fulano Ltda", duvidas: [{ titulo: "a", texto: "b" }] } });
  assert.match(html, /Paga em pagar\.loja-exemplo\.com\.br!/);
  assert.match(html, /Recebe Fulano Ltda\?/);
});

test("o menor preço só conta o que dá para comprar aqui", () => {
  const conteudo = { ...BASE, kits: [opcao(["1"]), opcao(["2"], { pecas: "80" })] };
  const html = pagina({ conteudo, tabela: [item("1"), item("2", { estoque: 0 })] });
  assert.match(html, /Desde R\$ 10</);
});

test("1.200 peças são mil e duzentas", () => {
  const html = pagina({ conteudo: { ...BASE, kits: [opcao(["1"], { pecas: "1.200" }), opcao(["2"])] } });
  assert.match(html, /1200 peças/);
});

test("foto que falta não deixa moldura nem seção vazia", () => {
  const html = pagina({ conteudo: { ...BASE, prints: [{}, {}], pix_fotos: [{}, {}], mini_fotos: [{}, {}], pecas: [{}, {}], duvidas: [{ titulo: "a", texto: "b" }] } });
  assert.doesNotMatch(html, /class="(prints|lojafotos|mp-fotos|pecas)"|data-parte="prova"/);
});

test("sem link e sem WhatsApp a ficha diz que não está disponível", () => {
  const primeira = ficha(pagina({ tabela: [item("1", { checkoutToken: null }), item("2")], marca: lerMarca({ nome: "Loja Exemplo" }) }), 0);
  assert.match(primeira, /class="acabou">Indisponível/);
});

test("com quantidade ligada, o preço escrito no botão é marcado para acompanhar; desligada, não", () => {
  assert.match(pagina({ conteudo: { ...BASE, quantidade: true } }), /Comprar por <span data-total="20000">R\$ 200<\/span>/);
  assert.doesNotMatch(pagina(), /data-total/);
});

test("o frete fica na chamada, logo depois do texto sob as opções, com o conjunto de cada uma", () => {
  const conteudo = { ...BASE, sob: "Tamanhos variados.", kits: [opcao(["1"], { nome: "Só um" }), opcao(["1", "2"], { nome: "Os dois" })] };
  const html = pagina({ conteudo });
  assert.match(html, /<p class="hc-sob">Tamanhos variados\.<\/p><div data-frete-sku="" data-frete-rotulo="Quanto fica o frete\?" data-frete-campo="Seu CEP" hidden><select aria-label="Qual opção"><option value="1">Só um<\/option><option value="1,2">Os dois<\/option><\/select><\/div><\/div>/);
  // Acabou: não há o que calcular.
  assert.doesNotMatch(pagina({ conteudo, tabela: [item("1", { estoque: 0 }), item("2")] }), /data-frete-sku/);
});

test("sem página inicial no ar, o logo fica e só o link some", () => {
  const comLogo = { ...MARCA, nome: "Loja A" };
  const logo = (mapa: Mapa) => /<(a|span) class="logo"( href="[^"]*")?>/.exec(pagina({ marca: comLogo, mapa }))?.[0];
  assert.equal(logo({ paginas: { "/": "no_ar" }, redirecionamentos: {} }), '<a class="logo" href="/s/loja-a">');
  assert.equal(logo({ paginas: { "/": "pausada" }, redirecionamentos: {} }), '<span class="logo">');
  assert.equal(logo({ paginas: {}, redirecionamentos: {} }), '<span class="logo">');
});

test("com a página de produto no ar, o nome e a foto da opção de um produto levam a ela; sem ela, nada muda", () => {
  const conteudo: Conteudo = { ...BASE, kits: [opcao(["1"]), opcao(["1", "2"], { nome: "Os dois" })] };
  const com = pagina({ conteudo, mapa: { paginas: { "/produto": "no_ar" }, redirecionamentos: {}, produto: "/produto" } });
  assert.match(ficha(com, 0), /<h3><a href="\/s\/loja-a\/produto\/p-1">[^<]+<\/a><\/h3>/);
  assert.doesNotMatch(ficha(com, 1), /produto\/p-/);
  const sem = pagina({ conteudo });
  assert.doesNotMatch(sem, /\/produto\//);
  assert.deepEqual(fichas(pagina({ conteudo, mapa: { paginas: {}, redirecionamentos: {}, produto: null } })), fichas(sem));
});
