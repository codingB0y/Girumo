import assert from "node:assert/strict";
import { test } from "node:test";

import { modeloVende } from "../campos";
import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { renderPagina } from "../render";
import { problemasDoHtml } from "../teste/conferir";
import type { Conteudo, Marca, ModoDaPagina, ProdutoNaPagina, Vitrine } from "../tipos";
import { modeloCatalogo } from "./index";
import { agruparPorProduto, nomeDoProduto, reais, valorEmReais } from "./produtos";

const VITRINE: Vitrine = { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] };
const produto = (sku: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: sku, nome: `Kit Exemplo ${sku}`, slug: `kit-exemplo-${sku}`, preco: 100, precoPromocional: null, temEstoque: true,
  fotos: [{ url: `https://loja-exemplo.com.br/${sku}.jpg`, alt: `Kit ${sku}` }], categoria: "Conjuntos", vitrine: VITRINE, ...o,
});
const marca = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000000", cnpj: "00000000000191" });

function pagina(produtos: ProdutoNaPagina[], o: { conteudo?: Conteudo; filho?: string; marca?: Marca; modo?: ModoDaPagina; caminho?: string; mapa?: Parameters<typeof montarContexto>[0]["mapa"] } = {}) {
  const modo = o.modo ?? "publica";
  const contexto = montarContexto({
    modelo: modeloCatalogo, modo, conteudo: { ...modeloCatalogo.exemplo, ...o.conteudo }, marca: o.marca ?? marca,
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos, filho: o.filho ?? null, caminho: o.caminho, mapa: o.mapa,
  });
  const inteira = renderPagina(
    { modelo: modeloCatalogo, contexto, busca: { titulo: "Catálogo", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
  return { contexto, inteira, html: inteira.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "") };
}
const cartoes = (html: string) => [...html.matchAll(/<article class="card rv"[^>]*>[\s\S]*?<h3>([^<]*)<\/h3>/g)].map((m) => m[1]);
const chips = (html: string) => [...html.matchAll(/<a class="chip"( href="[^"]*")?(?: data-grupo="[^"]*" data-conta="[^"]*")?( aria-current="page")?>([^<]*)<small>(\d+)<\/small>/g)]
  .map((m) => ({ href: m[1]?.slice(7, -1), atual: Boolean(m[2]), nome: m[3].trim(), quantos: Number(m[4]) }));

test("categorias com acento e barra viram filtro por link; a mesma slug junta; sem categoria é Outros", () => {
  const { html } = pagina([
    produto("1", { categoria: "Bebê" }), produto("2", { categoria: "Meninos/Meninas" }), produto("3", { categoria: "Bebe" }),
    produto("4", { categoria: null }),
  ]);
  assert.deepEqual(chips(html), [
    { href: "/s/loja-exemplo/catalogo#kits", atual: true, nome: "Todos", quantos: 4 },
    { href: "/s/loja-exemplo/catalogo/bebe#kits", atual: false, nome: "Bebê", quantos: 2 },
    { href: "/s/loja-exemplo/catalogo/meninos-meninas#kits", atual: false, nome: "Meninos/Meninas", quantos: 1 },
    { href: "/s/loja-exemplo/catalogo/outros#kits", atual: false, nome: "Outros", quantos: 1 },
  ]);
});

test("página de categoria mostra só ela, com o filtro marcado; a lista de grupos dá ordem, chip, título e texto", () => {
  const { html } = pagina([produto("1"), produto("2", { categoria: "Vestidos" })], {
    filho: "vestidos",
    conteudo: { grupos: [{ categoria: "vestidos", chip: "Só vestido", titulo: "Vestidos da estação", texto: "Do 2 ao 10." }] },
  });
  assert.deepEqual(cartoes(html), ["Kit Exemplo 2"]);
  assert.deepEqual(chips(html).map((c) => [c.nome, c.atual]), [["Todos", false], ["Só vestido", true], ["Conjuntos", false]]);
  assert.match(html, /<h2>Vestidos da estação<\/h2><p>Do 2 ao 10\.<\/p>/);
});

test("na geral o filtro leva o grupo e a conta, para trocar os cartões sem abrir outra página; na de um grupo é só o link", () => {
  const tres = [produto("1"), produto("2", { categoria: "Vestidos" }), produto("3", { categoria: "Vestidos" })];
  const nosChips = (html: string) => [...html.matchAll(/<a class="chip"[^>]* data-grupo="([^"]*)" data-conta="([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const nosBlocos = (html: string) => [...html.matchAll(/<div class="(grupo-t|cards)" data-grupo="([^"]*)"/g)].map((m) => [m[1], m[2]]);
  for (const modo of ["publica", "previa"] as const) {
    const { html } = pagina(tres, { modo });
    assert.deepEqual(nosChips(html), [["", "3 kits"], ["conjuntos", "1 kit"], ["vestidos", "2 kits"]], modo);
    assert.deepEqual(nosBlocos(html), [["grupo-t", "conjuntos"], ["cards", "conjuntos"], ["grupo-t", "vestidos"], ["cards", "vestidos"]], modo);
    // Quem ouve a página fica sabendo quantos sobraram.
    assert.match(html, /<span class="conta-kits" aria-live="polite">3 kits</);
  }
  assert.doesNotMatch(pagina(tres, { filho: "vestidos" }).html, /data-grupo|data-conta/);
});

test("título e descrição da categoria; categoria vazia e categoria que não existe", () => {
  const um = [produto("1"), produto("2", { categoria: "Vestidos", temEstoque: false })];
  const resolver = (filho: string, conteudo?: Conteudo) =>
    modeloCatalogo.resolverFilho!(pagina(um, { filho, conteudo }).contexto, ["conjuntos", "vestidos", "antiga"]);
  assert.deepEqual(resolver("conjuntos"), { titulo: "Conjuntos", descricao: "Conjuntos: 1 kit no catálogo." });
  assert.notEqual(resolver("vestidos"), "vazio", "esgotado aparece, por escolha");
  assert.equal(resolver("vestidos", { sem_estoque: "esconder" }), "vazio");
  assert.equal(resolver("antiga"), "vazio");
  assert.equal(resolver("inventada"), "nao_existe");
});

test("variações são um cartão só, com o nome sem a variação, o menor preço e o estoque de qualquer uma", () => {
  const variacoes = [
    produto("11", { produto: "p", slug: "conjunto-lua", nome: "Conjunto Lua - 2", preco: 60, temEstoque: false }),
    produto("12", { produto: "p", slug: "conjunto-lua", nome: "Conjunto Lua - 4", preco: 80, fotos: [] }),
    produto("13", { produto: "p", slug: "conjunto-lua", nome: "Conjunto Lua - 6", preco: 90, vitrine: { ...VITRINE, selo: "Novo", idades: "2 a 6 anos", resumo: "30 peças" } }),
  ];
  const [p] = agruparPorProduto(variacoes);
  assert.deepEqual([p.nome, p.sku, p.preco, p.aPartirDe, p.temEstoque, p.vitrine.selo, p.fotos.length], ["Conjunto Lua", "12", 80, true, true, "Novo", 2]);
  const { html } = pagina(variacoes);
  assert.deepEqual(cartoes(html), ["Conjunto Lua"]);
  assert.match(html, /<p class="q">30 peças · 2 a 6 anos<\/p>/);
  assert.match(html, /<p class="selo">Novo<\/p>/);
});

test("nome sem variação: tira o tamanho e a cor do fim", () => {
  assert.equal(nomeDoProduto(["Vestido Sol Tamanho 2", "Vestido Sol Tamanho 4"]), "Vestido Sol");
  assert.equal(nomeDoProduto(["Short (P)", "Short (M)"]), "Short");
  assert.equal(nomeDoProduto(["Calça Jeans | Azul", "Calça Jeans | Preta"]), "Calça Jeans");
  assert.equal(nomeDoProduto(["Só um"]), "Só um");
  assert.equal(nomeDoProduto(["Body", "Macacão"]), "Body");
});

test("preço da tabela: só ele, ou a conta por peça e o lucro; escondido quando a loja quer", () => {
  assert.deepEqual([reais(17.9), reais(537), reais(2450), valorEmReais("R$ 39,90"), valorEmReais("1.000"), valorEmReais("de graça")], ["R$ 17,90", "R$ 537", "R$ 2.450", 39.9, 1000, null]);
  const um = [produto("1", { preco: 600, precoPromocional: 537 })];
  const simples = pagina(um).html;
  assert.match(simples, /<b>R\$ 537<\/b><small>o kit<\/small>/);
  assert.match(simples, /<p class="kit">de <s>R\$ 600<\/s><\/p>/);
  const extras = [{ produto: ["1"], pecas: "30", unidade: "a peça", revenda: "39,90", revenda_rotulo: "a peça" }];
  const conta = pagina(um, { conteudo: { extras } }).html;
  assert.match(conta, /<b>R\$ 17,90<\/b><small>a peça<\/small>/);
  assert.match(conta, /<p class="kit"><b>R\$ 537<\/b> o kit <span class="lucro">lucro bruto de <b>R\$ 660<\/b> vendendo a R\$ 39,90 a peça<\/span><\/p>/);
  const sem = pagina(um, { conteudo: { extras, mostrar_preco: false } }).html;
  assert.equal(/R\$/.test(sem.split("<main>")[1].split("</main>")[0].replace(/<section id="como"[\s\S]*/, "")), false);
});

test("conta por peça: vale a linha do SKU do preço mostrado, nunca a de outra variação", () => {
  const dois = [produto("1", { produto: "9", preco: 200 }), produto("2", { produto: "9", preco: 900 })];
  const daOutra = { produto: ["2"], pecas: "100", unidade: "a peça" };
  const semConta = pagina(dois, { conteudo: { extras: [daOutra] } }).html;
  assert.doesNotMatch(semConta, /<small>[^<]*a peça<\/small>/);
  assert.match(semConta, /<b>R\$ 200<\/b>/);
  const asDuas = pagina(dois, { conteudo: { extras: [daOutra, { produto: ["1"], pecas: "20", unidade: "a peça" }] } }).html;
  assert.match(asDuas, /<b>R\$ 10<\/b><small>[^<]*a peça<\/small>/);
});

test("conta por peça: \"1.000\" são mil peças", () => {
  const html = pagina([produto("1", { preco: 2000 })], { conteudo: { extras: [{ produto: ["1"], pecas: "1.000", unidade: "a peça" }] } }).html;
  assert.match(html, /<b>R\$ 2<\/b><small>a peça<\/small>/);
});

test("sem estoque: aparece marcado ou some; escondido nunca chega aqui", () => {
  const dois = [produto("1"), produto("2", { temEstoque: false })];
  assert.match(pagina(dois).html, /<p class="selo esgotado">Esgotado<\/p>/);
  assert.deepEqual(cartoes(pagina(dois, { conteudo: { sem_estoque: "esconder" } }).html), ["Kit Exemplo 1"]);
});

test("produto sem foto tem cartão sem imagem", () => {
  const { html } = pagina([produto("1", { fotos: [] })]);
  assert.deepEqual(cartoes(html), ["Kit Exemplo 1"]);
  assert.equal(html.includes("<img"), false);
  assert.equal(/<div class="foto"><\/div>/.test(html), true);
});

test("o botão é um link de WhatsApp com o nome e o código; o SKU fica só na ficha", () => {
  const { html } = pagina([produto("7"), produto("8")]);
  const [, href] = /<div class="ficha" id="k-kit-exemplo-7" popover role="dialog" aria-labelledby="t-kit-exemplo-7" data-girumo-produto="7">[\s\S]*?<a class="btn-zap" href="([^"]+)"/.exec(html)!;
  const url = new URL(href);
  assert.equal(url.origin + url.pathname, "https://wa.me/5511900000000");
  assert.equal(url.searchParams.get("text"), "Oi! Vi o Kit Exemplo 7 (cód. 7) no catálogo e quero saber mais.");
  assert.equal(html.match(/data-girumo-produto/g)!.length, 2);
  assert.match(html, /<button class="ver" type="button" popovertarget="k-kit-exemplo-7">/);
});

test("sem WhatsApp não há botão; na prévia não há link", () => {
  const semZap = pagina([produto("1")], { marca: lerMarca({ nome: "Loja Exemplo" }) }).html;
  assert.equal(semZap.includes("wa.me"), false);
  assert.equal(semZap.includes('class="btn-zap"'), false);
  assert.equal(/<a [^>]*href=/.test(pagina([produto("1")], { modo: "previa" }).html), false);
});

test("sem produto nenhum: a chamada e o WhatsApp continuam, sem filtro", () => {
  const { html } = pagina([]);
  assert.match(html, /<h1>/);
  assert.equal(html.includes('class="filtro"'), false);
  assert.equal(html.includes('class="esteira"'), false);
  assert.match(html, /<a class="btn-zap" href="https:\/\/wa\.me\/5511900000000/);
});

test("página no caminho / não tem filtro por categoria, que daria 404", () => {
  assert.equal(pagina([produto("1")], { caminho: "/" }).html.includes('class="filtro"'), false);
});

test("200 produtos: toda foto é preguiçosa e o cartão só é desenhado perto da tela", () => {
  const { html } = pagina(Array.from({ length: 200 }, (_, i) => produto(String(i + 1))));
  const imagens = html.match(/<img [^>]*>/g)!;
  assert.ok(imagens.length >= 200);
  assert.equal(imagens.filter((i) => i.includes("loja-exemplo.com.br") && !i.includes('loading="lazy"')).length, 0);
  assert.match(html, /<div class="cards muitos"/);
  assert.equal(pagina([produto("1")]).html.includes("muitos"), false);
});

test("foto da Yampi passa pelo otimizador, na largura da tela; a de outro lugar vai como está", () => {
  const { html } = pagina([produto("1", { fotos: [{ url: "https://images.yampi.me/a b.jpg", alt: "x" }] }), produto("2")]);
  assert.match(html, /src="\/_next\/image\?url=https%3A%2F%2Fimages\.yampi\.me%2Fa%2520b\.jpg&amp;w=640&amp;q=75" srcset="[^"]*&amp;w=384&amp;q=75 384w[^"]*" sizes="[^"]+"/);
  assert.match(html, /src="https:\/\/loja-exemplo\.com\.br\/2\.jpg"/);
});

test("texto hostil da loja e do catálogo sai escapado, e não há custo em lugar nenhum", () => {
  const ruim = `"><b onclick=x>'`;
  const hostil = { ...produto("1"), nome: ruim, categoria: ruim, slug: "kit-1", cost: 41.37, vitrine: { ...VITRINE, resumo: ruim, selo: ruim, noKit: [ruim], idades: ruim, video: "https://youtu.be/dQw4w9WgXcQ" } } as ProdutoNaPagina;
  const { inteira } = pagina([hostil], { conteudo: { mensagem: `${ruim} {produto} {codigo}` } });
  assert.deepEqual(problemasDoHtml(inteira), []);
  assert.equal(/41[.,]37/.test(inteira), false);
});

test("o catálogo não vende pela sacola: a rota dela não diz preço nem link por esta página", () => {
  assert.equal(modeloVende(modeloCatalogo), false);
});

test("nome com muitos separadores não trava o servidor", () => {
  const sujo = `Kit Festa ${"- ".repeat(100)}Azul`;
  const antes = Date.now();
  nomeDoProduto([`Kit Festa ${"-".repeat(180)} Azul`, `Kit Festa ${"-".repeat(180)} Rosa`]);
  nomeDoProduto([sujo]);
  assert.ok(Date.now() - antes < 200);
  assert.equal(nomeDoProduto(["Kit Lua - Tamanho - 2", "Kit Lua - Tamanho - 4"]), "Kit Lua");
});

test("o código da mensagem é o da variação do preço mostrado", () => {
  const [cartao] = agruparPorProduto([produto("1", { produto: "p", preco: 120 }), produto("2", { produto: "p", preco: 100 })]);
  assert.equal(cartao.sku, "2");
});

test("com cor escolhida pela loja, a página troca os tons fixos do original", () => {
  const de = (cores: Record<string, string>) => pagina([produto("1")], { marca: lerMarca({ nome: "Loja Exemplo", cores }) }).html;
  assert.doesNotMatch(de({}), /class="pg[ "]*cor-/);
  assert.match(de({ principal: "#F2C14E" }), /class="pg cor-p"/);
  assert.match(de({ destaque: "#5A2A82" }), /class="pg cor-d"/);
});

test("a foto escolhida para a esteira some junto com o produto que a loja manda esconder", () => {
  const { html } = pagina([produto("1"), produto("2", { temEstoque: false })], { conteudo: { sem_estoque: "esconder", esteira: ["1", "2"] } });
  const esteira = /<div class="esteira"[\s\S]*?<\/ul>/.exec(html)![0];
  assert.match(esteira, /1\.jpg/);
  assert.doesNotMatch(esteira, /2\.jpg/);
});

test("menu e logo só levam a página que está no ar; o logo fica mesmo sem link", () => {
  const menu = [
    { texto: "Grupo", link: { tipo: "pagina", caminho: "/grupo-vip" } },
    { texto: "Contato", link: { tipo: "pagina", caminho: "/contato" } },
  ];
  const topo = (mapa: Parameters<typeof montarContexto>[0]["mapa"]) =>
    /<header[\s\S]*?<\/header>/.exec(pagina([produto("1")], { conteudo: { menu } as Conteudo, mapa }).html)?.[0] ?? "";
  const semInicio = topo({ paginas: { "/contato": "no_ar", "/grupo-vip": "pausada" }, redirecionamentos: {} });
  assert.match(semInicio, /<span class="cab-logo">/);
  assert.match(semInicio, /href="\/s\/loja-exemplo\/contato"/);
  assert.equal(semInicio.includes("Grupo"), false);
  assert.match(topo({ paginas: { "/": "no_ar" }, redirecionamentos: {} }), /<a class="cab-logo" href="\/s\/loja-exemplo">/);
});

const COM_PRODUTO = { paginas: { "/produto": "no_ar" as const }, redirecionamentos: {}, produto: "/produto" };

test("com a página de produto no ar, o cartão leva a ela com a mesma cara e sem ficha; sem preço à vista, segue a ficha", () => {
  const um = [produto("7")];
  const sem = pagina(um).html;
  const com = pagina(um, { mapa: COM_PRODUTO }).html;
  assert.match(com, /<a class="ver" href="\/s\/loja-exemplo\/produto\/kit-exemplo-7">/);
  assert.doesNotMatch(com, /popovertarget="k-|class="ficha"/);
  assert.match(sem, /<button class="ver" type="button" popovertarget="k-kit-exemplo-7">/);
  // Espaço entre o nome escondido e a seta vira um vão a mais no `flex`.
  for (const html of [com, sem]) assert.match(html, /<span class="sr">: Kit Exemplo 7<\/span><i aria-hidden="true">→<\/i>/);
  // A loja que não mostra preço aqui não o mostra pela porta de trás.
  const escondido = pagina(um, { mapa: COM_PRODUTO, conteudo: { mostrar_preco: false } });
  assert.equal(escondido.html, pagina(um, { mapa: { ...COM_PRODUTO, produto: null }, conteudo: { mostrar_preco: false } }).html);
  assert.deepEqual(problemasDoHtml(pagina(um, { mapa: COM_PRODUTO }).inteira), []);
});
