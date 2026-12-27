import { pendencias } from "../campos";
import assert from "node:assert/strict";
import { test } from "node:test";

import { conteudoSeguro, esquemaDoModelo } from "../campos";
import { montarContexto, type EntradaDoContexto } from "../contexto";
import { lerMarca } from "../marca";
import { MODELOS_PRONTOS } from "../registro";
import { renderPagina } from "../render";
import { problemasDoHtml } from "../teste/conferir";
import type { ArtigoNaLista, BlocoRico, Modelo, ProdutoNaPagina } from "../tipos";
import { modeloArtigo } from "./artigo";
import { destinoNoTexto } from "./blocos";
import { modeloBlog } from "./lista";

type LD = Record<string, unknown> & {
  author: { name: string }; publisher: { name: string }; mainEntityOfPage: { "@id": string }; image: string; itemListElement: { name: string }[];
  mainEntity: { name: string; acceptedAnswer: { text: string } }[]; blogPost: Record<string, unknown>[];
};

const marca = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001", cnpj: "00000000000191", endereco: "Rua de Exemplo, 1" });
const MAPA = {
  paginas: { "/": "no_ar", "/blog": "no_ar", "/catalogo": "no_ar", "/blog/outro": "no_ar", "/blog/terceiro": "no_ar" },
  redirecionamentos: {},
} as const;

const produto = (sku: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: sku, nome: `Pacote ${sku}`, slug: `pacote-${sku}`, preco: 20, precoPromocional: null, temEstoque: true,
  fotos: [{ url: "https://loja-exemplo.com.br/foto.jpg", alt: "foto" }], categoria: null,
  vitrine: { resumo: "Sortido", selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
  ...o,
});

const artigo = (caminho: string, o: Partial<ArtigoNaLista> = {}): ArtigoNaLista => ({
  caminho, titulo: `Título ${caminho}`, texto: "Resumo", categoria: "Dicas", autor: "", capa: { midia: "abc", alt: "capa" },
  publicadoEm: "2026-10-31T12:00:00-03:00", minutos: 4, ...o,
});

type Opcoes = Partial<EntradaDoContexto> & { conteudo?: Record<string, unknown> };
function contexto(modelo: Modelo, o: Opcoes = {}) {
  return montarContexto({
    modelo, modo: "publica", conteudo: modelo.exemplo, marca, lugar: { uso: "principal", loja: "loja-exemplo" },
    escondidas: [], caminho: "/blog/atual", mapa: MAPA,
    ...(modelo.moldura ? { moldura: { conteudo: modelo.moldura.exemplo, escondidas: [] } } : {}),
    ...o,
  });
}
function desenhar(modelo: Modelo, o: Opcoes = {}) {
  const c = contexto(modelo, o);
  return renderPagina(
    { modelo, contexto: c, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: c.modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
}
const corpo = (blocos: BlocoRico[], extra: Record<string, unknown> = {}) => ({ titulo: "Meu artigo", texto: "Resumo", corpo: blocos, ...extra });
const p = (texto: string): BlocoRico => ({ tipo: "paragrafo", texto });
const miolo = (html: string) => html.slice(html.indexOf("<main>"), html.indexOf("</main>"));
const contar = (html: string, re: RegExp) => (html.match(re) ?? []).length;

test("os dois modelos estão no registro, sem sacola, e o artigo leva a moldura do blog", () => {
  assert.equal(MODELOS_PRONTOS.blog?.modelo, modeloBlog);
  assert.equal(MODELOS_PRONTOS.artigo?.modelo, modeloArtigo);
  assert.equal(modeloArtigo.moldura, modeloBlog);
  assert.ok(modeloBlog.semSacola && modeloArtigo.semSacola);
});

test("lista: o mais novo em destaque, os outros na grade, cada um com link", () => {
  const html = desenhar(modeloBlog, { artigos: [artigo("/blog/outro"), artigo("/blog/terceiro")], caminho: "/blog" });
  assert.match(html, /<a class="destaque rv" href="\/blog\/outro">/);
  assert.match(html, /<a class="post-card rv" href="\/blog\/terceiro">/);
  assert.equal(contar(html, /<h1\b/g), 1);
  assert.match(html, /<time datetime="2026-10-31">31 de outubro de 2026<\/time>/);
  assert.match(html, /4 min de leitura/);
  assert.deepEqual(problemasDoHtml(html), []);
});

test("lista sem artigo no ar: a frase, sem cartão quebrado", () => {
  const html = desenhar(modeloBlog, { caminho: "/blog" });
  assert.match(html, /<p class="sem-artigos">/);
  assert.doesNotMatch(miolo(html), /class="(destaque|posts)/);
});

test("artigo: cada bloco no desenho dele; índice só dos subtítulos; um h1 e nenhum nível pulado", () => {
  const html = desenhar(modeloArtigo, {
    conteudo: corpo([
      { tipo: "subtitulo", texto: "Antes de tudo", nivel: 3 },
      { tipo: "subtitulo", texto: "Primeira parte" },
      p("Um **negrito**."),
      { tipo: "subtitulo", texto: "Detalhe", nivel: 3 },
      { tipo: "subtitulo", texto: "Barra" },
      { tipo: "citacao", texto: "Frase dita", autor: "Quem disse" },
      { tipo: "lista", itens: ["um", "dois"], ordenada: true },
      { tipo: "tabela", cabecalho: ["Item", "Valor\nsugerido"], linhas: [["Peça", "**R$ 10**"]] },
      { tipo: "caixa", estilo: "nota", titulo: "Atenção", itens: ["linha um"] },
      { tipo: "caixa", estilo: "etiqueta", titulo: "Passo a passo", itens: ["Separe | antes de vender"] },
      { tipo: "pergunta", pergunta: "Primeira?", resposta: "Sim." },
      { tipo: "pergunta", pergunta: "Segunda?", resposta: "Não." },
      { tipo: "chamada" },
    ], { chamada_titulo: "Quer ajuda?", chamada_botao: "Chamar" }),
  });
  assert.equal(contar(html, /<h1\b/g), 1);
  assert.match(html, /<h2 id="antes-de-tudo" class="nivel-3">/);
  assert.match(html, /<h2 id="primeira-parte">Primeira parte<\/h2>/);
  assert.match(html, /<h3 id="detalhe">/);
  // "barra" já é o id da barra fixa.
  assert.match(html, /<h2 id="barra-secao">/);
  const indice = /<nav class="indice"[\s\S]*?<\/nav>/.exec(html)![0];
  assert.deepEqual([...indice.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]), ["primeira-parte", "barra-secao"]);
  assert.match(html, /<blockquote><p>Frase dita<\/p><cite>Quem disse<\/cite><\/blockquote>/);
  assert.match(html, /<ol><li>um<\/li><li>dois<\/li><\/ol>/);
  assert.match(html, /<div class="tabela-rolo rv" tabindex="0" role="region" aria-label="Tabela"><table><thead><tr><th>Item<\/th><th>Valor<br>sugerido<\/th>/);
  assert.match(html, /<td><strong>R\$ 10<\/strong><\/td>/);
  assert.match(html, /<aside class="nota rv"><b class="t">Atenção<\/b><p>linha um<\/p><\/aside>/);
  assert.match(html, /<aside class="kraft rv"><h3>Passo a passo<\/h3><ul><li>Separe<small>antes de vender<\/small><\/li>/);
  assert.equal(contar(html, /<div class="faq">/g), 1);
  assert.equal(contar(html, /<details class="rv"( open)?>/g), 2);
  assert.match(html, /<aside class="cta-meio rv" data-parte="chamada">[\s\S]*Quer ajuda\?[\s\S]*href="https:\/\/wa\.me\/5511900000001/);
  assert.deepEqual(problemasDoHtml(html), []);
});

test("artigo que já tinha link para os trechos: o nome guardado vai para o título, o índice e fica no link de outro artigo", () => {
  const html = desenhar(modeloArtigo, {
    conteudo: corpo([
      { tipo: "subtitulo", texto: "Como comprar de longe, passo a passo", ancora: "como-comprar" },
      { tipo: "subtitulo", texto: "Quanto tempo leva", nivel: 3, ancora: "prazo" },
      { tipo: "subtitulo", texto: "Perguntas de quem compra", ancora: "barra" },
      p("Veja [a conta](/blog/outro#custo-real)."),
    ]),
    artigos: [artigo("/blog/outro")],
  });
  assert.match(html, /<h2 id="como-comprar">Como comprar de longe, passo a passo<\/h2>/);
  assert.match(html, /<h3 id="prazo">/);
  assert.match(html, /<h2 id="barra-secao">/);
  const indice = /<nav class="indice"[\s\S]*?<\/nav>/.exec(html)![0];
  assert.deepEqual([...indice.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]), ["como-comprar", "barra-secao"]);
  assert.match(html, /href="\/blog\/outro#custo-real"/);
  assert.deepEqual(problemasDoHtml(html), []);
});

test("sem subtítulo não há índice; a chamada sem título some", () => {
  const html = desenhar(modeloArtigo, { conteudo: corpo([p("Só texto."), { tipo: "chamada" }]) });
  assert.doesNotMatch(miolo(html), /class="indice"|cta-meio/);
  assert.match(html, /class="in leitura sem-indice"/);
});

test("fotos de meia largura seguidas ficam lado a lado; bloco sem foto não deixa moldura vazia", () => {
  const foto = (midia: string, meia?: true): BlocoRico => ({ tipo: "foto", foto: { midia, alt: midia }, legenda: "Legenda", ...(meia ? { meia } : {}) });
  const html = desenhar(modeloArtigo, { conteudo: corpo([foto("aaa", true), foto("bbb", true), foto("ccc"), { tipo: "foto", foto: null }]) });
  assert.equal(contar(html, /<div class="duas">/g), 1);
  assert.equal(contar(miolo(html).slice(miolo(html).indexOf('class="artigo"')), /<figure/g), 3);
  assert.match(html, /<figure class="rv"><img src="[^"]*ccc[^>]* width="1200" height="800" alt="ccc" loading="lazy"/);
});

test("cartões de produto: preço por peça, economia contra o primeiro, esgotado e sem link", () => {
  const bloco = (sku: string, pecas?: string): BlocoRico => ({ tipo: "produto", sku, ...(pecas ? { pecas } : {}) });
  const produtos = [
    produto("a", { preco: 200 }), produto("b", { preco: 360 }), produto("c", { temEstoque: false }), produto("d"),
    produto("oculto", { vitrine: { ...produto("x").vitrine, visivel: false } }),
  ];
  const html = desenhar(modeloArtigo, {
    conteudo: corpo([bloco("a", "10"), bloco("b", "20"), bloco("c"), bloco("d")], { produto_unidade: "a unidade", produto_inteiro: "o pacote", produto_botao: "Levar por {preco}" }),
    produtos,
    venda: { sacola: "s", links: { a: "https://pagar.loja-exemplo.com.br/a", b: "https://pagar.loja-exemplo.com.br/b" } },
  });
  assert.equal(contar(html, /<div class="kits-site">/g), 1);
  assert.match(html, /<p class="kit-site-preco"><b>R\$ 20<\/b> a unidade · <span>R\$ 200<\/span> o pacote<\/p>/);
  assert.equal(contar(miolo(html), /class="kit-site-eco"/g), 1);
  assert.match(html, /<p class="kit-site-eco">Economize R\$ 40<\/p>/);
  assert.match(html, /<a class="btn-comprar" href="https:\/\/pagar\.loja-exemplo\.com\.br\/a" data-girumo-produto="a"><span class="rotulo">Levar por <span class="preco">R\$ 200<\/span><\/span><\/a>/);
  assert.match(html, /<span class="acabou">Acabou<\/span>/);
  assert.match(html, /<a class="btn-comprar" href="https:\/\/wa\.me\/5511900000001\?text=[^"]*Pacote%20d/);
  assert.deepEqual(problemasDoHtml(html), []);

  const semNenhum = desenhar(modeloArtigo, { conteudo: corpo([p("oi"), bloco("oculto"), bloco("sumiu"), bloco("")]), produtos });
  assert.doesNotMatch(miolo(semNenhum), /kits-site|kit-site/);
});

test("produtos compactos viram uma linha de botões; o que sumiu não deixa nada", () => {
  const compacto = (sku: string): BlocoRico => ({ tipo: "produto", sku, compacto: true });
  const venda = { sacola: "s", links: { a: "https://pagar.loja-exemplo.com.br/a" } };
  const html = desenhar(modeloArtigo, { conteudo: corpo([compacto("a"), compacto("sumiu")]), produtos: [produto("a")], venda });
  assert.match(html, /<div class="kits-botoes"><a class="btn-comprar" href="[^"]+" data-girumo-produto="a"><span>Pacote a · <span class="rotulo">Comprar por <span class="preco">R\$ 20<\/span><\/span><\/span><\/a><\/div>/);
  assert.doesNotMatch(miolo(desenhar(modeloArtigo, { conteudo: corpo([p("x"), compacto("sumiu")]) })), /kits-botoes/);
});

test("link dentro do texto: de fora como está, da loja resolvido, o que não existe vira texto", () => {
  const html = desenhar(modeloArtigo, {
    conteudo: corpo([p(
      "[fora](https://exemplo.com.br/x) [grupo](/r/vip) [geral](/catalogo#topo) [filho](/catalogo/meninas?x=1) [some](/nao-existe) [email](mailto:oi@loja-exemplo.com.br)",
    )]),
    lugar: { uso: "girumo", loja: "loja-exemplo" },
  });
  assert.match(html, /<a href="https:\/\/exemplo\.com\.br\/x" rel="noopener">fora<\/a>/);
  assert.match(html, /<a href="\/r\/vip">grupo<\/a>/);
  assert.match(html, /<a href="\/s\/loja-exemplo\/catalogo#topo">geral<\/a>/);
  assert.match(html, /<a href="\/s\/loja-exemplo\/catalogo\/meninas\?x=1">filho<\/a>/);
  assert.match(html, /<\/a> some <a href="mailto:/);
});

test("a moldura é a do blog publicado; fora do ar, some; na prévia, a do exemplo", () => {
  const publicada = desenhar(modeloArtigo, { moldura: { conteudo: { barra_titulo: "Barra da {loja}", barra_botao: "Falar", contato: { tipo: "whatsapp" }, razao_social: "Exemplo Ltda" }, escondidas: [] } });
  assert.match(publicada, /<b>Barra da Loja Exemplo<\/b>/);
  assert.match(publicada, /<b>Exemplo Ltda<\/b> · CNPJ 00\.000\.000\/0001-91/);
  const fora = desenhar(modeloArtigo, { moldura: null });
  assert.doesNotMatch(miolo(fora), /b-fecho|class="autor rv"/);
  const previa = desenhar(modeloArtigo, { moldura: null, modo: "previa" });
  assert.match(previa, /b-fecho/);
  assert.match(previa, /src="\/modelos\/blog\//);
  // Peças da moldura não apontam para partes que o editor do artigo não tem.
  assert.doesNotMatch(previa, /data-parte="(topo|fecho|rodape|barra|autor)"/);
});

test("a abertura do artigo aceita negrito, itálico e link, desenhados como nos pontos do resumo", () => {
  const sub = "**Antes** de *comprar*, veja o [catálogo](/catalogo) e a [planilha](https://loja-exemplo.com.br/p) ou [isto](javascript:x).";
  const html = desenhar(modeloArtigo, { conteudo: corpo([p("x")], { sub, topicos: [{ texto: sub }] }) });
  const abertura = /<p class="sub">([\s\S]*?)<\/p>/.exec(html)![1]!;
  const ponto = /<aside class="resumo"[\s\S]*?<li>([\s\S]*?)<\/li>/.exec(html)![1]!;
  assert.equal(abertura, ponto);
  assert.equal(
    abertura,
    '<strong>Antes</strong> de <em>comprar</em>, veja o <a href="/catalogo">catálogo</a> e a <a href="https://loja-exemplo.com.br/p" rel="noopener">planilha</a> ou isto.',
  );
  assert.deepEqual(problemasDoHtml(html), []);
  // Só a abertura tem marcas: a busca, os dados estruturados e o cartão continuam com o resumo curto, sem elas.
  assert.doesNotMatch(/<head>[\s\S]*<\/head>/.exec(html)![0].replace(/<style[\s\S]*?<\/style>/, ""), /Antes|\*\*/);
  assert.doesNotMatch(html.match(/<script type="application\/ld\+json"[\s\S]*?<\/script>/g)!.join(""), /Antes|\*\*/);
});

test("abertura sem par de marca sai como foi escrita, e sem abertura o resumo curto continua texto puro", () => {
  const abertura = (extra: Record<string, unknown>) =>
    /<p class="sub">([\s\S]*?)<\/p>/.exec(desenhar(modeloArtigo, { conteudo: corpo([p("x")], extra) }))![1];
  const solto = 'Preço * (à vista) [ver] "aqui" <b> 2 ** 3\nsegunda linha ]( fim';
  assert.equal(abertura({ sub: solto }), 'Preço * (à vista) [ver] &quot;aqui&quot; &lt;b&gt; 2 ** 3\nsegunda linha ]( fim');
  assert.equal(abertura({ texto: "Resumo com **estrelas**" }), "Resumo com **estrelas**");
});

test("salvar recusa link perigoso na abertura; o que já está gravado continua sendo lido", () => {
  const ruim = { sub: "Veja [isto](javascript:alert(1))" };
  const salvar = esquemaDoModelo(modeloArtigo).safeParse(ruim);
  assert.equal(salvar.success, false);
  assert.match(salvar.error!.issues[0]!.message, /^Esse link não é aceito\./);
  assert.deepEqual(salvar.error!.issues[0]!.path, ["sub"]);
  assert.equal(conteudoSeguro(modeloArtigo, ruim).sub, ruim.sub);
  assert.ok(esquemaDoModelo(modeloArtigo).safeParse({ sub: "[a](/catalogo) e **b**" }).success);
  assert.ok(esquemaDoModelo(modeloArtigo).safeParse({ sub: null }).success);
});

test("continue lendo põe o mesmo assunto na frente", () => {
  const artigos = [artigo("/blog/a", { categoria: "Vendas" }), artigo("/blog/b", { categoria: "Vendas" }), artigo("/blog/c", { categoria: "Vendas" }), artigo("/blog/d", { categoria: "estoque " })];
  const html = desenhar(modeloArtigo, { conteudo: corpo([p("x")], { categoria: "Estoque" }), artigos, mapa: undefined });
  const secao = /<section class="relacionados"[\s\S]*?<\/section>/.exec(html)![0];
  assert.deepEqual([...secao.matchAll(/href="\/blog\/([a-z])"/g)].map((m) => m[1]), ["d", "a", "b"]);
});

test("continue lendo: nunca o artigo aberto; sem outro, a seção some", () => {
  const artigos = ["/blog/atual", "/blog/outro", "/blog/terceiro"].map((c) => artigo(c));
  const html = desenhar(modeloArtigo, { artigos });
  const secao = /<section class="relacionados"[\s\S]*?<\/section>/.exec(html)![0];
  assert.deepEqual([...secao.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), ["/blog/outro", "/blog/terceiro"]);
  assert.doesNotMatch(miolo(desenhar(modeloArtigo, { artigos: [artigos[0]] })), /relacionados/);
});

test("um bloco e duzentos blocos", () => {
  assert.match(desenhar(modeloArtigo, { conteudo: corpo([p("único")]) }), /<p>único<\/p>/);
  const muitos = Array.from({ length: 200 }, (_, i): BlocoRico => (i % 4 === 0 ? { tipo: "subtitulo", texto: "Parte" } : p(`trecho ${i}`)));
  const html = desenhar(modeloArtigo, { conteudo: corpo(muitos) });
  assert.equal(contar(html, /<h2 id="parte(-\d+)?">/g), 50);
  assert.equal(new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])).size, contar(html, / id="/g));
});

const HOSTIL = `Aspas "duplas" e 'simples' 🎉 </script><img src=x>`;

test("título com aspas, emoji e </script> não escapa de lugar nenhum", () => {
  const html = desenhar(modeloArtigo, {
    conteudo: corpo([p("x")], { titulo: HOSTIL }),
    url: "https://loja-exemplo.com.br/blog/atual",
    datas: { publicadoEm: "2026-10-30T12:00:00-03:00", atualizadoEm: "2026-10-31T12:00:00-03:00" },
  });
  assert.deepEqual(problemasDoHtml(html), []);
  assert.doesNotMatch(html, /<img src=x>/);
  const json = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.equal(json[0].headline, HOSTIL);
  assert.match(html, /href="https:\/\/wa\.me\/\?text=[^"<>]+"/);
});

test("dado para a busca: artigo e caminho até ele; sem título, nada", () => {
  const c = contexto(modeloArtigo, {
    conteudo: corpo([p("uma duas três")], { categoria: "Dicas", capa: { midia: "abc", alt: "capa" }, autor: "Autora de Exemplo" }),
    url: "https://loja-exemplo.com.br/blog/atual",
    datas: { publicadoEm: "2026-10-30T12:00:00-03:00", atualizadoEm: "2026-10-31T12:00:00-03:00" },
  });
  const [post, trilha] = modeloArtigo.dadosDaBusca!(c) as LD[];
  assert.equal(post["@type"], "BlogPosting");
  assert.equal(post.url, "https://loja-exemplo.com.br/blog/atual");
  assert.match(post.image, /^https:\/\/loja-exemplo\.com\.br\/_next\/image\?url=%2Fapi%2Fp%2Fmedia%2Fabc&w=1200&/);
  assert.deepEqual([post.datePublished, post.dateModified], ["2026-10-30T12:00:00-03:00", "2026-10-31T12:00:00-03:00"]);
  assert.equal(post.author.name, "Autora de Exemplo");
  assert.equal(post.publisher.name, "Loja Exemplo");
  assert.equal(post.mainEntityOfPage["@id"], post.url);
  assert.deepEqual([post.articleSection, post.wordCount, post.timeRequired], ["Dicas", 3, "PT1M"]);
  assert.equal(trilha["@type"], "BreadcrumbList");
  assert.deepEqual(trilha.itemListElement.map((i: { name: string }) => i.name), ["Início", "Blog", "Meu artigo"]);
  assert.deepEqual(modeloArtigo.dadosDaBusca!(contexto(modeloArtigo, { conteudo: {} })), []);
});

const NO_AR = {
  url: "https://loja-exemplo.com.br/blog/atual",
  datas: { publicadoEm: "2026-10-30T12:00:00-03:00", atualizadoEm: "2026-10-31T12:00:00-03:00" },
};
const comLogo = lerMarca({ nome: "Loja Exemplo", logo: "logo_1", instagram: "loja.exemplo" });

test("dado para a busca: a loja assina o artigo e o blog com o mesmo nome, logo e rede; nada em /api", () => {
  const c = contexto(modeloArtigo, {
    ...NO_AR, marca: comLogo, conteudo: corpo([p("x")]),
    moldura: { conteudo: { titulo: "Guias", titulo_destaque: "da loja" }, escondidas: [] },
  });
  const [post] = modeloArtigo.dadosDaBusca!(c) as LD[];
  const loja = {
    "@type": "Organization", "@id": "https://loja-exemplo.com.br/#loja", url: "https://loja-exemplo.com.br/", name: "Loja Exemplo",
    logo: { "@type": "ImageObject", url: "https://loja-exemplo.com.br/_next/image?url=%2Fapi%2Fp%2Fmedia%2Flogo_1&w=384&q=75" },
    sameAs: ["https://www.instagram.com/loja.exemplo/"],
  };
  assert.deepEqual(post.publisher, loja);
  assert.deepEqual(post.author, loja);
  assert.deepEqual(post.isPartOf, {
    "@type": "Blog", "@id": "https://loja-exemplo.com.br/blog#blog", name: "Guias da loja", url: "https://loja-exemplo.com.br/blog",
  });
  assert.equal(post.inLanguage, "pt-BR");
  assert.doesNotMatch(JSON.stringify(post), /"https:\/\/[^"/]+\/api\//);
  // Sem página inicial nem blog no ar, nenhum endereço que não abre.
  const [so] = modeloArtigo.dadosDaBusca!(contexto(modeloArtigo, { ...NO_AR, conteudo: corpo([p("x")]), mapa: { paginas: {}, redirecionamentos: {} } })) as LD[];
  assert.deepEqual(so.publisher, { "@type": "Organization", name: "Loja Exemplo" });
  assert.equal("isPartOf" in so, false);
});

test("dado para a busca: as perguntas do artigo, sem as marcas do texto, e só as completas", () => {
  const c = contexto(modeloArtigo, {
    ...NO_AR,
    conteudo: corpo([
      p("x"),
      { tipo: "pergunta", pergunta: "Como **comprar**?", resposta: "Pelo [catálogo](/catalogo) da {loja}." },
      { tipo: "pergunta", pergunta: "Sem resposta?", resposta: " " },
    ]),
  });
  const faq = (modeloArtigo.dadosDaBusca!(c) as LD[]).find((d) => d["@type"] === "FAQPage")!;
  assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), [["Como comprar?", "Pelo catálogo da Loja Exemplo."]]);
  const semPerguntas = modeloArtigo.dadosDaBusca!(contexto(modeloArtigo, { ...NO_AR, conteudo: corpo([p("x")]) })) as LD[];
  assert.deepEqual(semPerguntas.map((d) => d["@type"]), ["BlogPosting", "BreadcrumbList"]);
});

test("dado para a busca: vídeo com capa e data; arquivo e player; o que a página não mostra fica de fora", () => {
  const capa = { midia: "abc", alt: "capa" };
  const blocos: BlocoRico[] = [
    { tipo: "video", video: "https://loja-exemplo.com.br/v.mp4", capa, titulo: "Como chegar", texto: "Do ponto à porta" },
    { tipo: "video", video: "https://youtu.be/dQw4w9WgXcQ", capa, titulo: "" },
    { tipo: "video", video: "https://loja-exemplo.com.br/w.mp4", capa: null, titulo: "Sem capa" },
  ];
  const videos = (o: Opcoes) =>
    (modeloArtigo.dadosDaBusca!(contexto(modeloArtigo, { conteudo: corpo(blocos), ...o })) as LD[]).filter((d) => d["@type"] === "VideoObject");
  const [arquivo, player, ...resto] = videos(NO_AR);
  assert.deepEqual(resto, []);
  assert.deepEqual(
    [arquivo.name, arquivo.description, arquivo.contentUrl, arquivo.uploadDate],
    ["Como chegar", "Do ponto à porta", "https://loja-exemplo.com.br/v.mp4", NO_AR.datas.publicadoEm],
  );
  assert.match(String(arquivo.thumbnailUrl), /^https:\/\/loja-exemplo\.com\.br\/_next\/image\?.*w=1200/);
  assert.deepEqual([player.name, player.description, "contentUrl" in player], ["Meu artigo", "Meu artigo", false]);
  assert.match(String(player.embedUrl), /youtube/);
  assert.deepEqual(videos({ url: NO_AR.url }), [], "sem data o buscador recusa");
});

test("dado para a busca: a lista diz o blog e cada artigo no ar", () => {
  const c = contexto(modeloBlog, {
    marca: comLogo, url: "https://loja-exemplo.com.br/blog", caminho: "/blog",
    conteudo: { titulo: "Guias", texto: "Textos da loja" }, artigos: [artigo("/blog/outro"), artigo("/blog/pausado")],
  });
  const [blog, trilha] = modeloBlog.dadosDaBusca!(c) as LD[];
  assert.deepEqual(
    [blog["@type"], blog["@id"], blog.name, blog.description, blog.publisher.name],
    ["Blog", "https://loja-exemplo.com.br/blog#blog", "Guias", "Textos da loja", "Loja Exemplo"],
  );
  assert.deepEqual(blog.blogPost, [{
    "@type": "BlogPosting", "@id": "https://loja-exemplo.com.br/blog/outro#artigo", headline: "Título /blog/outro",
    url: "https://loja-exemplo.com.br/blog/outro", datePublished: "2026-10-31T12:00:00-03:00",
    image: "https://loja-exemplo.com.br/_next/image?url=%2Fapi%2Fp%2Fmedia%2Fabc&w=1200&q=75",
  }]);
  assert.deepEqual(trilha.itemListElement.map((i) => i.name), ["Início", "Blog"]);
  assert.deepEqual(modeloBlog.dadosDaBusca!(contexto(modeloBlog, { url: null })), []);
});

test("o cartão do link diz que é artigo, com as datas e o assunto", () => {
  const html = desenhar(modeloArtigo, { ...NO_AR, conteudo: corpo([p("x")], { categoria: 'Dicas "boas"' }) });
  for (const marca of [
    '<meta property="og:type" content="article">',
    `<meta property="article:published_time" content="${NO_AR.datas.publicadoEm}">`,
    `<meta property="article:modified_time" content="${NO_AR.datas.atualizadoEm}">`,
    '<meta property="article:section" content="Dicas &quot;boas&quot;">',
  ]) assert.ok(html.includes(marca), marca);
  assert.equal(desenhar(modeloBlog).includes("article:"), false);
});

test("sem endereço (prévia) o botão de mandar não vai ao ar; o de copiar fica", () => {
  const html = desenhar(modeloArtigo, { url: null });
  assert.doesNotMatch(html, /wa\.me\/\?text=/);
  assert.match(html, /data-copiar/);
});

test("o exemplo não aponta para página que a loja nova não tem: publicar não trava em botão", () => {
  for (const m of [modeloBlog, modeloArtigo]) {
    const caminhos = [...JSON.stringify(m.exemplo).matchAll(/"caminho":"([^"]*)"/g)].map((x) => x[1]);
    assert.deepEqual(caminhos.filter((c) => c !== "/blog"), [], m.id);
    assert.deepEqual(pendencias(m, m.exemplo, []).filter((p) => !["exemplo"].includes(p.motivo)).map((p) => p.campo), [], m.id);
  }
});

test("a quebra de linha digitada aparece na página, sempre depois de escapar", () => {
  const html = desenhar(modeloArtigo, {
    conteudo: corpo([
      p("um\n<b>"), { tipo: "citacao", texto: "dois\ntrês" },
      { tipo: "caixa", estilo: "nota", titulo: "N", itens: ["quatro\ncinco"] },
      { tipo: "pergunta", pergunta: "Q?", resposta: "seis\nsete" },
    ], { nota: "oito\nnove" }),
  });
  for (const trecho of ["um<br>&lt;b&gt;", "dois<br>três", "quatro<br>cinco", "seis<br>sete", "oito<br>nove"]) assert.ok(html.includes(trecho), trecho);
});

test("bloco sem nada escrito e item em branco não vão para a página nem para o índice", () => {
  const html = desenhar(modeloArtigo, {
    conteudo: corpo([
      { tipo: "subtitulo", texto: "  " }, p(""), { tipo: "citacao", texto: "" },
      { tipo: "tabela", cabecalho: [], linhas: [] }, { tipo: "tabela", cabecalho: [""], linhas: [[" "]] },
      { tipo: "pergunta", pergunta: "", resposta: "" },
      { tipo: "caixa", estilo: "nota", titulo: "", itens: [] }, { tipo: "caixa", estilo: "etiqueta", titulo: "", itens: [""] },
      { tipo: "lista", itens: [""] }, { tipo: "lista", itens: ["", "cheio", " "] },
      { tipo: "caixa", estilo: "nota", titulo: "T", itens: ["", "linha"] },
    ]),
  });
  const texto = /<article>[\s\S]*<\/article>/.exec(html)![0];
  assert.doesNotMatch(texto, /<(h2 id|blockquote|details|table)|class="(tabela-rolo|kraft|indice|faq)|<(p|li|ul)><\/(p|li|ul)>/);
  assert.match(texto, /<ul><li>cheio<\/li><\/ul>/);
  assert.match(texto, /<aside class="nota rv"><b class="t">T<\/b><p>linha<\/p><\/aside>/);
});

test("trilha da busca: página fora do ar entra sem endereço", () => {
  const html = desenhar(modeloArtigo, { mapa: { paginas: {}, redirecionamentos: {} }, url: "https://loja-exemplo.com.br/blog/atual" });
  const ld = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].flatMap((m) => [JSON.parse(m[1])].flat() as LD[]);
  const trilha = ld.find((o) => o["@type"] === "BreadcrumbList")!.itemListElement as { name: string; item?: string }[];
  assert.deepEqual(trilha.map((i) => [i.name, i.item]).slice(0, 2), [["Início", undefined], ["Blog", undefined]]);
});

test("nome da loja e rótulo do botão com `$&` não são expandidos pelo replace", () => {
  const nome = "Loja $& $` $' $$ Fim";
  const rotulo = "Chame $& $` $' $$";
  const html = desenhar(modeloBlog, {
    marca: lerMarca({ nome, whatsapp: "11900000001" }), caminho: "/blog",
    conteudo: { ...modeloBlog.exemplo, contato_botao: rotulo },
  });
  const comEscape = (t: string) => t.replaceAll("&", "&amp;").replaceAll("'", "&#39;");
  assert.ok(html.includes(`aria-label="${comEscape(nome)}, página inicial"`), "logo");
  assert.ok(html.includes(`aria-label="${comEscape(rotulo)} no WhatsApp"`), "botão");
  assert.deepEqual(problemasDoHtml(html), []);
});

test("link de texto para produto segue a regra do botão: só com a página de produto no ar em /produto", () => {
  const mapa = { paginas: { "/produto": "no_ar" as const }, redirecionamentos: {} };
  assert.equal(destinoNoTexto(contexto(modeloArtigo, { mapa }), "/produto/kit-1"), null, "outro modelo em /produto");
  assert.equal(destinoNoTexto(contexto(modeloArtigo, { mapa: { ...mapa, produto: "/produto" } }), "/produto/kit-1?x=1"), "/produto/kit-1?x=1");
  const mantido = { ...mapa, produto: "/produto", paginas: { ...mapa.paginas, "/catalogo": "no_ar" as const }, vistos: new Map([["/produto/kit-1", "/comprar/kit-exemplo"], ["/catalogo/meninas", "/roupas/meninas"]]) };
  assert.equal(destinoNoTexto(contexto(modeloArtigo, { mapa: mantido }), "/produto/kit-1?x=1"), "/comprar/kit-exemplo?x=1", "endereço mantido");
  assert.equal(destinoNoTexto(contexto(modeloArtigo, { mapa: mantido }), "/catalogo/meninas"), "/roupas/meninas");
});

test("abrir maior leva ao arquivo, o {loja} da mensagem vale e o cartão usa a foto de quem escreveu", () => {
  const html = desenhar(modeloArtigo, {
    conteudo: corpo([
      { tipo: "foto", foto: { midia: "abc123", alt: "Tabela de medidas" }, ampliar: true },
      p(`[Chamar](whatsapp:${encodeURIComponent("Oi {loja}")})`),
    ]),
  });
  assert.match(html, /<a href="\/api\/p\/media\/abc123" target="_blank" rel="noopener" aria-label="Abrir a foto maior: Tabela de medidas">/);
  assert.match(html, /href="https:\/\/wa\.me\/5511900000001\?text=Oi%20Loja%20Exemplo"/);

  const lista = desenhar(modeloBlog, {
    artigos: [artigo("/blog/outro", { autor: "Autora de Exemplo", autorFoto: { midia: "rosto99", alt: "rosto" } })],
    caminho: "/blog",
  });
  assert.match(miolo(lista), /class="autor-mini"><img[^>]*rosto99/);
});
