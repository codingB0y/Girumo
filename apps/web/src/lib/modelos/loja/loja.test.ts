import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "../contexto";
import { pendencias } from "../campos";
import { lerMarca } from "../marca";
import { buscaPadrao, faltaParaPublicar } from "../publicar";
import { renderPagina } from "../render";
import { lerVitrine } from "@/lib/stores/store-products";
import { problemasDoHtml, problemasDoModelo } from "../teste/conferir";
import type { Conteudo, ModoDaPagina, ProdutoNaPagina, VendaDaPagina } from "../tipos";
import { SCRIPT_DA_SACOLA } from "../sacola/script.gerado";
import { SCRIPT_DA_GAVETA } from "./gaveta";
import { modeloLoja } from "./index";

type Opcoes = Partial<ProdutoNaPagina> & { vitrine?: ProdutoNaPagina["vitrine"] };

function sku(id: string, o: Opcoes = {}): ProdutoNaPagina {
  return {
    sku: id, produto: o.produto ?? id, nome: `Peça ${id}`, slug: `peca-${o.produto ?? id}`, preco: 100, precoPromocional: null,
    temEstoque: true, fotos: [{ url: `https://fotos.exemplo.com.br/${id}.jpg`, alt: "" }], categoria: null, vitrine: lerVitrine({}), ...o,
  };
}
const link = (id: string) => `https://pagar.exemplo.com.br/r/AAAAAAAAAA:1?sku=${id}`;
const venda = (skus: string[]): VendaDaPagina => ({ sacola: "girumo_sacola_x", links: Object.fromEntries(skus.map((s) => [s, link(s)])) });

type Entrada = {
  conteudo?: Conteudo; produtos?: ProdutoNaPagina[]; venda?: VendaDaPagina | null; marca?: Record<string, unknown>; modo?: ModoDaPagina;
  escondidas?: string[];
};

const BASE: Conteudo = {
  titulo: "Chamada da loja", texto: "Texto da prateleira.", oferta_rotulo: "A partir de", oferta_valor: "{menor}", oferta_botao: "Olhar",
  destaque_titulo: "Vitrine principal", destaque_menu: "Principais", botao_comprar: "Comprar", esgotado: "Acabou", botao_zap: "Pedir na conversa",
  mensagem_compra: "Quero {produto} ({codigo})", item_um: "item", item_muitos: "itens", botao_ver: "Conhecer",
};

function contexto(e: Entrada = {}) {
  const produtos = e.produtos ?? [];
  return montarContexto({
    modelo: modeloLoja, modo: e.modo ?? "publica",
    conteudo: { ...BASE, destaque_produtos: produtos.map((p) => p.sku), ...e.conteudo },
    marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11999990000", ...e.marca }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: e.escondidas ?? [], produtos,
    venda: e.venda === undefined ? venda(produtos.map((p) => p.sku)) : e.venda,
  });
}

function html(e: Entrada = {}): string {
  const c = contexto(e);
  return renderPagina(
    { modelo: modeloLoja, contexto: c, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: c.modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
}
const corpo = (e: Entrada = {}) => modeloLoja.corpo(contexto(e));
const cartoes = (h: string) => h.match(/<li class="cartao/g)?.length ?? 0;
const botoesDeCompra = (h: string) => h.match(/data-sacola-(?:direto|por=)/g)?.length ?? 0;

test("o cadastro do modelo está certo e o exemplo só pede fotos e promessas", () => {
  assert.deepEqual(problemasDoModelo(modeloLoja), []);
  const motivos = new Set(pendencias(modeloLoja, modeloLoja.exemplo, []).map((p) => p.motivo));
  assert.deepEqual([...motivos].filter((m) => m !== "exemplo" && m !== "promessa"), []);
});

test("um produto com um SKU: um cartão, comprar direto e pôr na sacola", () => {
  const h = corpo({ produtos: [sku("101")] });
  assert.equal(cartoes(h), 1);
  assert.match(h, /data-girumo-produto="101" data-sacola-direto[^>]*>Comprar/);
  assert.match(h, /data-sacola-por="101"/);
  assert.match(h, /<b>R\$ 100<\/b>/);
  assert.deepEqual(problemasDoHtml(html({ produtos: [sku("101")] })), []);
});

const TAMANHOS = ["P", "M", "G", "GG", "XG", "XXG"];
const seis = TAMANHOS.map((t, i) => sku(`30${i}`, { produto: "9", nome: `Conjunto Azul Tamanho ${t}`, preco: 100 + i }));

test("seis variações: um cartão só, com a janela de tamanhos e um botão de compra por tamanho", () => {
  const h = corpo({ produtos: seis });
  assert.equal(cartoes(h), 1);
  assert.match(h, /<h3>Conjunto Azul<\/h3>/);
  assert.match(h, /a partir de/);
  for (const t of TAMANHOS) assert.match(h, new RegExp(`>${t}<`), t);
  assert.equal(botoesDeCompra(h), 12);
  assert.match(h, /popovertarget="e-1"/);
});

test("variação sem estoque diz que acabou e não se compra; todas sem estoque, o cartão não tem botão", () => {
  const uma = seis.map((p, i) => (i === 2 ? { ...p, temEstoque: false } : p));
  const h = corpo({ produtos: uma });
  assert.equal(botoesDeCompra(h), 10);
  assert.doesNotMatch(h, /data-sacola-por="302"/);
  assert.match(h, /Acabou/);
  const nenhuma = corpo({ produtos: seis.map((p) => ({ ...p, temEstoque: false })) });
  assert.equal(botoesDeCompra(nenhuma), 0);
  assert.doesNotMatch(nenhuma, /popovertarget="e-/);
  assert.match(nenhuma, /class="acabou">Acabou/);
});

test("promoção só numa variação: o preço cheio riscado aparece onde vale", () => {
  const h = corpo({ produtos: seis.map((p, i) => (i === 3 ? { ...p, precoPromocional: 50 } : p)) });
  assert.match(h, /<s>R\$ 103<\/s>/);
  assert.equal(h.match(/<s>R\$ 103<\/s>/g)!.length, 2);
  assert.doesNotMatch(h, /<s>R\$ 101<\/s>/);
});

test("zero produtos: a prateleira, o menu e a sacola somem", () => {
  const h = corpo({ produtos: [], conteudo: { menu: [{ texto: "Início", destino: "topo" }] } });
  assert.doesNotMatch(h, /Vitrine principal/);
  assert.doesNotMatch(h, /Principais/);
  assert.equal(cartoes(h), 0);
});

test("quarenta produtos: quarenta cartões, só a primeira foto do topo com prioridade, janelas fechadas sem carregar nada", () => {
  const muitos = Array.from({ length: 40 }, (_, i) => sku(`4${i}`, { vitrine: lerVitrine({ video: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }) }));
  const h = corpo({
    modo: "previa", produtos: muitos,
    conteudo: { oferta_foto: { exemplo: "oferta.svg", alt: "a" }, destaque_produtos: muitos.map((p) => p.sku) },
  });
  assert.equal(cartoes(h), 40);
  assert.equal(h.match(/fetchpriority="high"/g)?.length, 1);
  const pub = corpo({ produtos: muitos });
  assert.equal(pub.match(/<iframe/g)?.length, 40);
  assert.equal(pub.match(/<iframe[^>]*loading="lazy"/g)?.length, 40);
  assert.equal(pub.match(/<img(?![^>]*loading="lazy")/g), null);
});

test("escondido, fora do catálogo e sem link nunca se compram", () => {
  // Escondido e fora do catálogo não chegam ao contexto; o SKU escolhido some.
  const h = corpo({ produtos: [sku("101")], conteudo: { destaque_produtos: ["101", "999"] } });
  assert.equal(cartoes(h), 1);
  const semLink = corpo({ produtos: [sku("101")], venda: venda([]) });
  assert.equal(botoesDeCompra(semLink), 0);
});

test("sem Yampi o botão vira conversa com o produto e o código; sem WhatsApp não há botão", () => {
  const h = corpo({ produtos: [sku("101")], venda: null });
  assert.equal(botoesDeCompra(h), 0);
  assert.match(h, /href="https:\/\/wa\.me\/5511999990000\?text=Quero%20Pe%C3%A7a%20101%20\(101\)"[^>]*data-girumo-produto="101"|data-girumo-produto="101"[^>]*href="https:\/\/wa\.me/);
  assert.match(h, /Pedir na conversa/);
  const sem = corpo({ produtos: [sku("101")], venda: null, marca: { whatsapp: "" } });
  assert.doesNotMatch(sem, /wa\.me|Pedir na conversa/);
});

test("prateleira vazia some do menu e das bolhas", () => {
  const h = corpo({
    produtos: [sku("101"), sku("102")],
    conteudo: {
      destaque_produtos: ["101"],
      prateleiras: [
        { titulo: "Cheia", menu: "Menu cheia", produtos: ["102"] },
        { titulo: "Vazia", menu: "Menu vazia", bolha_nome: "Bolha vazia", produtos: ["999"] },
      ],
    },
  });
  assert.match(h, /Menu cheia/);
  assert.doesNotMatch(h, /Vazia|Menu vazia|Bolha vazia/);
  assert.match(h, /<small>1 item<\/small>/);
});

test("as marcas calculadas saem do catálogo; sem valor o texto some", () => {
  const produtos = [sku("101", { preco: 300 }), sku("102", { preco: 500 })];
  const extras = [{ produto: ["101"], pecas: "20", quantidade: "20 peças" }, { produto: ["102"], pecas: "100", quantidade: "100 peças" }];
  const h = corpo({ produtos, conteudo: { extras, nota_preco: "Menor: {menor} em {menor_nome}, {menor_quantidade}, por {menor_total}." } });
  assert.match(h, /Menor: R\$ 5 em Peça 102, 100 peças, por R\$ 500\./);
  assert.match(h, /<b>R\$ 5<\/b>/);
  const sem = corpo({ produtos: [], conteudo: { nota_preco: "Menor: {menor}." } });
  assert.doesNotMatch(sem, /Menor|\{menor|class="b-tag"/);
});

test("dentro da prateleira {menor} é o dela; {menor_prateleiras} é o das outras", () => {
  const h = corpo({
    produtos: [sku("101", { preco: 10 }), sku("102", { preco: 20 })],
    conteudo: {
      destaque_produtos: ["101"], nota_preco: "Resto desde {menor_prateleiras}.",
      prateleiras: [{ titulo: "Outra", olho: "Desde {menor}", produtos: ["102"] }],
    },
  });
  assert.match(h, /Desde R\$ 20</);
  assert.match(h, /Resto desde R\$ 20\./);
});

test("tudo que vem da loja sai escapado", () => {
  const ruim = `"><img src=x onerror=1>`;
  const h = html({
    produtos: [sku("101", { nome: ruim, vitrine: lerVitrine({ selo: ruim, idades: ruim }) })],
    conteudo: {
      titulo: ruim, nota_preco: ruim, perguntas: [{ pergunta: ruim, resposta: `[${ruim}] ${ruim}` }],
      extras: [{ produto: ["101"], quantidade: ruim, unidade: ruim }],
      loja_titulo: ruim, loja_itens: [{ texto: ruim }],
    },
  });
  assert.deepEqual(problemasDoHtml(h), []);
  assert.doesNotMatch(h, /<img src=x/);
});

test("ver o produto inteiro só com a página de produto; partes vazias somem", () => {
  const h = corpo({ produtos: [sku("101")] });
  assert.match(h, /href="[^"]*\/produto\/peca-101"[^>]*>Conhecer/);
  for (const parte of ["prova", "loja", "duvidas", "bolhas", "prateleiras", "avisos"]) {
    assert.doesNotMatch(h, new RegExp(`data-parte="${parte}"`), parte);
  }
});

test("a prova vem depois da primeira prateleira; a capa do vídeo abre a janela", () => {
  const h = corpo({
    produtos: [sku("101"), sku("102")],
    conteudo: {
      destaque_produtos: ["101"],
      prateleiras: [{ titulo: "Primeira", produtos: ["102"] }, { titulo: "Segunda", produtos: ["102"] }],
      prova_titulo: "Recados", prova_video: "https://loja.exemplo.com.br/v.mp4",
    },
  });
  const [um, recados, dois] = [">Primeira</h2>", ">Recados</h2>", ">Segunda</h2>"].map((t) => h.indexOf(t));
  assert.ok(um > 0 && um < recados && recados < dois);
  assert.match(h, /<video[^>]*preload="none"/);
});

test("a prévia mostra os botões sem destino", () => {
  const h = corpo({ modo: "previa", produtos: [sku("101")] });
  assert.match(h, /<a class="btn">Comprar<\/a>/);
});

test("publicar: título e texto na busca; sem WhatsApp há pendência", () => {
  const b = buscaPadrao({ modelo: modeloLoja, conteudo: BASE, marca: lerMarca({ nome: "Loja Exemplo" }), escondidas: [] });
  assert.equal(b.titulo, "Chamada da loja");
  assert.equal(b.descricao, "Texto da prateleira.");
  const faltas = faltaParaPublicar({
    modelo: modeloLoja, conteudo: BASE, confirmadas: [], escondidas: [], marca: lerMarca({ nome: "Loja Exemplo" }), grupos: {}, chats: [], caminhos: [],
  });
  assert.ok(faltas.some((f) => f.campo === "botao_topo" && f.motivo === "sem_destino"));
});

test("o script é JavaScript válido e não gira os destaques com movimento reduzido", () => {
  const script = modeloLoja.script!;
  assert.doesNotThrow(() => new Function(script));
  assert.match(script, /prefers-reduced-motion/);
});

test("a gaveta leva o título, a observação e o botão de voltar, escapados", () => {
  const h = corpo({ produtos: [sku("101")], conteudo: { sacola_titulo: "Meu <pedido>", sacola_nota: "Nota & tal", sacola_continuar: "Voltar" } });
  assert.match(h, /id="gs-titulo" tabindex="-1">Meu &lt;pedido&gt;<\/h2>/);
  assert.match(h, /<button type="button" class="gs-continuar" data-sacola-fechar>Voltar<\/button><p class="gs-nota">Nota &amp; tal<\/p>/);
});

test("peças só valem para o SKU do preço mostrado; o de outra variação só empresta texto", () => {
  const produtos = [sku("501", { produto: "5", nome: "Meia Lisa P", preco: 50 }), sku("502", { produto: "5", nome: "Meia Lisa G", preco: 90 })];
  const outra = corpo({
    produtos,
    conteudo: { nota_preco: "Desde {menor}.", extras: [{ produto: ["502"], pecas: "10", quantidade: "dez peças", duracao: "0:10", destaque: true }] },
  });
  assert.match(outra, /<p class="preco"><b>R\$ 50<\/b>/);
  assert.match(outra, /Desde R\$ 50\./);
  assert.match(outra, /dez peças/);
  const certa = corpo({
    produtos,
    conteudo: { extras: [{ produto: ["502"], pecas: "10", quantidade: "da outra" }, { produto: ["501"], pecas: "5" }] },
  });
  assert.match(certa, /<p class="preco"><b>R\$ 10<\/b>/);
  assert.match(certa, /da outra/);
});

const rotulos = (h: string) => [...h.matchAll(/<li><b>([^<]*)<\/b><span>/g)].map((m) => m[1]);

test("o rótulo do tamanho: espaços juntados; título que não começa com o nome aparece inteiro; Opção só se forem iguais", () => {
  const de = (...nomes: string[]) => rotulos(corpo({ produtos: nomes.map((nome, i) => sku(`60${i}`, { produto: "6", nome })) }));
  assert.deepEqual(de("Touca  Simples   Tamanho P", "Touca Simples Tamanho G"), ["P", "G"]);
  assert.deepEqual(de("X A", "X B"), ["X A", "X B"]);
  assert.deepEqual(de("Faixa Curta", "Faixa Curta Longa"), ["Faixa Curta", "Longa"]);
  assert.deepEqual(de("Laço Liso", "Laço Liso"), ["Opção 1", "Opção 2"]);
});

test("peças com ponto de milhar", () => {
  const h = corpo({ produtos: [sku("101", { preco: 2000 })], conteudo: { extras: [{ produto: ["101"], pecas: "1.000" }] } });
  assert.match(h, /<p class="preco"><b>R\$ 2<\/b>/);
});

test("o valor da etiqueta pede confirmação", () => {
  assert.ok(pendencias(modeloLoja, BASE, []).some((p) => p.campo === "oferta_valor" && p.motivo === "promessa"));
});

test("sem nenhum link de pagamento não há botão da sacola nem gaveta", () => {
  const h = corpo({ produtos: [sku("101")], venda: venda([]) });
  assert.doesNotMatch(h, /data-sacola-abrir|<dialog/);
  assert.match(corpo({ produtos: [sku("101")] }), /data-sacola-abrir[\s\S]*<dialog/);
});

test("a janela do vídeo de um produto com tamanhos vende como o cartão", () => {
  const produtos = seis.map((p) => ({ ...p, vitrine: lerVitrine({ video: "https://loja.exemplo.com.br/v.mp4" }) }));
  const janela = (e: Entrada) => /<div class="pbar">[\s\S]*?<\/div><\/div>/.exec(corpo(e))![0];
  assert.match(janela({ produtos }), /<button class="btn" type="button" popovertarget="e-1">Comprar/);
  assert.match(janela({ produtos, venda: null }), /<button class="btn zap" type="button" popovertarget="e-1">.*Pedir na conversa/);
  assert.doesNotMatch(janela({ produtos, venda: null, marca: { whatsapp: "" } }), /<button/);
});

test("o botão do destaque de envio só existe se a pergunta dele aparece", () => {
  const conteudo = { envio_titulo: "Envio", envio_botao: "Entenda", envio_pergunta: "2" };
  const perguntas = (segunda: string) => [{ pergunta: "Um?", resposta: "Sim." }, { pergunta: "Dois?", resposta: segunda }, { pergunta: "Três?", resposta: "Sim." }];
  assert.match(corpo({ conteudo: { ...conteudo, perguntas: perguntas("Sim.") } }), /data-abre="q-2"/);
  assert.doesNotMatch(corpo({ conteudo: { ...conteudo, perguntas: perguntas("Desde {menor}.") } }), /data-abre=/);
});

test("alvos de toque, menu escondido e botão da sacola sem JavaScript", () => {
  const css = modeloLoja.css;
  assert.match(css, /\.cab-gaveta ul a\{min-height:44px;/);
  assert.match(css, /\.cab-links a::after,\.endereco \.mapa::after\{[^}]*height:44px/);
  assert.match(css, /\.cab \.saco\[hidden\]\{display:grid!important;visibility:hidden\}/);
  assert.match(modeloLoja.script!, /!menu\.open \|\| !resumo\.getClientRects\(\)\.length/);
});

test("a gaveta com contas: o texto em branco cai no de sempre, o escrito pela loja vale, e o script vai na página", () => {
  const textos = (h: string) => JSON.parse(h.match(/data-sacola-textos="([^"]*)"/)![1]!.replaceAll("&quot;", '"').replaceAll("&amp;", "&")) as Record<string, string>;
  const t = textos(corpo({ produtos: [sku("101")], conteudo: { sacola_pagar: "Fechar pedido" } }));
  assert.equal(t.pagar, "Fechar pedido");
  assert.equal(t.total, "Total");
  assert.match(t.prazo!, /\{prazo\}/);
  assert.match(html({ produtos: [sku("101")] }), /girumo:opcoes/);
});

const rodapeDe = (h: string) => /<footer[\s\S]*?<\/footer>/.exec(h)?.[0] ?? "";
const POLITICAS = [{ nome: "Trocas", url: "https://loja-exemplo.com.br/trocas" }];

function comRodape(mapa: Record<string, "no_ar" | "pausada">, rotulo: string | null, modo: ModoDaPagina = "publica") {
  return rodapeDe(modeloLoja.corpo(montarContexto({
    modelo: modeloLoja, modo, conteudo: { ...BASE, ...(rotulo === null ? {} : { rodape_catalogo: rotulo }) },
    marca: lerMarca({ nome: "Loja Exemplo", politicas: POLITICAS }), lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
    mapa: { paginas: mapa, redirecionamentos: {} },
  })));
}

test("rodapé: o link para o catálogo vem antes das políticas", () => {
  const com = comRodape({ "/catalogo": "no_ar" }, "Ver o catálogo <todo>");
  assert.match(com, /<p class="rodape-link"><a href="\/s\/loja-exemplo\/catalogo">Ver o catálogo &lt;todo&gt;<\/a> · <a[^>]*>Trocas<\/a><\/p>/);
  assert.match(comRodape({}, "Ver o catálogo", "previa"), /<p class="rodape-link"><a>Ver o catálogo<\/a> · <a>Trocas<\/a><\/p>/);
});

test("rodapé: sem o texto ou sem o catálogo no ar, fica como antes", () => {
  const antes =
    '<footer data-parte="rodape"><div class="in"><p>Loja Exemplo</p><p><a href="https://loja-exemplo.com.br/trocas">Trocas</a></p></div></footer>';
  assert.equal(comRodape({ "/catalogo": "no_ar" }, null), antes);
  assert.equal(comRodape({ "/catalogo": "no_ar" }, ""), antes);
  assert.equal(comRodape({ "/catalogo": "pausada" }, "Ver o catálogo"), antes);
  assert.equal(comRodape({}, "Ver o catálogo"), antes);
});

test("os textos fixos servem a quem chama de sacola ou de carrinho", () => {
  const h = corpo({ produtos: [sku("101"), ...seis] });
  assert.match(h, /<span class="sr">Adicionar Peça 101<\/span>/);
  assert.match(h, /<span class="sr">Escolher o tamanho de Conjunto Azul<\/span>/);
  assert.match(h, /<span class="sr">Abrir o pedido<\/span>/);
  for (const texto of [SCRIPT_DA_SACOLA, SCRIPT_DA_GAVETA]) {
    assert.doesNotMatch(texto, /Produto na sacola|sacola está cheia/);
    assert.match(texto, /Produto adicionado\./);
  }
  assert.match(SCRIPT_DA_SACOLA, /Seu pedido est\S+ cheio\. Tire um produto para p\S+r outro\./);
});

test("os avisos do pedido servem a qualquer produto, e o que deu certo só é dito a quem ouve a tela", () => {
  assert.doesNotMatch(SCRIPT_DA_SACOLA, /pe\S{1,6}as\b|1 pe\S{1,6}a\b|(saiu|tirado) da sacola/);
  for (const frase of [/no pedido\./, /s\S{1,6} temos /, /saiu do pedido\./, /tirado do pedido\./]) assert.match(SCRIPT_DA_SACOLA, frase);
  const certo = new RegExp(/\|\| \(\/(.+?)\/\.test\(frase\)/.exec(SCRIPT_DA_GAVETA)![1]!);
  assert.ok(certo.test("Conjunto Azul: 2 no pedido."));
  assert.ok(certo.test("Conjunto Azul saiu do pedido."));
  assert.ok(!certo.test("Conjunto Azul: só temos 2. Ajustamos a quantidade."));
});
