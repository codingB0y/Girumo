/** A página de um produto dentro do catálogo (`cartao_abre: "aqui"`). */
import assert from "node:assert/strict";
import { test } from "node:test";

import { faltaParaPublicar, buscaPadrao } from "../publicar";
import { camposDoModelo, partesEmUso, pendencias } from "../campos";
import { montarContexto, type MapaDoContexto } from "../contexto";
import { lerMarca } from "../marca";
import { renderPagina } from "../render";
import { problemasDoHtml } from "../teste/conferir";
import type { Campo, Conteudo, ItemDeLista, ModoDaPagina, ProdutoNaPagina, Vitrine } from "../tipos";
import { CSS_DO_PRODUTO } from "./css-do-produto";
import { modeloCatalogo } from "./index";
import { PARTES_DO_PRODUTO } from "./pagina-do-produto";

const VITRINE: Vitrine = {
  resumo: "Dez camisetas sortidas.", selo: "Mais pedido", ordem: null, visivel: true, noKit: [], idades: "2 a 8 anos", video: null, nome: null, fotos: [],
};
const foto = (n: number, alt = "") => ({ url: `https://fotos.exemplo.com.br/${n}.jpg`, alt });
const produto = (n: number, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku: `10${n}`, produto: `p${n}`, nome: `Kit ${n}`, slug: `kit-${n}`, preco: 200, precoPromocional: null, temEstoque: true,
  fotos: [foto(n, `Kit ${n} aberto`)], categoria: null, vitrine: VITRINE, ...o,
});
const PRODUTOS = [1, 2, 3, 4, 5, 6].map((n) => produto(n));
const conta = (sku: string, o: ItemDeLista = {}): ItemDeLista => ({ produto: [sku], quantidade: "10 camisetas", pecas: "10", revenda: "50", ...o });
const LIGADO: Conteudo = {
  cartao_abre: "aqui",
  grupos: [{ chip: "Verão", titulo: "Pra vender no verão", texto: "Do grupo.", sub: "Desde {menor} a peça", produtos: ["101", "102", "103", "104"] }, { chip: "Festa", produtos: ["105"] }],
  extras: ["101", "102", "103", "104", "105", "106"].map((sku) => conta(sku)),
};

type Pedido = {
  conteudo?: Conteudo; produtos?: ProdutoNaPagina[]; modo?: ModoDaPagina; caminho?: string; mapa?: MapaDoContexto; escondidas?: string[]; whatsapp?: string | null;
  /** No lugar da marca inteira do exemplo. */
  marca?: Record<string, unknown>;
};
const comContexto = (filho: string | null, o: Pedido = {}) => montarContexto({
  modelo: modeloCatalogo, modo: o.modo ?? "publica", conteudo: { ...modeloCatalogo.exemplo, ...LIGADO, ...o.conteudo },
  marca: lerMarca(o.marca ?? { nome: "Loja Exemplo", whatsapp: o.whatsapp === undefined ? "11900000000" : o.whatsapp, cnpj: "00000000000191", endereco: "Rua de Exemplo, 1\nBairro Modelo", instagram: "loja.exemplo" }),
  lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: o.escondidas ?? [], produtos: o.produtos ?? PRODUTOS, filho,
  caminho: o.caminho ?? "/catalogo", mapa: o.mapa,
});
function abrir(filho: string | null, o: Pedido = {}) {
  const contexto = comContexto(filho, o);
  const inteira = renderPagina(
    { modelo: modeloCatalogo, contexto, busca: { titulo: "Catálogo", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: contexto.modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
  assert.deepEqual(problemasDoHtml(inteira), []);
  // Só o que a pessoa vê e toca: sem estilo, sem script e com o espaço preso do dinheiro virando espaço.
  return { contexto, inteira, html: inteira.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "").replace(/\u00a0/g, " ") };
}
const texto = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/ (?=[.,:;])/g, "").trim();
const trecho = (html: string, de: RegExp) => de.exec(html)?.[1] ?? "";
const mensagens = (html: string) => [...html.matchAll(/href="https:\/\/wa\.me\/\d+\?text=([^"]*)"/g)].map((m) => decodeURIComponent(m[1]!.replace(/&amp;/g, "&").replace(/\+/g, " ")));
const doProduto = (html: string) => [...html.matchAll(/<(\w+)[^>]* data-girumo-produto="([^"]*)"/g)].map((m) => `${m[1]}:${m[2]}`);
const outros = (html: string) => [...trecho(html, /<div class="outros">([\s\S]*?)<p class="sob todos">/).matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1]);
const resolver = (filho: string, o: Pedido = {}, conhecidas: string[] = []) => modeloCatalogo.resolverFilho!(comContexto(filho, o), conhecidas);

test("desligado: o produto não tem endereço no catálogo, e nada da página dele entra", () => {
  const { inteira, html } = abrir("kit-1", { conteudo: { cartao_abre: "compra" } });
  assert.equal(resolver("kit-1", { conteudo: { cartao_abre: "compra" } }), "nao_existe");
  assert.doesNotMatch(html, /k-hero|class="barra/);
  assert.ok(!inteira.includes(CSS_DO_PRODUTO));
  assert.deepEqual(modeloCatalogo.comPagina!({ conteudo: { ...LIGADO, cartao_abre: "compra" }, produtos: PRODUTOS, caminho: "/catalogo" }), []);
  assert.match(abrir(null, { conteudo: { cartao_abre: "compra" } }).html, /popovertarget="k-kit-1"/);
});

test("a lista ligada: o cartão abre a página daqui e a ficha dele some; o CSS da página só vai com ela", () => {
  const { inteira, html } = abrir(null);
  assert.equal([...html.matchAll(/<a class="ver" href="\/s\/loja-exemplo\/catalogo\/kit-\d"/g)].length, 6);
  assert.doesNotMatch(html, /popover/);
  // As cores saem calculadas: a regra que só o CSS da página tem diz se ele foi junto.
  const daPagina = CSS_DO_PRODUTO.match(/^\.lb \.x\{.*$/m)![0];
  assert.ok(!inteira.includes(daPagina));
  assert.ok(abrir("kit-1").inteira.includes(daPagina));
  // Na prévia o endereço não existe ainda: o cartão não leva a lugar nenhum.
  assert.match(abrir(null, { modo: "previa" }).html, /<a class="ver">/);
});

test("quem fica na página de compra abre a de compra ou a ficha, e não tem página aqui", () => {
  const conteudo = { na_compra: ["101"] };
  const mapa: MapaDoContexto = { paginas: { "/produto": "no_ar" }, redirecionamentos: {}, produto: "/produto" };
  assert.match(abrir(null, { conteudo }).html, /popovertarget="k-kit-1"/);
  assert.match(abrir(null, { conteudo, mapa }).html, /href="\/s\/loja-exemplo\/produto\/kit-1"/);
  assert.match(abrir(null, { conteudo, mapa }).html, /href="\/s\/loja-exemplo\/catalogo\/kit-2"/);
  assert.equal(resolver("kit-1", { conteudo }), "nao_existe");
  // Escolhido por um tamanho, vale o produto inteiro.
  const tamanhos = [produto(1), produto(2, { sku: "109", produto: "p1", slug: "kit-1" })];
  assert.equal(resolver("kit-1", { conteudo: { na_compra: ["109"] }, produtos: tamanhos }), "nao_existe");
});

test("a página com os textos de sempre: preço por peça, o pedido pelo WhatsApp e a conta da revenda", () => {
  const { html } = abrir("kit-1");
  assert.equal(trecho(html, /<header[^>]* class="k-hero"[\s\S]*?<span class="eyebrow">([^<]*)</), "Pra vender no verão · Desde R$ 20 a peça");
  // {menor} é do grupo: o produto mais barato de outro não entra.
  const barato = abrir("kit-1", { produtos: [...PRODUTOS.slice(0, 4), produto(5, { preco: 50 })] }).html;
  assert.match(barato, /Desde R\$ 20 a peça/);
  assert.match(html, /<h1>Kit 1<\/h1><p class="para"><b>Mais pedido\.<\/b><\/p>/);
  assert.deepEqual([...html.matchAll(/<span><i><\/i>([^<]*)<\/span>/g)].map((m) => m[1]), ["10 camisetas", "2 a 8 anos"]);
  assert.equal(texto(trecho(html, /<div class="linha">([\s\S]*?)<a /)), "A peça sai R$ 20 cada O kit R$ 200");
  assert.match(html, /<p class="fechado"><b>Como vem:<\/b> Dez camisetas sortidas\.<\/p>/);
  assert.equal(
    texto(trecho(html, /<div class="conta-box rv">([\s\S]*?)<\/section>/)),
    "Se você revender a R$ 50 a peça revenda sugerida pela loja Sobra por peça R$ 30 O kit se paga na 4ª peça vendida Lucro no kit R$ 300 " +
      "As outras 6 peças, depois da 4ª, são lucro. Lucro bruto: frete e taxas ficam fora da conta.",
  );
  assert.match(html, /<h2 id="pecas-t">As peças, de perto\.<\/h2><div class="bento rv">/);
  assert.equal(texto(trecho(html, /<div class="barra off" inert>([\s\S]*?)<\/a>/)), "R$ 200 o kit R$ 20 a peça · 10 camisetas Pedir");
  // Sem mensagem própria, a da ficha.
  assert.deepEqual([...new Set(mensagens(trecho(html, /<main>([\s\S]*)<footer/)))], ["Oi! Vi o Kit 1 (cód. 101) no catálogo e quero saber mais."]);
});

test("só o produto da página leva a marca dele, e o preço marcado é o do total", () => {
  const comPromocao = [produto(1, { preco: 250, precoPromocional: 200 }), ...PRODUTOS.slice(1)];
  const { html } = abrir("kit-1", { produtos: comPromocao });
  assert.deepEqual(doProduto(html), ["b:101", "a:101", "a:101"]);
  assert.match(html, /<s>R\$ 250<\/s><b data-girumo-produto="101">R\$ 200<\/b>/);
  // O cartão dos outros não a leva: quem mede contaria o interesse no produto errado.
  assert.deepEqual(outros(html), ["Kit 2", "Kit 3", "Kit 4"]);
});

test("os textos da loja, com as marcas; a palavra do produto muda o artigo e o plural", () => {
  const conteudo: Conteudo = {
    prod_botao: "Quero esse", prod_mensagem: "Quero {kit} do {produto}, {idades}, por {total} ({codigo})", prod_sob: "Abre a conversa.", prod_chip: "Fechado",
    prod_total: "O fechado", prod_vem: "Vem:", prod_cada: "{cada} sai", barra_botao: "Comprar", conta_nota: "{os_outros} {sobram} {varias} depois {do} {ordinal}. Você decide.",
    fotos_selo: "Dentro", fotos_texto: "Tamanhos de {idades}.", outros_titulo: "Do grupo", outros_link: "Os {itens} {item}s",
    paginas: [{ produto: ["101"], chamada: "Sai a {preco_peca}.", codigo: "REF-1", nome_um: "conjunto", nome_varias: "conjuntos", sobra_rotulo: "Sobra em cada" }],
    extras: [conta("101", { revenda_rotulo: "cada" })],
  };
  const { html } = abrir("kit-1", { conteudo });
  const tudo = texto(html);
  for (const frase of [
    "Mais pedido. Sai a R$ 20.", "O conjunto sai R$ 20 cada sai", "O fechado R$ 200", "Quero esse", "Abre a conversa.", "Vem: Dez camisetas", "Se você revender a R$ 50 cada", "Sobra em cada",
    "O kit se paga no 4º conjunto vendido", "Os outros 6 conjuntos depois do 4º. Você decide.", "Dentro Os conjuntos, de perto. Tamanhos de 2 a 8 anos.", "R$ 20 cada · 10 camisetas", "Do grupo", "Os 6 kits",
  ]) assert.ok(tudo.includes(frase), `${frase}\n${tudo}`);
  assert.deepEqual([...new Set(mensagens(trecho(html, /<main>([\s\S]*)<footer/)))], ["Quero 10 camisetas do Kit 1, 2 a 8 anos, por R$ 200 (REF-1)"]);
  // Palavra feminina, e a frase que a loja escreveu com ela.
  const saia = { produto: ["101"], nome_um: "saia", nome_varias: "saias", feminino: true };
  const comSaia = texto(abrir("kit-1", { conteudo: { paginas: [saia] } }).html);
  for (const frase of ["A saia sai", "Sobra por saia", "O kit se paga na 4ª saia vendida", "As outras 6 saias, depois da 4ª", "As saias, de perto."]) assert.ok(comSaia.includes(frase), `${frase}\n${comSaia}`);
  // O selo desta página vence o do produto, e o que já tem pontuação fica com a dele.
  assert.match(abrir("kit-1", { conteudo: { extras: [conta("101", { selo: "Novo" })] } }).html, /<p class="para"><b>Novo\.<\/b><\/p>/);
  assert.match(abrir("kit-1", { conteudo: { extras: [conta("101", { selo: "Chegou!" })] } }).html, /<p class="para"><b>Chegou!<\/b><\/p>/);
  // Um produto com duas linhas: vale a palavra da que tem.
  const tamanhos = [produto(1), produto(9, { produto: "p1", slug: "kit-1" }), ...PRODUTOS.slice(1)];
  const duas: ItemDeLista[] = [{ produto: ["101"], chamada: "Do primeiro." }, { produto: ["109"], nome_um: "conjunto", nome_varias: "conjuntos" }];
  assert.match(texto(abrir("kit-1", { produtos: tamanhos, conteudo: { paginas: duas } }).html), /Do primeiro\..*O conjunto sai/);
  // A palavra é da linha do produto: a do vizinho segue "peça".
  assert.match(texto(abrir("kit-2", { conteudo: { ...conteudo, extras: LIGADO.extras } }).html), /A peça sai/);
});

test("marca sem valor derruba a frase, e a mensagem volta à da ficha; marca que não existe fica como foi digitada", () => {
  const semIdade = [produto(1, { vitrine: { ...VITRINE, idades: null } }), ...PRODUTOS.slice(1)];
  const conteudo = { prod_mensagem: "Quero o de {idades}", fotos_texto: "Tamanhos de {idades}.", prod_sob: "Confira o {cnpj} e o {nada}." };
  const { html } = abrir("kit-1", { conteudo, produtos: semIdade });
  assert.doesNotMatch(html, /Tamanhos de/);
  assert.match(mensagens(trecho(html, /<main>([\s\S]*)<footer/))[0]!, /^Oi! Vi o Kit 1/);
  assert.match(html, /Confira o \{cnpj\} e o \{nada\}\./);
});

test("sem a conta: sem peças vale o total, sem revenda não há lucro, e a última peça pagando o custo não deixa outras", () => {
  const semPecas = abrir("kit-1", { conteudo: { extras: [] } }).html;
  assert.equal(texto(trecho(semPecas, /<div class="linha">([\s\S]*?)<a /)), "O kit R$ 200");
  assert.doesNotMatch(semPecas, /conta-box|aria-labelledby="conta-t"/);
  assert.equal(texto(trecho(semPecas, /<div class="barra off" inert>([\s\S]*?)<\/a>/)), "R$ 200 o kit Pedir");
  // Sem a frase da quantidade, o que o produto diz que vem.
  const comLista = [produto(1, { vitrine: { ...VITRINE, noKit: ["4 blusas", "6 shorts"] } }), ...PRODUTOS.slice(1)];
  assert.match(abrir("kit-1", { produtos: comLista, conteudo: { extras: [conta("101", { quantidade: "" })] } }).html, /<span><i><\/i>4 blusas, 6 shorts<\/span>/);
  assert.doesNotMatch(abrir("kit-1", { conteudo: { extras: [conta("101", { revenda: "" })] } }).html, /conta-box/);
  assert.doesNotMatch(abrir("kit-1", { conteudo: { extras: [conta("101", { revenda: "20" })] } }).html, /conta-box/, "sem sobra não há o que mostrar");
  const justa = texto(trecho(abrir("kit-1", { conteudo: { extras: [conta("101", { revenda: "21" })] } }).html, /<p class="nota">([^<]*)<\/p>/));
  assert.equal(justa, "Lucro bruto: frete e taxas ficam fora da conta.");
});

test("tamanhos com preços diferentes: a página diz a partir de quanto", () => {
  const tamanhos = [produto(1), produto(9, { produto: "p1", slug: "kit-1", preco: 260 })];
  assert.equal(texto(trecho(abrir("kit-1", { produtos: tamanhos }).html, /<div class="linha">([\s\S]*?)<a /)), "A peça sai a partir de R$ 20 cada O kit a partir de R$ 200");
});

test("esgotado: a etiqueta, o botão e a mensagem da ficha, sem a barra", () => {
  const produtos = [produto(1, { temEstoque: false }), ...PRODUTOS.slice(1)];
  const { html } = abrir("kit-1", { produtos, conteudo: { prod_botao: "Comprar já", prod_mensagem: "Quero por {total}" } });
  assert.match(html, /<span class="esgotado">Esgotado<\/span>/);
  assert.doesNotMatch(html, /class="barra|Comprar já/);
  assert.deepEqual([...new Set(mensagens(trecho(html, /<main>([\s\S]*)<footer/)))], ["Oi! Vi o Kit 1 (cód. 101) no catálogo e quero saber mais."]);
  assert.match(html, /<a data-girumo-produto="101"[^>]*>[\s\S]*?<span>Chamar no WhatsApp<\/span>/);
});

test("sem número na marca: nem botão, nem a frase dele, nem a barra", () => {
  const { html } = abrir("kit-1", { whatsapp: null, conteudo: { prod_sob: "Abre a conversa." } });
  assert.doesNotMatch(html, /wa\.me|btn-zap|Abre a conversa|class="barra/);
  assert.match(html, /<div class="compra">/);
});

test("vídeo: a capa e o botão no aparelho; sem vídeo, a foto do cartão; na prévia, nada que toque", () => {
  const comVideo = (video: string) => [produto(1, { vitrine: { ...VITRINE, video } }), ...PRODUTOS.slice(1)];
  const capa = { midia: "foto_da_capa", alt: "Vídeo" };
  const conteudo = { prod_video: "A loja mostra", paginas: [{ produto: ["101"], capa }] };
  const arquivo = abrir("kit-1", { produtos: comVideo("https://loja.exemplo.com.br/a.mp4"), conteudo }).html;
  const aparelho = trecho(arquivo, /<div class="phone">([\s\S]*?)<\/div>/);
  assert.match(aparelho, /<img[^>]*foto_da_capa[^>]*class="capa"|<img[^>]*class="capa"[^>]*foto_da_capa/);
  assert.match(aparelho, /data-video="https:\/\/loja\.exemplo\.com\.br\/a\.mp4" data-tipo="arquivo" data-titulo="Vídeo: Kit 1"/);
  assert.equal(texto(trecho(aparelho, /(<b>[\s\S]*)<\/button>/)), "A loja mostra Toque para ver");
  assert.match(abrir("kit-1", { produtos: comVideo("https://youtu.be/dQw4w9WgXcQ"), conteudo }).html, /data-video="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ[^"]*"/);
  const parado = abrir("kit-1", { produtos: comVideo("https://loja.exemplo.com.br/a.mp4"), conteudo, modo: "previa" });
  assert.match(parado.html, /class="play"/);
  assert.doesNotMatch(parado.inteira, /data-video=/);
  assert.doesNotMatch(parado.inteira, /<script/);
  const sem = trecho(abrir("kit-1", { conteudo }).html, /<div class="phone">([\s\S]*?)<\/div>/);
  assert.match(sem, /<img/);
  assert.doesNotMatch(sem, /<button|foto_da_capa/);
  assert.doesNotMatch(abrir("kit-1", { conteudo, produtos: [produto(1, { fotos: [] }), ...PRODUTOS.slice(1)] }).html, /class="phone"/);
});

test("as fotos: até 12, cada uma abre a janela dela; escondida, as janelas somem juntas", () => {
  const produtos = [produto(1, { fotos: Array.from({ length: 14 }, (_, i) => foto(i, i ? "" : "De frente")) }), ...PRODUTOS.slice(1)];
  const { html } = abrir("kit-1", { produtos });
  const alvos = [...html.matchAll(/popovertarget="(f-\d+)" aria-label="Ampliar/g)].map((m) => m[1]);
  assert.equal(alvos.length, 12);
  for (const id of alvos) assert.match(html, new RegExp(`<div class="lb" id="${id}" popover role="dialog"`));
  assert.match(html, /alt="De frente"/);
  assert.match(html, /alt="Kit 1, foto 2"/);
  assert.doesNotMatch(abrir("kit-1", { produtos, escondidas: ["pagina-fotos"] }).html, /class="bento|class="lb"/);
  assert.doesNotMatch(abrir("kit-1", { produtos: [produto(1, { fotos: [] }), ...PRODUTOS.slice(1)] }).html, /class="bento|class="lb"|id="pecas-t"/);
});

test("confira antes de pagar: só com título, os dados são os da marca, e sem razão social a linha não sai", () => {
  assert.doesNotMatch(abrir("kit-1").html, /class="recibo|conf-t/);
  const conteudo = { confere_titulo: "O dinheiro cai na loja.", confere_aviso: "Olhe o nome.", confere_forte: "Pessoa física não é a {loja}." };
  const quadro = (o: Conteudo) => texto(trecho(abrir("kit-1", { conteudo: { ...conteudo, ...o } }).html, /<div class="recibo rv">([\s\S]*?)<\/section>/));
  assert.equal(
    quadro({ razao_social: "Exemplo Ltda", confere_nome: "Nome no Pix" }),
    "Dados para conferir Nome no Pix Exemplo Ltda CNPJ 00.000.000/0001-91 Endereço Rua de Exemplo, 1, Bairro Modelo Instagram @loja.exemplo Olhe o nome. Pessoa física não é a Loja Exemplo.",
  );
  assert.doesNotMatch(quadro({}), /Razão social|Nome no Pix/);
  // Marca sem nenhum dado e sem aviso: fica o título, sem um quadro vazio ao lado.
  const semDados = abrir("kit-1", { marca: { nome: "Loja Exemplo" }, conteudo: { confere_titulo: "O dinheiro cai na loja." } }).html;
  assert.match(semDados, /<h2 id="conf-t">O dinheiro cai na loja\.<\/h2>/);
  assert.doesNotMatch(semDados, /class="recibo/);
});

test("os outros: três do mesmo grupo; sozinho nele, os primeiros do catálogo; quem só tem ficha não entra", () => {
  assert.deepEqual(outros(abrir("kit-3").html), ["Kit 1", "Kit 2", "Kit 4"]);
  assert.deepEqual(outros(abrir("kit-5").html), ["Kit 1", "Kit 2", "Kit 3"]);
  // O 101 e o 102 ficam na página de compra, que não está no ar: sem ela o cartão abriria uma ficha que não existe aqui.
  const { html } = abrir("kit-3", { conteudo: { na_compra: ["101", "102"] } });
  assert.deepEqual(outros(html), ["Kit 4"]);
  assert.doesNotMatch(html, /popovertarget="k-/);
  const sozinho = abrir("kit-1", { produtos: [PRODUTOS[0]!] }).html;
  assert.doesNotMatch(sozinho, /class="outros"|outros-t/);
  assert.match(html, /<p class="sob todos"><a href="\/s\/loja-exemplo\/catalogo">Ver o catálogo inteiro<\/a><\/p>/);
});

test("produto sem categoria: sem linha de cima, e não diz “Outros”", () => {
  const { html } = abrir("kit-6");
  assert.doesNotMatch(html, /Outros<|k-hero"><div class="in"><div class="texto"><span class="eyebrow"/);
  assert.match(html, /<div class="texto"><h1>Kit 6<\/h1>/);
});

test("quem vem primeiro no endereço: grupo e categoria antes do produto; sem preço ou no lugar da página inicial não há página", () => {
  const grupos = [{ chip: "Kit 2", produtos: ["101"] }];
  assert.equal((resolver("kit-2", { conteudo: { grupos } }) as { titulo: string }).titulo, "Kit 2");
  assert.match(abrir("kit-2", { conteudo: { grupos } }).html, /<div class="grupo-t"><h2>Kit 2<\/h2>/);
  const daCategoria = [produto(1, { categoria: "Kit 2" }), ...PRODUTOS.slice(1)];
  assert.doesNotMatch(abrir("kit-2", { produtos: daCategoria, conteudo: { grupos: [] } }).html, /k-hero/);
  assert.equal(resolver("kit-1", { conteudo: { mostrar_preco: false } }), "nao_existe");
  assert.match(abrir(null, { conteudo: { mostrar_preco: false } }).html, /popovertarget="k-kit-1"/);
  assert.equal(resolver("kit-1", { caminho: "/" }), "nao_existe");
  assert.equal(resolver("inventado"), "nao_existe");
  assert.equal(resolver("antiga", {}, ["antiga"]), "vazio");
});

test("produto que a loja esconde sem estoque leva à lista, no lugar de um 404", () => {
  const produtos = [produto(1, { temEstoque: false }), ...PRODUTOS.slice(1)];
  assert.equal(resolver("kit-1", { produtos, conteudo: { sem_estoque: "esconder" } }), "vazio");
  assert.equal(typeof resolver("kit-1", { produtos }), "object");
});

test("no Google: o do produto, o do modelo e o de sempre, nesta ordem, com a foto dele", () => {
  assert.deepEqual(resolver("kit-1"), {
    titulo: "Kit 1 · Loja Exemplo", descricao: "Dez camisetas sortidas.", inteiro: true, imagem: "https://fotos.exemplo.com.br/1.jpg",
  });
  const conteudo: Conteudo = {
    busca_titulo: "{produto} no atacado: {kit}", busca_descricao: "{resumo} {preco_peca} {cada}, {total} o kit.",
    paginas: [{ produto: ["102"], titulo_busca: "Camiseta de verão no atacado", descricao_busca: "Só {total}." }],
  };
  const nota = (filho: string) => { const r = resolver(filho, { conteudo }) as { titulo: string; descricao: string }; return [r.titulo, r.descricao.replace(/\u00a0/g, " ")]; };
  assert.deepEqual(nota("kit-1"), ["Kit 1 no atacado: 10 camisetas", "Dez camisetas sortidas. R$ 20 a peça, R$ 200 o kit."]);
  assert.deepEqual(nota("kit-2"), ["Camiseta de verão no atacado", "Só R$ 200."]);
  // Texto do modelo sem marca do produto repetiria o mesmo título em todos: vale o de sempre.
  assert.equal((resolver("kit-1", { conteudo: { busca_titulo: "Atacado" } }) as { titulo: string }).titulo, "Kit 1 · Loja Exemplo");
  const semNada = [produto(1, { fotos: [], vitrine: { ...VITRINE, resumo: null } })];
  assert.deepEqual(resolver("kit-1", { produtos: semNada }), {
    titulo: "Kit 1 · Loja Exemplo", descricao: "Kit 1: fotos, preço e como comprar na Loja Exemplo.", inteiro: true, imagem: null,
  });
});

test("o endereço que a loja já usa aparece no lugar do novo, na lista e nos outros", () => {
  const vistos = new Map([["/catalogo/kit-2", "/catalogo/dois"]]);
  const mapa: MapaDoContexto = { paginas: { "/catalogo": "no_ar" }, redirecionamentos: {}, produto: null, vistos };
  for (const filho of [null, "kit-1"]) assert.match(abrir(filho, { mapa }).html, /<a class="ver" href="\/s\/loja-exemplo\/catalogo\/dois"/);
});

test("quem tem página, na ordem da loja; o mapa do site e a prévia perguntam assim", () => {
  const de = (conteudo: Conteudo, produtos = PRODUTOS) => modeloCatalogo.comPagina!({ conteudo: { ...modeloCatalogo.exemplo, ...LIGADO, ...conteudo }, produtos, caminho: "/catalogo" });
  assert.deepEqual(de({}).map((p) => p.slug), ["kit-1", "kit-2", "kit-3", "kit-4", "kit-5", "kit-6"]);
  assert.deepEqual(de({ na_compra: ["102"] })[1], { slug: "kit-3", nome: "Kit 3" });
  assert.deepEqual(de({}, [produto(1, { slug: "x".repeat(115) })]), [], "endereço que não caberia");
});

test("as partes da página só valem com a opção: no editor, no que trava publicar e no texto do Google da lista", () => {
  const ids = (conteudo: Conteudo) => partesEmUso(modeloCatalogo, conteudo).map((p) => p.id).filter((id) => id.startsWith("pagina-"));
  assert.deepEqual(ids({}), []);
  assert.deepEqual(ids({ cartao_abre: "aqui" }), ["pagina-produto", "pagina-conta", "pagina-fotos", "pagina-confere", "pagina-outros"]);
  const marca = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000000" });
  const falta = (o: Conteudo, escondidas: string[] = []) => faltaParaPublicar({
    modelo: modeloCatalogo, conteudo: { ...modeloCatalogo.exemplo, ...LIGADO, prod_sob: "A loja garante.", fotos_texto: "São assim.", ...o }, marca, confirmadas: [], escondidas, grupos: {}, chats: [], caminhos: ["/catalogo"],
  }).flatMap((f) => (f.confirmar && /^(prod|fotos)_/.test(f.confirmar) ? [f.confirmar] : []));
  assert.deepEqual(falta({}), ["prod_sob", "fotos_texto"]);
  assert.deepEqual(falta({}, ["pagina-fotos"]), ["prod_sob"]);
  assert.deepEqual(falta({ cartao_abre: "compra" }), []);
  const naLista = (o: Conteudo) => pendencias(modeloCatalogo, { ...modeloCatalogo.exemplo, prod_sob: "A loja garante.", ...o }, []).some((p) => p.campo === "prod_sob");
  assert.deepEqual([naLista({}), naLista({ cartao_abre: "aqui" })], [false, true]);
  const busca = (o: Conteudo) => buscaPadrao({ modelo: modeloCatalogo, conteudo: { ...LIGADO, ...o }, marca, escondidas: [] });
  const capa = [{ produto: ["101"], capa: { midia: "capa_do_video", alt: "" } }];
  assert.deepEqual(busca({ prod_sob: "A loja garante.", confere_titulo: "O dinheiro cai na loja.", conta_titulo: "Se revender", paginas: capa }), busca({}));
});

test("nenhuma promessa sai sem a loja ter escrito", () => {
  const promessas = (campos: readonly Campo[]): string[] => campos.flatMap((c) => (c.tipo === "lista" ? promessas(c.item) : c.tipo === "texto" && c.promessa ? [c.id] : []));
  // A observação da conta é a única com texto de sempre: são os números calculados e o que fica fora deles.
  assert.deepEqual(promessas(PARTES_DO_PRODUTO.flatMap((p) => p.campos)).sort(), [
    "conta_nota", "confere_aviso", "confere_depois", "confere_forte", "confere_texto", "confere_titulo", "fotos_texto", "prod_sob",
  ].sort());
  assert.ok(promessas(camposDoModelo(modeloCatalogo).filter((c) => c.id === "grupos")).includes("sub"), "a linha do grupo costuma dizer um preço");
  const { html } = abrir("kit-1");
  assert.doesNotMatch(html, /class="lead"|class="sob"[^>]*>(?!<a)|class="av"/);
});

test("texto e nome hostis saem escapados, e a página continua sem estilo nem evento no HTML", () => {
  const RUIM = `"><b onclick=x>'`;
  const cheio = (campos: readonly Campo[]): ItemDeLista => Object.fromEntries(campos.flatMap((c): [string, ItemDeLista[string]][] => {
    if (c.tipo === "texto") return [[c.id, RUIM]];
    if (c.tipo === "lista") return [[c.id, [{ ...cheio(c.item), produto: ["101"] }] as unknown as ItemDeLista[string]]];
    return [];
  }));
  const conteudo = { ...cheio(camposDoModelo(modeloCatalogo).filter((c) => c.id !== "grupos" && c.id !== "extras")), ...LIGADO, mostrar_preco: true } as Conteudo;
  const produtos = [produto(1, { nome: RUIM, fotos: [foto(1, RUIM)], vitrine: { ...VITRINE, selo: RUIM, resumo: RUIM, idades: RUIM, video: "https://youtu.be/dQw4w9WgXcQ" } }), ...PRODUTOS.slice(1)];
  for (const modo of ["publica", "previa"] as const) {
    const { html } = abrir("kit-1", { conteudo, produtos, modo });
    assert.match(html, /k-hero/);
    assert.doesNotMatch(html, /<b onclick/);
  }
});

test("a prévia mostra a página parada: sem link, sem script e com a barra à vista", () => {
  const { inteira, html } = abrir("kit-1", { modo: "previa" });
  assert.match(html, /<div class="barra"><div class="in">/);
  assert.doesNotMatch(inteira, /<script|href="https:\/\/wa\.me/);
  assert.match(html, /<p class="sob todos"><a>Ver o catálogo inteiro<\/a><\/p>/);
  for (const parte of ["pagina-produto", "pagina-conta", "pagina-fotos", "pagina-outros"]) assert.match(html, new RegExp(`data-parte="${parte}"`));
});
