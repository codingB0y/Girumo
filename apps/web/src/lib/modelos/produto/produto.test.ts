import assert from "node:assert/strict";
import { test } from "node:test";

import { agruparProdutos, type Variacao } from "../../produtos/tela";
import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { renderPagina } from "../render";
import { conferirSacola } from "../sacola/conferir";
import type { Conteudo, Marca, ModoDaPagina, ProdutoNaPagina, Vitrine } from "../tipos";
import { modeloProduto } from "./index";

const PAGINA = "https://www.girumo.com.br/s/loja-a/produto/kit-teste";
const MARCA = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" });

const vitrine = (o: Partial<Vitrine> = {}): Vitrine => ({
  resumo: "Peças sortidas do dia.", selo: "Mais pedido", ordem: null, visivel: true, noKit: ["30 peças"], idades: "2 a 6 anos", video: null, nome: null, fotos: [], ...o,
});
const sku = (id: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku: id, produto: "p1", nome: "Kit Teste", slug: "kit-teste", preco: 537, precoPromocional: null, temEstoque: true,
  fotos: [{ url: `https://loja-exemplo.com.br/${id}-1.jpg`, alt: "Foto um" }, { url: `https://loja-exemplo.com.br/${id}-2.jpg`, alt: "Foto dois" }],
  categoria: "Menina", vitrine: vitrine(), ...o,
});
/** Três tamanhos: o primeiro sem estoque, o terceiro mais caro. */
const VARIOS = [
  sku("v-p", { nome: "Kit Teste P", temEstoque: false }),
  sku("v-m", { nome: "Kit Teste M" }),
  sku("v-g", { nome: "Kit Teste G", preco: 597 }),
];
const OUTRO = sku("o-1", { produto: "p2", nome: "Kit Vizinho", slug: "kit-vizinho", preco: 300 });

const BASE: Conteudo = modeloProduto.exemplo;
const extra = (id: string, o: Record<string, unknown> = {}) => ({ produto: [id], pecas: "30", unidade: "a peça", ...o }) as Record<string, string | string[]>;

type Cenario = {
  produtos?: ProdutoNaPagina[]; conteudo?: Conteudo; filho?: string | null; modo?: ModoDaPagina; marca?: Marca;
  semLink?: boolean; contaVisitas?: boolean;
};

function contexto({ produtos = [sku("u1")], conteudo = { ...BASE, extras: [extra("u1")] }, filho = "kit-teste", modo = "publica", marca = MARCA, semLink = false, contaVisitas = true }: Cenario = {}) {
  const tabela = produtos.map((p) => ({
    sku: p.sku, nome: p.nome, foto: null, preco: p.preco, precoPromocional: p.precoPromocional, estoque: p.temEstoque ? 5 : 0,
    peso: null, altura: null, largura: null, comprimento: null,
    checkoutHost: semLink ? null : "pagar.loja-exemplo.com.br", checkoutToken: semLink ? null : `TOKEN00${p.sku.replace("-", "")}`,
  }));
  const links = Object.fromEntries(produtos.flatMap((p) => conferirSacola([{ sku: p.sku, quantidade: 1 }], tabela, PAGINA).pagamentos.map((g) => [p.sku, g.url])));
  return montarContexto({
    modelo: modeloProduto, modo, conteudo, marca, lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [], produtos, filho, contaVisitas,
    venda: modo === "previa" ? null : { sacola: "girumo_sacola_aaaaaaaa", links },
  });
}

function pagina(o: Cenario = {}): string {
  const c = contexto(o);
  return renderPagina(
    { modelo: modeloProduto, contexto: c, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: c.modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
}
const corpo = (o: Cenario = {}) => pagina(o).split("<body>")[1].split("<script")[0];
const secao = (html: string, parte: string) => new RegExp(`<(\\w+)[^>]*data-parte="${parte}">[\\s\\S]*?</\\1>`).exec(html)?.[0] ?? "";
const texto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|\u00a0/g, " ").replace(/\s+/g, " ");
/** O que se vê: sem as variações escondidas. */
const visivel = (html: string) => texto(html.replace(/<g-v data-v="[^"]*" hidden>[\s\S]*?<\/g-v>/g, ""));
const dados = (o: Cenario = {}) => modeloProduto.dadosDaBusca!(contexto(o)) as Record<string, unknown>[];

test("é o modelo de produto, com uma linha para todos", () => {
  assert.equal(modeloProduto.id, "produto");
  assert.equal(modeloProduto.filhos, "produto");
});

test("a capa que a loja enviou abre a página: a da primeira variação que tem uma, e nunca a de outro produto", () => {
  const capa = (id: string, midia: string) => ({ ...extra(id), capa: { midia, alt: "" } });
  const topo = (extras: object[]) => [...corpo({ produtos: VARIOS, conteudo: { ...BASE, extras } as Conteudo }).matchAll(/<img[^>]*fetchpriority="high"[^>]*>/g)].map(([img]) => img);
  const [enviada, ...mais] = topo([capa("o-1", "de_outro"), extra("v-p"), capa("v-g", "dele")]);
  assert.match(enviada!, /media%2Fdele&/);
  assert.deepEqual(mais, []);
  // Sem capa enviada, a primeira foto da variação que abre marcada.
  assert.match(topo([capa("o-1", "de_outro"), extra("v-p")])[0]!, /v-m-1\.jpg/);
});

test("mostra o produto do endereço; sem endereço, o primeiro", () => {
  const produtos = [sku("u1"), OUTRO];
  assert.match(corpo({ produtos, filho: "kit-vizinho" }), /<h1 id="kit-nome">Kit Vizinho<\/h1>/);
  assert.match(corpo({ produtos, filho: null }), /<h1 id="kit-nome">Kit Teste<\/h1>/);
});

test("a etiqueta, a tabela e o botão saem do catálogo e das peças digitadas", () => {
  const t = visivel(corpo());
  assert.match(t, /R\$ 17,90 a peça/);
  assert.match(t, /Comprar por R\$ 537/);
  assert.match(t, /Quantidade 30 peças/);
  assert.match(t, /Tamanhos 2 a 6 anos/);
  assert.match(corpo(), /data-sacola-direto/);
  assert.match(corpo(), /data-sacola-por="u1"/);
  assert.match(corpo(), /data-frete-sku="u1"/);
  assert.doesNotMatch(corpo(), /type="radio"/);
});

test("sem peças digitadas, só o preço do produto; marca sem valor apaga o texto", () => {
  const conteudo = { ...BASE, extras: [] };
  const t = visivel(corpo({ conteudo }));
  assert.match(t, /R\$ 537/);
  assert.doesNotMatch(t, /17,90/);
  assert.doesNotMatch(t, /\{|\}/);
});

test("a conta da revenda: sobra, quando se paga e lucro", () => {
  const conteudo = { ...BASE, extras: [extra("u1", { revenda: "R$ 39,90" })] };
  const conta = visivel(secao(corpo({ conteudo }), "conta"));
  assert.match(conta, /R\$ 22\b/);
  assert.match(conta, /14ª peça/);
  assert.match(conta, /R\$ 660/);
  assert.match(conta, /16/);
  assert.equal(secao(corpo(), "conta"), "", "sem preço de revenda, sem a conta");
  assert.equal(secao(corpo({ conteudo: { ...BASE, extras: [extra("u1", { revenda: "10" })] } }), "conta"), "", "revenda abaixo do custo");
});

test("várias variações: uma por opção, a primeira com estoque marcada, a esgotada travada", () => {
  // Sem o botão da reposição, a esgotada não tem o que mostrar.
  const html = corpo({ produtos: VARIOS, conteudo: { ...BASE, botao_esgotado: "", extras: [extra("v-m")] } });
  const opcoes = [...html.matchAll(/<input type="radio" name="variacao" value="([^"]+)"([^>]*)>/g)].map((m) => [m[1], m[2]!.trim()]);
  assert.deepEqual(opcoes.map(([v]) => v), ["v-p", "v-m", "v-g"]);
  assert.match(opcoes[0]![1]!, /disabled/);
  assert.match(opcoes[1]![1]!, /checked/);
  assert.doesNotMatch(opcoes[2]![1]!, /checked|disabled/);
  // Sem JavaScript o grupo não aparece.
  assert.match(html, /<fieldset class="opcoes" hidden>/);
  assert.match(visivel(html), /Comprar por R\$ 537/);
  assert.doesNotMatch(visivel(html), /R\$ 597/);
  assert.match(html, /<g-v data-v="v-g" hidden>/);
  assert.match(html, /data-sacola-por="v-g"/);
  assert.match(html, /data-frete-sku="v-g"/);
  assert.doesNotMatch(html, /data-sacola-por="v-p"/);
});

test("foto de variação escondida não carrega já; só a primeira do topo tem prioridade", () => {
  const html = corpo({ produtos: VARIOS, conteudo: { ...BASE, extras: [] } });
  assert.equal([...html.matchAll(/fetchpriority="high"/g)].length, 1);
  for (const [, bloco] of html.matchAll(/<g-v data-v="[^"]*" hidden>([\s\S]*?)<\/g-v>/g)) {
    for (const [img] of bloco!.matchAll(/<img[^>]*>/g)) assert.match(img, /loading="lazy"/);
  }
});

test("esgotado em todas: acabou, sem comprar, sem barra e sem frete, e os parecidos logo abaixo", () => {
  const html = corpo({ produtos: [sku("u1", { temEstoque: false }), OUTRO], conteudo: { ...BASE, botao_esgotado: "" } });
  assert.match(secao(html, "capa"), /class="acabou"/);
  assert.doesNotMatch(html, /data-sacola-direto|data-sacola-por|data-frete-sku|class="barra"/);
  const ordem = [...html.matchAll(/data-parte="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ordem[ordem.indexOf("capa") + 1], "parecidos");
});

test("produto que saiu do catálogo: acabou e os outros da loja", () => {
  const html = corpo({ produtos: [OUTRO], filho: "kit-teste" });
  assert.match(secao(html, "capa"), /class="acabou"/);
  assert.doesNotMatch(html, /data-sacola|class="barra"|<h1/);
});

test("parecidos: só os outros da categoria, com link, sem contar como produto da página", () => {
  const fora = sku("f-1", { produto: "p3", nome: "Kit Menino", slug: "kit-menino", categoria: "Menino" });
  const acabado = sku("a-1", { produto: "p4", nome: "Kit Acabado", slug: "kit-acabado", temEstoque: false });
  const html = secao(corpo({ produtos: [sku("u1"), OUTRO, fora, acabado] }), "parecidos");
  assert.match(html, /href="\/s\/loja-a\/produto\/kit-vizinho"/);
  assert.doesNotMatch(html, /Menino|Acabado|data-girumo-produto/);
  assert.equal(secao(corpo(), "parecidos"), "");
});

test("sem link de pagamento, o botão é o WhatsApp com o produto e o código; sem número, indisponível", () => {
  const html = corpo({ semLink: true });
  assert.match(html, /href="https:\/\/wa\.me\/5511900000001\?text=[^"]*Kit%20Teste[^"]*u1/);
  assert.doesNotMatch(html, /data-sacola-por/);
  assert.match(visivel(corpo({ semLink: true, marca: lerMarca({ nome: "Loja Exemplo" }) })), /Indisponível/);
});

test("um JSON-LD de produto: uma oferta por SKU, sem nota nem avaliação", () => {
  const [um] = dados();
  assert.equal(um!["@type"], "Product");
  assert.equal(um!.sku, "u1");
  assert.equal(um!.image, "https://loja-exemplo.com.br/u1-1.jpg");
  assert.deepEqual(um!.offers, [{ "@type": "Offer", sku: "u1", price: "537.00", priceCurrency: "BRL", availability: "https://schema.org/InStock" }]);
  const [varios] = dados({ produtos: VARIOS });
  assert.equal(varios!.name, "Kit Teste");
  assert.ok(!("sku" in varios!));
  assert.deepEqual((varios!.offers as { sku: string; availability: string }[]).map((o) => [o.sku, o.availability.split("/").pop()]),
    [["v-p", "OutOfStock"], ["v-m", "InStock"], ["v-g", "InStock"]]);
  assert.ok(!("aggregateRating" in um!) && !("review" in um!));
  const promo = dados({ produtos: [sku("u1", { precoPromocional: 500 })] })[0]!.offers as { price: string }[];
  assert.equal(promo[0]!.price, "500.00");
  assert.deepEqual(dados({ produtos: [], modo: "previa", filho: null }), []);
  assert.ok(!("image" in dados({ produtos: [sku("u1", { fotos: [{ url: "http://x.test/a.jpg", alt: "" }] })] })[0]!));
});

test("nome com aspas e </script> não fecha nada", () => {
  const nome = 'Kit "</script><b>x';
  const html = pagina({ produtos: [sku("u1", { nome })] });
  assert.doesNotMatch(html, /<\/script><b>/);
  const bloco = /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/.exec(html)![1]!;
  assert.equal((JSON.parse(bloco) as { name: string }).name, nome);
});

test("prévia sem produto nenhum mostra o exemplo; no ar, nada de exemplo", () => {
  const html = corpo({ produtos: [], modo: "previa", filho: null, conteudo: BASE });
  assert.match(html, /\/modelos\/produto\/peca-1\.svg/);
  assert.match(html, /<h1 id="kit-nome">/);
  assert.doesNotMatch(corpo({ produtos: [], filho: null }), /\/modelos\/produto\/peca-1\.svg/);
});

test("sem evento próprio no script: quem conta é a etiqueta", () => {
  assert.doesNotMatch(modeloProduto.script!.slice(modeloProduto.script!.lastIndexOf("(function")), /Girumo\.evento/);
});

test("linha da tabela sem valor numa variação não fica vazia nela", () => {
  const html = secao(corpo({ produtos: VARIOS, conteudo: { ...BASE, extras: [extra("v-m")] } }), "galeria");
  assert.doesNotMatch(html, /<dd><g-v data-v="v-m">/);
  assert.match(html, /<g-v data-v="v-g" hidden><div><dt>Total<\/dt>/);
  assert.doesNotMatch(html, /<g-v data-v="v-g" hidden><div><dt>Preço<\/dt>/);
});

test("a capa acompanha a variação; a escondida não carrega já", () => {
  const capa = (html: string) => /<div class="filme">([\s\S]*?)<\/div><div class="pendura">/.exec(html)![1]!;
  const html = capa(corpo({ produtos: VARIOS, conteudo: { ...BASE, extras: [] } }));
  assert.match(html, /<g-v data-v="v-m"><img[^>]*v-m-1\.jpg[^>]*fetchpriority="high"/);
  assert.match(html, /<g-v data-v="v-g" hidden><img[^>]*v-g-1\.jpg[^>]*loading="lazy"/);
  // Fotos iguais em todas (ou uma variação só): a capa sai uma vez.
  const iguais = VARIOS.map((p) => ({ ...p, fotos: VARIOS[0]!.fotos }));
  assert.doesNotMatch(capa(corpo({ produtos: iguais, conteudo: { ...BASE, extras: [] } })), /<g-v/);
});

test("o `hidden` vale mesmo onde o CSS dá outro `display`: sem JavaScript não há grupo de variações", () => {
  assert.match(modeloProduto.css, /\.opcoes\[hidden\]\{display:none\}/);
});

test("sem foto e sem vídeo não sobra a moldura vazia", () => {
  assert.doesNotMatch(corpo({ produtos: [sku("u1", { fotos: [] })] }), /class="filme"|class="trilho/);
});

test("o nome no dado da busca é o que a tela Produtos calcula: é por ele que o número casa", () => {
  for (const titulos of [
    ["Vestido Exemplo Tamanho 2/4", "Vestido Exemplo Tamanho 6/8"],
    ["Body Tam. P/M", "Body Tam. G/GG"],
    ["Kit A: Cor Azul/Rosa", "Kit A: Cor Verde"],
  ]) {
    const produtos = titulos.map((nome, i) => sku(`n${i}`, { nome }));
    const [daTela] = agruparProdutos(produtos.map((p) => ({ ...p, ativo: true, estoque: 5, atualizadoEm: "", temLink: true }) as Variacao));
    assert.equal(dados({ produtos })[0]!.name, daTela!.nome, titulos[0]);
  }
});

test("galeria: fotos iguais em várias variações saem uma vez, com os SKUs todos no `data-v`", () => {
  const fotos = VARIOS[0]!.fotos;
  const iguais = VARIOS.map((p) => ({ ...p, fotos }));
  assert.equal([...corpo({ produtos: iguais }).matchAll(/class="trilho"/g)].length, 1);
  const dois = [VARIOS[0]!, { ...VARIOS[1]!, fotos }, { ...VARIOS[2]!, fotos: VARIOS[2]!.fotos }, sku("v-x", { nome: "Kit Teste X", fotos })];
  const html = secao(corpo({ produtos: dois }), "galeria");
  assert.equal([...html.matchAll(/class="trilho"/g)].length, 2);
  assert.match(html, /<g-v data-v="v-p v-m v-x"><div class="trilho-caixa">/);
  assert.match(html, /<g-v data-v="v-g" hidden><div class="trilho-caixa">/);
  assert.match(modeloProduto.script!, /split\(" "\)/);
});

test("galeria: a foto grande e a pequena levam a mesma descrição; sem ela, o nome do produto e a posição", () => {
  const fotos = [{ url: "https://loja-exemplo.com.br/a.jpg", alt: 'Vestido "azul"' }, { url: "https://loja-exemplo.com.br/b.jpg", alt: "" }];
  const html = corpo({ produtos: [sku("u1", { fotos })] });
  const altDe = (trecho: string) => [...trecho.matchAll(/ alt="([^"]*)"/g)].map((m) => m[1]);
  const esperado = ["Vestido &quot;azul&quot;", `${sku("u1").nome}, foto 2`];
  assert.deepEqual(altDe(secao(html, "galeria")), esperado);
  assert.deepEqual([0, 1].flatMap((n) => altDe(html.slice(html.indexOf(`id="f-${n}"`)).split("</div>")[0]!)), esperado);
});

test("a frase embaixo das fotos pode ser do produto, empresta entre variações e aparece até sem foto", () => {
  const legenda = (o: Cenario) => [...secao(corpo(o), "galeria").matchAll(/<p class="legenda">([\s\S]*?)<\/p>/g)].map((m) => m[1]);
  const com = (o: Record<string, unknown>, produtos = [sku("u1")]) => legenda({ produtos, conteudo: { ...BASE, galeria_nota: "Frase de todos.", extras: [extra(produtos[0]!.sku, o)] } });
  assert.deepEqual(com({}), ["Frase de todos."]);
  assert.deepEqual(com({ nota_fotos: "Só deste, {kit}." }), ["Só deste, 30 peças."]);
  const [semFoto] = com({ nota_fotos: "As fotos a loja manda: peça no [WhatsApp]." }, [sku("u1", { fotos: [] })]);
  assert.match(semFoto!, /^As fotos a loja manda: peça no <a [^>]*href="https:\/\/wa\.me\/5511900000001[^>]*>WhatsApp<\/a>\.$/);
  assert.deepEqual(com({}, [sku("u1", { fotos: [] })]), []);
  assert.deepEqual(com({ nota_fotos: "Uma vez só." }, VARIOS), ["Uma vez só."]);
});

test("variação esgotada sem as peças não apaga os textos das que estão à venda", () => {
  const com = (skus: string[]) => ({ ...BASE, duvidas_titulo: "Sai a {preco_peca}.", extras: skus.map((id) => extra(id)) });
  const titulo = (o: Cenario) => visivel(secao(corpo(o), "duvidas"));
  assert.match(titulo({ produtos: VARIOS, conteudo: com(["v-m", "v-g"]) }), /Sai a R\$ 17,90 ?\./);
  // À venda sem as peças: o texto cai, como antes.
  assert.doesNotMatch(titulo({ produtos: VARIOS, conteudo: com(["v-m"]) }), /Sai a/);
  // Nada à venda: vale para todas.
  const esgotadas = VARIOS.map((p) => ({ ...p, temEstoque: false }));
  assert.doesNotMatch(titulo({ produtos: esgotadas, conteudo: com(["v-m", "v-g"]) }), /Sai a/);
  assert.match(titulo({ produtos: esgotadas, conteudo: com(["v-p", "v-m", "v-g"]) }), /Sai a/);
});

test("preço riscado é lido como de … por …", () => {
  const promo = { produtos: [sku("u1", { precoPromocional: 500 })] };
  assert.match(visivel(corpo(promo)), /Preço do pacote de R\$ 537 por R\$ 500/);
  assert.match(visivel(corpo({ ...promo, conteudo: { ...BASE, extras: [] } })), /de R\$ 537 por R\$ 500/);
  assert.match(corpo(promo), /<span class="gs-sr">de <\/span><s>/);
});

test("a troca é dita a quem ouve a tela: aviso vazio, com a frase em cada opção", () => {
  const html = corpo({ produtos: VARIOS, conteudo: { ...BASE, extras: [extra("v-m")] } });
  assert.match(html, /<p class="gs-sr" role="status" data-aviso><\/p>/);
  assert.match(html, /value="v-g"[^>]*data-diz="G: [^"]*R\$\u00a0597[^"]*disponível"/);
  assert.doesNotMatch(corpo(), /role="status" data-aviso/);
});

test("preço comprido ganha letra menor", () => {
  assert.match(corpo({ produtos: [sku("u1", { preco: 12345.6 })], conteudo: { ...BASE, extras: [] } }), /class="preco longo"/);
  assert.doesNotMatch(corpo(), /class="preco longo"/);
});

test("na etiqueta o preço por peça sai com os centavos; o total e as outras frases, como antes", () => {
  const html = corpo({ produtos: [sku("u1", { preco: 600 })], conteudo: { ...BASE, fim_linha: "{preco_peca} a unidade", extras: [extra("u1")] } });
  assert.match(html, /<p class="preco"><small>R\$<\/small><b>20,00<\/b><span>a peça<\/span><\/p>/);
  assert.match(html, /<p class="total">[^<]*<b>R\$\u00a0600<\/b><\/p>/);
  assert.match(visivel(html), /R\$ 20 a unidade/);
  assert.match(corpo(), /<b>17,90<\/b>/);
  // Sem o preço por peça, o número grande é o do produto inteiro.
  assert.match(corpo({ conteudo: { ...BASE, extras: [] } }), /<p class="preco"><small>R\$<\/small><b>537<\/b><\/p>/);
});

test("a etiqueta só alarga por nome que cabe na tela: palavra acima de 13 letras quebra", () => {
  const classe = (nome: string) => /<div class="(pendura[^"]*)">/.exec(corpo({ produtos: [sku("u1", { nome })] }))?.[1];
  assert.equal(classe("Kit Aconchegantes"), "pendura");
  assert.equal(classe("Kit Personalizados"), "pendura comprido");
  assert.equal(classe("Kit de peças curtas com um nome inteiro bem grande"), "pendura");
});

test("a prévia sem catálogo mostra parecidos de exemplo; no ar, nunca", () => {
  const html = secao(corpo({ produtos: [], modo: "previa", filho: null, conteudo: BASE }), "parecidos");
  assert.equal([...html.matchAll(/<li>/g)].length, 2);
});

test("rodapé: o link para o catálogo é o mesmo da Loja, e sem o texto não aparece", () => {
  assert.match(corpo({ conteudo: { ...BASE, rodape_catalogo: "Ver o catálogo" } }), /<p class="rodape-link"><a href="\/s\/loja-a\/catalogo">Ver o catálogo<\/a><\/p>/);
  assert.doesNotMatch(corpo(), /rodape-link/);
});

test("rodapé: catálogo e políticas na mesma linha, como na Loja", () => {
  const marca = lerMarca({ nome: "Loja Exemplo", politicas: [{ nome: "Trocas", url: "https://loja-exemplo.com.br/trocas" }] });
  assert.match(
    corpo({ marca, conteudo: { ...BASE, rodape_catalogo: "Ver o catálogo" } }),
    /<p class="rodape-link"><a href="\/s\/loja-a\/catalogo">Ver o catálogo<\/a> · <a href="https:\/\/loja-exemplo\.com\.br\/trocas">Trocas<\/a><\/p>/,
  );
});

/* A palavra de cada produto, na conta da revenda e na etiqueta. */

const PALAVRAS = { nome_um: "conjunto", nome_varias: "conjuntos", feminino: false, unidade_curta: "cada" };
const NOTA = "Depois {do} {ordinal}, {os_outros} {sobram} {varias} são lucro.";
/** 537 / 50 peças, revenda 23,50: paga na 23ª, sobram 27. */
const comConta = (o: Record<string, unknown> = {}) => ({
  ...BASE,
  conta_sobra: "Sobra em cada {um}",
  conta_paga: "O kit se paga {no}",
  conta_nota: NOTA,
  extras: [extra("u1", { pecas: "50", revenda: "23,50", ...o })],
});

test("a conta fala a palavra do produto, com o gênero dela", () => {
  const html = corpo({ conteudo: comConta(PALAVRAS) });
  const conta = visivel(secao(html, "conta"));
  assert.match(conta, /Sobra em cada conjunto/);
  assert.match(conta, /O kit se paga no 23º conjunto/);
  assert.match(conta, /Depois do 23º, os outros 27 conjuntos são lucro\./);
  assert.match(secao(html, "conta"), /<b>23º <em>conjunto<\/em><\/b>/);
});

test("sem a palavra do produto: peça, no feminino", () => {
  const conta = visivel(secao(corpo({ conteudo: comConta() }), "conta"));
  assert.match(conta, /Sobra em cada peça/);
  assert.match(conta, /O kit se paga na 23ª peça/);
  assert.match(conta, /Depois da 23ª, as outras 27 peças são lucro\./);
});

test("sem a palavra do produto, a palavra da página continua no número, no masculino se não for peça", () => {
  const conta = secao(corpo({ conteudo: { ...comConta(), conta_peca: "kit" } }), "conta");
  assert.match(conta, /<b>23º <em>kit<\/em><\/b>/);
});

test("cada produto usa a palavra dele", () => {
  const conteudo = {
    ...comConta(),
    extras: [
      extra("u1", { pecas: "50", revenda: "23,50", ...PALAVRAS }),
      extra("o-1", { pecas: "24", revenda: "20", nome_um: "calça", nome_varias: "calças", feminino: true }),
    ],
  };
  const produtos = [sku("u1"), OUTRO];
  assert.match(visivel(secao(corpo({ produtos, conteudo }), "conta")), /no 23º conjunto/);
  const outra = visivel(secao(corpo({ produtos, conteudo, filho: "kit-vizinho" }), "conta"));
  assert.match(outra, /Sobra em cada calça/);
  assert.match(outra, /na 15ª calça/);
  assert.match(outra, /as outras 9 calças/);
});

test("várias variações: cada SKU com a conta e a palavra; a que não escreveu pega a de outra", () => {
  const conteudo = {
    ...comConta(),
    extras: [extra("v-m", { pecas: "50", revenda: "23,50", ...PALAVRAS }), extra("v-g", { pecas: "24", revenda: "40" })],
  };
  const conta = secao(corpo({ produtos: VARIOS.slice(1), conteudo }), "conta");
  assert.match(visivel(conta), /no 23º conjunto/);
  assert.doesNotMatch(visivel(conta), /15º conjunto/);
  assert.match(texto(conta), / 15º conjunto/);
});

test("revenda abaixo do custo: a conta some também com a palavra do produto", () => {
  assert.equal(secao(corpo({ conteudo: comConta({ ...PALAVRAS, revenda: "5" }) }), "conta"), "");
});

test("a etiqueta diz quantos vêm com a palavra; a tabela guarda o texto do kit", () => {
  const html = corpo({ conteudo: comConta(PALAVRAS) });
  assert.match(html, /<p class="qtd">50 conjuntos<br>2 a 6 anos<\/p>/);
  assert.match(visivel(html), /Quantidade 30 peças/);
  assert.match(corpo({ conteudo: comConta() }), /<p class="qtd">30 peças<br>/);
  const semPecas = corpo({ conteudo: comConta({ ...PALAVRAS, pecas: "" }) });
  assert.match(semPecas, /<p class="qtd">30 peças<br>/);
});

test("{cada} é o jeito curto; sem ele, o que vai embaixo do preço", () => {
  const conteudo = (o: Record<string, unknown>) => ({ ...comConta(o), fim_linha: "{preco_peca} {cada}" });
  assert.match(visivel(secao(corpo({ conteudo: conteudo(PALAVRAS) }), "fim")), /R\$ 10,74 cada/);
  assert.match(visivel(secao(corpo({ conteudo: conteudo({}) }), "fim")), /R\$ 10,74 a peça/);
});

test("a palavra é texto da loja: sai escapada", () => {
  const html = corpo({ conteudo: comConta({ nome_um: "<b>", nome_varias: "<i>" }) });
  assert.doesNotMatch(secao(html, "conta"), /<i>|<em><b>/);
  assert.match(secao(html, "conta"), /&lt;b&gt;/);
});

test("o exemplo do modelo usa as marcas", () => {
  for (const [campo, marca] of [["conta_sobra", "{um}"], ["conta_paga", "{no}"], ["conta_nota", "{os_outros}"], ["fim_linha", "{cada}"]] as const) {
    assert.ok((BASE[campo] as string).includes(marca), campo);
  }
});

test("o jeito curto de outra variação não passa por cima do que esta escreveu embaixo do preço", () => {
  const conteudo = {
    ...BASE,
    fim_linha: "{preco_peca} {cada}",
    extras: [extra("v-m", { unidade: "o conjunto", unidade_curta: "o conjunto" }), extra("v-g", { unidade: "a peça" })],
  };
  const fim = texto(secao(corpo({ produtos: VARIOS.slice(1), conteudo }), "fim"));
  assert.match(fim, /R\$ 17,90 o conjunto/);
  assert.match(fim, /R\$ 19,90 a peça/);
});

test("sem unidade própria, ou com a mesma, o jeito curto é emprestado", () => {
  const com = (o: Record<string, unknown>) => ({
    ...BASE,
    fim_linha: "{preco_peca} {cada}",
    extras: [extra("v-m", { unidade: "a peça", unidade_curta: "cada" }), extra("v-g", o)],
  });
  for (const o of [{ unidade: "" }, { unidade: "a peça" }]) {
    assert.match(texto(secao(corpo({ produtos: VARIOS.slice(1), conteudo: com(o) }), "fim")), /R\$ 19,90 cada/);
  }
});

test("só o plural escrito: o gênero e o singular continuam os de peça, sem misturar", () => {
  const html = corpo({ conteudo: comConta({ nome_varias: "conjuntos" }) });
  const conta = visivel(secao(html, "conta"));
  assert.match(conta, /na 23ª peça/);
  assert.match(conta, /Depois da 23ª, as outras 27 peças são lucro\./);
  // A etiqueta não tem gênero: o plural escrito vale nela.
  assert.match(html, /<p class="qtd">50 conjuntos<br>/);
  assert.match(corpo({ conteudo: comConta({ nome_varias: "conjuntos", pecas: "1", revenda: "900" }) }), /<p class="qtd">30 peças<br>/);
});

test("variação só com o plural pega o par inteiro de outra", () => {
  const conteudo = { ...comConta(), extras: [extra("v-m", { pecas: "50", revenda: "23,50", ...PALAVRAS }), extra("v-g", { pecas: "24", revenda: "40", nome_varias: "kits" })] };
  const conta = texto(secao(corpo({ produtos: VARIOS.slice(1), conteudo }), "conta"));
  assert.match(conta, /os outros 9 conjuntos/);
});

const CONTADOS = { status_agora: "{n} abriram agora", status_hoje: "{n} viram hoje" };
const semContados = Object.fromEntries(Object.entries(BASE).filter(([k]) => !(k in CONTADOS))) as Conteudo;

test("quem viu: as frases vão na linha de cima de quem tem estoque; em branco, a página é a de antes", () => {
  const com = corpo({ conteudo: { ...BASE, ...CONTADOS } });
  assert.match(com, /<p class="status" data-agora="\{n\} abriram agora" data-hoje="\{n\} viram hoje"><i aria-hidden="true"><\/i><span>/);
  assert.equal(corpo({ conteudo: { ...BASE, status_agora: "", status_hoje: "" } }), corpo({ conteudo: semContados }));
  assert.doesNotMatch(corpo({ conteudo: semContados }), /data-agora|data-hoje/);
});

test("quem viu: sem linha de cima escrita o lugar fica guardado, e no esgotado não há o que contar", () => {
  const semLinha = corpo({ conteudo: { ...BASE, status: "", ...CONTADOS } });
  assert.match(semLinha, /<p class="status espera" data-agora=[^>]*><i aria-hidden="true"><\/i><span><\/span><\/p>/);
  const esgotado = corpo({ produtos: [sku("u1", { temEstoque: false })], conteudo: { ...BASE, ...CONTADOS } });
  assert.doesNotMatch(esgotado, /data-agora|data-hoje/);
});

test("quem viu: sem a etiqueta contando (Jornada desligada, prévia), a página é a de sem os campos", () => {
  const conteudo = { ...BASE, status: "", ...CONTADOS };
  assert.equal(corpo({ contaVisitas: false, conteudo }), corpo({ contaVisitas: false, conteudo: { ...semContados, status: "" } }));
  assert.doesNotMatch(corpo({ modo: "previa", contaVisitas: false, conteudo }), /data-agora|data-hoje|class="status espera"/);
});

test("o exemplo traz as duas frases", () => {
  assert.match(String(BASE.status_agora), /\{n\}/);
  assert.match(String(BASE.status_hoje), /\{n\}/);
});
