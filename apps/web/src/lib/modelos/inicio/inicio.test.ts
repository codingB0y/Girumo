import assert from "node:assert/strict";
import { test } from "node:test";

import { lerLink } from "@/lib/jornada/medidor/links";

import { comArtigosNoEnderecoNovo } from "../blog/artigos";
import { mesDeAgora, montarContexto, type EntradaDoContexto } from "../contexto";
import { lerMarca } from "../marca";
import { buscaPadrao, faltaParaPublicar } from "../publicar";
import { renderPagina } from "../render";
import { camposDoTeste } from "../teste-ab/campos";
import { problemasDoHtml, problemasDoModelo } from "../teste/conferir";
import type { ArtigoNaLista, Conteudo, ProdutoNaPagina } from "../tipos";
import { modeloInicio } from "./index";

const CHAT = "gw_aaaaaaaaaaaaaaaa";
const marca = lerMarca({
  nome: "Loja Exemplo", whatsapp: "11900000001", cnpj: "00000000000191", endereco: "Rua de Exemplo, 1\nBairro Modelo", instagram: "loja.exemplo",
});
const MAPA = {
  paginas: { "/": "no_ar", "/catalogo": "no_ar", "/blog": "no_ar", "/produto": "no_ar", "/blog/um": "no_ar" }, redirecionamentos: {}, produto: "/produto",
} as const;

const produto = (sku: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: sku, nome: `Pacote ${sku}`, slug: `pacote-${sku}`, preco: 300, precoPromocional: null, temEstoque: true,
  fotos: [{ url: "https://loja-exemplo.com.br/foto.jpg", alt: "foto" }], categoria: "Primeira linha",
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: "tamanhos variados", video: null, nome: null, fotos: [] }, ...o,
});
const PRODUTOS = [produto("a1"), produto("a2", { categoria: "Segunda linha", preco: 500 })];
const ARTIGOS: ArtigoNaLista[] = [{
  caminho: "/blog/um", titulo: "Artigo de exemplo", texto: "Resumo", categoria: "Dicas", autor: "", capa: { midia: "abc", alt: "capa" },
  publicadoEm: "2026-10-31T12:00:00-03:00", minutos: 3,
}];
const VIDEO = "https://loja-exemplo.com.br/v.mp4";

const TUDO: Conteudo = {
  ...modeloInicio.exemplo,
  chat: CHAT,
  vendidos_produtos: ["a1", "a2"],
  extras: [{ produto: ["a1"], pecas: "10" }, { produto: ["a2"], pecas: "50" }],
  videos: [{ video: VIDEO, capa: { midia: "abc", alt: "c" }, titulo: "Primeiro", produto: ["a1"], legenda: "Pacote fechado, {preco}" }],
  onde_video: VIDEO,
  mensagens: [{ foto: { midia: "abc", alt: "recado" }, nome: "Cliente" }],
};

type Opcoes = Partial<EntradaDoContexto> & { conteudo?: Conteudo };
function contexto(o: Opcoes = {}) {
  return montarContexto({
    modelo: modeloInicio, modo: "publica", conteudo: TUDO, marca, lugar: { uso: "principal", loja: "loja-exemplo" }, escondidas: [],
    produtos: PRODUTOS, venda: { sacola: "girumo_sacola_x", links: { a1: "https://pagar.loja-exemplo.com.br/r/1", a2: "https://pagar.loja-exemplo.com.br/r/2" } },
    chats: [CHAT], artigos: ARTIGOS, mapa: MAPA, caminho: "/", url: "https://loja-exemplo.com.br/", ...o,
  });
}
function desenhar(o: Opcoes = {}) {
  const c = contexto(o);
  return renderPagina(
    { modelo: modeloInicio, contexto: c, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: c.modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
}
const corpo = (html: string) => html.slice(html.indexOf("<body>"), html.indexOf("<script"));
const temParte = (html: string, id: string) => corpo(html).includes(`data-parte="${id}"`);
const OPCIONAIS = modeloInicio.partes.filter((p) => p.podeEsconder).map((p) => p.id);
/** As seções na ordem, com o fundo de cada uma, e o rodapé. */
const fundos = (html: string): string[] =>
  [...corpo(html).matchAll(/<(?:section|header|footer)[^>]*class="[^"]*\bfundo-(escuro|papel|branco)\b/g)].map((m) => m[1]!);
const semRepetir = (html: string) => fundos(html).every((f, i, todos) => i === 0 || f !== todos[i - 1]);

test("cadastro do modelo certo e todas as partes pedidas", () => {
  assert.deepEqual(problemasDoModelo(modeloInicio), []);
  for (const id of ["topo", "chamada", "categorias", "vendidos", "videos", "prova", "confere", "atendimento", "onde", "perguntas", "blog", "fecho", "rodape"]) {
    assert.ok(modeloInicio.partes.some((p) => p.id === id), id);
  }
  assert.equal(modeloInicio.blog, "bloco");
  assert.equal(modeloInicio.catalogoInteiro, true);
});

test("loja com tudo: cada parte aparece, o HTML passa na CSP e nenhum fundo se repete", () => {
  const html = desenhar();
  assert.deepEqual(problemasDoHtml(html), []);
  for (const p of modeloInicio.partes) if (p.id !== "gaveta") assert.ok(temParte(html, p.id), p.id);
  assert.deepEqual(fundos(html), ["escuro", "papel", "branco", "papel", "branco", "escuro", "branco", "papel", "branco", "escuro", "branco"]);
  assert.ok(html.includes('class="gs gs-c"'), "gaveta");
  assert.ok(html.includes("data-girumo-chat-inline"), "chat no bloco");
});

test("esconder qualquer parte, uma de cada vez e duas de cada vez, não deixa buraco nem fundo repetido", () => {
  for (const a of OPCIONAIS) {
    for (const b of OPCIONAIS) {
      const escondidas = [...new Set([a, b])];
      const html = desenhar({ escondidas });
      for (const id of escondidas) assert.ok(!temParte(html, id), `${id} escondida`);
      assert.ok(semRepetir(html), `${escondidas}: ${fundos(html)}`);
      assert.ok(!/<section[^>]*>\s*(?:<div class="in">)?\s*(?:<\/div>)?\s*<\/section>/.test(html), `seção vazia com ${escondidas}`);
    }
  }
});

test("todas as combinações de parte escondida: nenhum fundo repetido e o menu só aponta para o que existe", () => {
  const conteudo: Conteudo = {
    ...TUDO,
    menu: [
      { texto: "Topo", destino: "topo" }, { texto: "Produtos", destino: "produtos" }, { texto: "Loja", destino: "loja" }, { texto: "Dúvidas", destino: "duvidas" },
    ],
  };
  const fora = OPCIONAIS.filter((id) => id !== "avisos" && id !== "barra");
  for (let mascara = 0; mascara < 1 << fora.length; mascara++) {
    const escondidas = fora.filter((_v, i) => mascara & (1 << i));
    const html = desenhar({ conteudo, escondidas });
    assert.ok(semRepetir(html), `${escondidas}: ${fundos(html)}`);
    for (const [, alvo] of corpo(html).matchAll(/href="#([a-z][a-z0-9-]*)"/g)) {
      if (alvo === "atendimento") continue;
      assert.ok(html.includes(` id="${alvo}"`), `#${alvo} sem destino com ${escondidas}`);
    }
  }
});

test("o mínimo possível: só cabeçalho, chamada e rodapé", () => {
  const html = desenhar({ escondidas: OPCIONAIS });
  assert.deepEqual(fundos(html), ["escuro", "branco"]);
  for (const id of ["topo", "chamada", "rodape"]) assert.ok(temParte(html, id), id);
  for (const id of OPCIONAIS) assert.ok(!temParte(html, id), id);
  assert.deepEqual(problemasDoHtml(html), []);
});

test("loja sem produto, sem chat, sem endereço e sem artigo: os blocos somem em vez de prometer", () => {
  const semNada = desenhar({
    conteudo: { ...modeloInicio.exemplo }, produtos: [], venda: { sacola: "girumo_sacola_x", links: {} }, chats: [], artigos: [],
    marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" }),
  });
  for (const id of ["categorias", "vendidos", "videos", "prova", "onde", "blog"]) assert.ok(!temParte(semNada, id), id);
  assert.ok(!semNada.includes('class="gs gs-c"'));
  assert.ok(!corpo(semNada).includes("data-girumo-chat-inline"));
  assert.ok(temParte(semNada, "atendimento"), "sem chat o bloco vira WhatsApp");
  assert.match(corpo(semNada), /href="https:\/\/wa\.me\/5511900000001/);
  assert.ok(semRepetir(semNada), `${fundos(semNada)}`);
});

test("sem WhatsApp e sem chat, o bloco de atendimento some", () => {
  const html = desenhar({ chats: [], marca: lerMarca({ nome: "Loja Exemplo" }) });
  assert.ok(!temParte(html, "atendimento"));
});

test("preço, peça e totais saem da tabela; marca sem valor apaga o texto", () => {
  const html = desenhar({ conteudo: { ...TUDO, nota_preco: "Desde {menor} em {menor_nome}, {menor_total}." } });
  assert.match(corpo(html), /R\$ 10/); // 500 / 50
  assert.match(corpo(html), /R\$ 30<\/b>/); // 300 / 10
  assert.match(corpo(html), /Desde R\$ 10 em Pacote a2, R\$ 500\./);
  assert.match(corpo(html), /Pacote fechado, R\$ 300/);
  const semPreco = desenhar({ conteudo: { ...TUDO, nota_preco: "Desde {menor}.", extras: [] } });
  assert.ok(!corpo(semPreco).includes("Desde "));
});

test("produto sem estoque diz que acabou; sem link de pagamento vira WhatsApp", () => {
  const semEstoque = desenhar({ produtos: [produto("a1", { temEstoque: false }), produto("a2")] });
  assert.match(corpo(semEstoque), /class="acabou"/);
  const semLink = desenhar({ venda: { sacola: "girumo_sacola_x", links: {} } });
  assert.match(corpo(semLink), /class="btn-compra vend-btn zap"[^>]*href="https:\/\/wa\.me/);
});

test("categorias: contadas do catálogo, com link, e só com a página de catálogo no ar", () => {
  const html = desenhar();
  assert.match(corpo(html), /href="\/catalogo\/primeira-linha"><b>Primeira linha<\/b><small>1 produto<\/small>/);
  const semCatalogo = desenhar({ mapa: { paginas: { "/": "no_ar" }, redirecionamentos: {} } });
  assert.ok(!temParte(semCatalogo, "categorias"));
  assert.ok(temParte(semCatalogo, "vendidos"));
});

test("vídeo não carrega sozinho: nenhum <video> nem <iframe> no HTML", () => {
  const html = desenhar({ conteudo: { ...TUDO, onde_video: "https://www.youtube.com/watch?v=aaaaaaaaaaa" } });
  assert.ok(!/<(video|iframe)\b/.test(corpo(html)));
  assert.match(corpo(html), /data-tipo="youtube"|data-tipo="arquivo"/);
});

test("endereço dos Dados da loja e o mapa só num link", () => {
  const html = desenhar();
  assert.match(corpo(html), /<b>Rua de Exemplo, 1<\/b>/);
  assert.match(corpo(html), /href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Rua%20de%20Exemplo%2C%201%2C%20Bairro%20Modelo"/);
  assert.ok(!/<iframe|maps\.googleapis/.test(html));
});

test("confiança no Pix: CNPJ dos Dados da loja", () => {
  const html = desenhar();
  assert.match(corpo(html), /00\.000\.000\/0001-91/);
});

test("blog só com artigo publicado", () => {
  assert.match(corpo(desenhar()), /class="post-card rv" href="\/blog\/um"/);
  assert.ok(!temParte(desenhar({ artigos: [] }), "blog"));
});

test("dado estruturado Store e FAQPage, sem deixar texto fechar o script", () => {
  const html = desenhar({ conteudo: { ...TUDO, perguntas: [{ pergunta: "</script><b>?", resposta: "Sim" }] } });
  const blocos = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!) as Record<string, unknown>);
  assert.deepEqual(blocos.map((b) => b["@type"]), ["Store", "WebSite", "FAQPage"]);
  assert.equal(blocos[0]!.name, "Loja Exemplo");
  assert.ok(!html.includes("</script><b>?"));
});

test("busca: o nome do site e a loja no endereço da própria página, com logo e foto que o robô pode abrir", () => {
  const dados = (o: Opcoes) => modeloInicio.dadosDaBusca!(contexto(o)) as Record<string, unknown>[];
  const comFotos = { conteudo: { ...TUDO, foto_capa: { midia: "abc", alt: "Loja" } }, marca: { ...marca, logo: "logo_1" } };
  const [loja, site] = dados(comFotos);
  assert.deepEqual(site, {
    "@context": "https://schema.org", "@type": "WebSite", url: "https://loja-exemplo.com.br/", name: "Loja Exemplo", inLanguage: "pt-BR",
    publisher: { "@id": "https://loja-exemplo.com.br/#loja" },
  });
  assert.equal(loja!["@id"], "https://loja-exemplo.com.br/#loja");
  assert.equal(loja!.logo, "https://loja-exemplo.com.br/_next/image?url=%2Fapi%2Fp%2Fmedia%2Flogo_1&w=384&q=75");
  assert.equal(loja!.image, "https://loja-exemplo.com.br/_next/image?url=%2Fapi%2Fp%2Fmedia%2Fabc&w=1200&q=75");
  assert.deepEqual(dados({ marca: lerMarca(null), escondidas: ["perguntas"] }).map((b) => b["@type"]), ["Store"], "site sem nome não se anuncia");
});

test("busca: a loja com razão social, descrição da página, endereço separado e o link do mapa", () => {
  const loja = (o: Opcoes, descricao?: string) => modeloInicio.dadosDaBusca!(contexto(o), descricao)[0] as Record<string, unknown>;
  const cidade = { ...marca, endereco: "Rua de Exemplo, 1\nBairro Modelo, Cidade Exemplo (SP)" };
  const mapa = { tipo: "url", url: "https://www.google.com/maps/search/?api=1&query=Loja%20Exemplo" } as const;
  const completa = loja({ marca: cidade, conteudo: { ...TUDO, razao_social: "Razão Exemplo Ltda", endereco_complemento: "CEP 01000-000", mapa } }, "Roupa para revender");
  assert.equal(completa["@type"], "Store");
  assert.equal(completa.legalName, "Razão Exemplo Ltda");
  assert.equal(completa.description, "Roupa para revender");
  assert.equal(completa.hasMap, mapa.url);
  assert.deepEqual(completa.address, {
    "@type": "PostalAddress", streetAddress: "Rua de Exemplo, 1, Bairro Modelo", addressLocality: "Cidade Exemplo", addressRegion: "SP", postalCode: "01000-000", addressCountry: "BR",
  });

  // Sem link escrito, o mapa é a busca do endereço, a mesma da página. Link que não é endereço de fora não vira mapa.
  const semLink = loja({ conteudo: { ...TUDO, mapa: null } });
  assert.match(String(semLink.hasMap), /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Rua%20de%20Exemplo/);
  assert.ok(desenhar({ conteudo: { ...TUDO, mapa: null } }).includes(`href="${String(semLink.hasMap).replace(/&/g, "&amp;")}"`));
  assert.ok(!("hasMap" in loja({ conteudo: { ...TUDO, mapa: { tipo: "pagina", caminho: "/catalogo" } } })));
  assert.ok(!("hasMap" in loja({ marca: { ...marca, endereco: null } })), "sem endereço");
  const vazia = loja({ conteudo: { ...TUDO, razao_social: "" } });
  assert.ok(!("legalName" in vazia) && !("description" in vazia));
});

test("busca: loja que se diz atacado, no nome ou na descrição, é loja de atacado", () => {
  const tipo = (nome: string, descricao?: string) => (modeloInicio.dadosDaBusca!(contexto({ marca: { ...marca, nome } }), descricao)[0] as Record<string, unknown>)["@type"];
  for (const [nome, descricao] of [["Atacado Exemplo", ""], ["Loja Exemplo", "Atacadista de roupa"], ["Loja Exemplo", "Roupa no atacado"]] as const) assert.equal(tipo(nome, descricao), "WholesaleStore");
  for (const [nome, descricao] of [["Loja Exemplo", undefined], ["Loja Exemplo", "Roupa para a família"], ["Desatacado", ""]] as const) assert.equal(tipo(nome, descricao), "Store");
});

test("busca: a descrição do dado estruturado é a que a página mostra ao buscador", () => {
  const c = contexto();
  const html = renderPagina(
    { modelo: modeloInicio, contexto: c, busca: { titulo: "x", descricao: 'Atacado de roupa "boa"', imagem: null, indexar: true, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
  assert.ok(html.includes('<meta name="description" content="Atacado de roupa &quot;boa&quot;">'));
  const loja = JSON.parse(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/.exec(html)![1]!) as Record<string, unknown>;
  assert.equal(loja.description, 'Atacado de roupa "boa"');
  assert.equal(loja["@type"], "WholesaleStore");
});

test("busca: título e descrição dos campos da chamada", () => {
  const b = buscaPadrao({ modelo: modeloInicio, conteudo: { titulo: "Um título", titulo_destaque: "aqui", texto: "Uma descrição" }, marca, escondidas: [] });
  assert.equal(b.titulo, "Um título aqui");
  assert.equal(b.descricao, "Uma descrição");
});

test("publicar: link para página que não existe trava, chat que não existe também", () => {
  const faltas = faltaParaPublicar({
    modelo: modeloInicio, conteudo: { ...TUDO, botao_destino: { tipo: "pagina", caminho: "/sumiu" }, chat: "gw_bbbbbbbbbbbbbbbb" },
    confirmadas: [], escondidas: [], marca, grupos: {}, chats: [CHAT], caminhos: ["/"],
  }).filter((f) => f.motivo === "sem_destino");
  assert.deepEqual(faltas.map((f) => f.campo).sort(), ["botao_destino", "chat"]);
});

test("teste A/B: título e botão da chamada, nada depois do atendimento", () => {
  const t = camposDoTeste(modeloInicio, []);
  assert.ok(t.ok);
  if (!t.ok) return;
  const partes = new Set(t.campos.map((c) => c.parte));
  for (const id of ["atendimento", "onde", "perguntas", "blog", "fecho", "barra"]) assert.ok(!partes.has(id), id);
  assert.ok(t.campos.some((c) => c.campo === "titulo"));
  assert.ok(t.campos.some((c) => c.campo === "botao"));
});

test("prévia: sem vídeo, sem chat de verdade e sem link", () => {
  const html = desenhar({ modo: "previa" });
  assert.deepEqual(problemasDoHtml(html), []);
  assert.ok(!html.includes("data-girumo-chat-inline"));
  assert.ok(!html.includes("data-video="));
});

test("busca: marcas resolvidas ou o texto some; nada de marca no título", () => {
  const b = buscaPadrao({
    modelo: modeloInicio, marca, escondidas: [],
    conteudo: { titulo: "**Forte** na {loja}", titulo_destaque: "desde {menor}", texto: "Veja o [catálogo](/catalogo) da {loja}" },
  });
  assert.equal(b.titulo, "Forte na Loja Exemplo");
  assert.equal(b.descricao, "Veja o catálogo da Loja Exemplo");
});

test("chat no botão: nada aberto na página, só de onde carregar; sem escolher, ou em 'pagina', o HTML é o mesmo, byte a byte", () => {
  const hoje = desenhar();
  assert.equal(desenhar({ conteudo: { ...TUDO, chat_abre: "pagina" } }), hoje);
  const conteudo: Conteudo = { ...TUDO, chat_abre: "botao" };
  const html = corpo(desenhar({ conteudo }));
  assert.deepEqual(problemasDoHtml(desenhar({ conteudo })), []);
  assert.doesNotMatch(html, /data-girumo-chat-inline|class="chat"|reserva/);
  assert.match(html, new RegExp(`<div hidden data-chat="${CHAT}" data-src="[^"]*/chat/w\\.js"></div><a class="btn-l btn-wa" href="https://wa\\.me/[^"]*" data-girumo-chat-abrir`));
  const abrem = (t: string) => t.match(/data-girumo-chat-abrir="" data-girumo-chat-contexto="[^"]*"/g);
  assert.deepEqual(abrem(html), abrem(corpo(hoje)));
  assert.doesNotMatch(corpo(desenhar({ conteudo, chats: [] })), /data-chat|data-src/);
  assert.match(desenhar({ modo: "previa" }), /data-chat-aqui/);
  assert.doesNotMatch(desenhar({ modo: "previa", conteudo }), /data-chat-aqui/);
});

const topoDe = (html: string) => /<header class="cab"[\s\S]*?<\/header>/.exec(html)![0];

test("cabeçalho: os botões de conversa abrem o chat publicado, também sem WhatsApp", () => {
  const semZap = topoDe(desenhar({ marca: lerMarca({ nome: "Loja Exemplo" }) }));
  assert.match(semZap, /aria-label="Conversar com a loja" class="cab-zap" href="#atendimento" data-girumo-chat-abrir/);
  assert.match(semZap, /class="cab-zap-largo" href="#atendimento" data-girumo-chat-abrir/);
  const comZap = topoDe(desenhar());
  assert.match(comZap, /class="cab-zap" href="https:\/\/wa\.me\/5511900000001\?text=Ol%C3%A1!%20Estou%20no%20site[^"]*" data-girumo-chat-abrir/);
  const semChat = topoDe(desenhar({ chats: [] }));
  assert.match(semChat, /aria-label="Conversar pelo WhatsApp" class="cab-zap"/);
  assert.ok(!semChat.includes("data-girumo-chat"));
});

test("Pix: o recebedor nunca é o nome fantasia; sem recebedor e sem CNPJ o quadro some", () => {
  const bloco = (html: string) => /<section[^>]*data-parte="confere"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  const semNome = bloco(desenhar());
  assert.ok(!semNome.includes("Quem recebe"));
  assert.match(semNome, /CNPJ/);
  assert.match(bloco(desenhar({ conteudo: { ...TUDO, recebedor: "Exemplo Comércio Ltda" } })), /<dd class="ok">Exemplo Comércio Ltda<\/dd>/);
  assert.match(bloco(desenhar({ conteudo: { ...TUDO, razao_social: "Razão Exemplo Ltda" } })), /<dd class="ok">Razão Exemplo Ltda<\/dd>/);
  assert.equal(bloco(desenhar({ marca: lerMarca({ nome: "Loja Exemplo" }) })), "");
  const faltas = faltaParaPublicar({ modelo: modeloInicio, conteudo: TUDO, confirmadas: [], escondidas: [], marca, grupos: {}, chats: [CHAT], caminhos: ["/", "/catalogo"] });
  assert.ok(faltas.some((f) => f.confirmar === "confere_texto"));
});

test("cartão nunca fica sem ação: sem página de produto e sem WhatsApp, chat ou o aviso", () => {
  const produtos = [produto("a1", { produto: "x" }), produto("a2", { produto: "x" })];
  const sem = { produtos, mapa: { paginas: { "/": "no_ar" as const }, redirecionamentos: {} }, marca: lerMarca({ nome: "Loja Exemplo" }) };
  const cartao = (o: Opcoes) => /<li class="vend[\s\S]*?<\/li>/.exec(desenhar(o))![0];
  assert.match(cartao(sem), /class="btn-compra vend-btn zap" href="#atendimento" data-girumo-chat-abrir/);
  assert.match(cartao({ ...sem, chats: [] }), /<p class="acabou">Indisponível<\/p>/);
});

test("atendimento escondido sem WhatsApp: publicar trava, porque os outros botões sumiriam", () => {
  const faltas = (marcaDaLoja: typeof marca, escondidas: string[]) =>
    faltaParaPublicar({ modelo: modeloInicio, conteudo: TUDO, confirmadas: [], escondidas, marca: marcaDaLoja, grupos: {}, chats: [CHAT], caminhos: ["/", "/catalogo"] })
      .filter((f) => f.motivo === "sem_destino").map((f) => f.campo);
  assert.deepEqual(faltas(lerMarca({ nome: "Loja Exemplo" }), ["atendimento"]), ["chat"]);
  assert.deepEqual(faltas(lerMarca({ nome: "Loja Exemplo" }), []), []);
  assert.deepEqual(faltas(marca, ["atendimento"]), []);
});

test("aria-labelledby só quando o título existe", () => {
  const html = desenhar({ conteudo: { ...TUDO, categorias_titulo: "", vendidos_titulo: "", videos_titulo: "", onde_titulo: "" } });
  for (const [, id] of corpo(html).matchAll(/aria-labelledby="([^"]+)"/g)) assert.ok(html.includes(` id="${id}"`), id);
});

test("a gaveta é a das contas", () => {
  assert.match(desenhar(), /<dialog class="gs gs-c"/);
});

/* Prateleiras da Loja no bloco de categorias */

const LOJA_NO_AR = {
  caminho: "/loja",
  escondidas: [],
  conteudo: {
    destaque_menu: "Mais levados", destaque_produtos: ["a1"],
    prateleiras: [
      { titulo: "Linha de frio", menu: "Inverno", bolha_nome: "Frio da {loja}", produtos: ["a2", "a3"] },
      { titulo: "Sem estoque", produtos: ["z"] },
      { titulo: "Calor & praia", produtos: ["a1"] },
    ],
  },
};
const DA_LOJA = [...PRODUTOS, produto("a3"), produto("z", { temEstoque: false })];
const COM_LOJA = { paginas: { ...MAPA.paginas, "/loja": "no_ar" }, redirecionamentos: {}, produto: "/produto" } as const;
const blocoDasCategorias = (html: string) => /<nav class="cats"[\s\S]*?<\/nav>/.exec(corpo(html))?.[0] ?? "";
const itensDoBloco = (html: string) =>
  [...blocoDasCategorias(html).matchAll(/<a(?: href="([^"]*)")?><b>([^<]*)<\/b><small>([^<]*)<\/small><\/a>/g)].map((m) => [m[1] ?? "", m[2], m[3]]);

test("Loja no ar com duas prateleiras à venda: nome, quantidade e link na altura de cada uma", () => {
  const html = desenhar({ loja: LOJA_NO_AR, mapa: COM_LOJA, produtos: DA_LOJA });
  assert.deepEqual(itensDoBloco(html), [
    ["/loja#destaque", "Mais levados", "1 produto"],
    ["/loja#p-1", "Frio da Loja Exemplo", "2 produtos"],
    ["/loja#p-3", "Calor &amp; praia", "1 produto"],
  ]);
  assert.deepEqual(problemasDoHtml(html), []);
});

test("destaque_bolha dá o nome da prateleira principal no bloco; vazio, vale o de hoje", () => {
  const nomes = (destaque_bolha?: string) => {
    const loja = { ...LOJA_NO_AR, conteudo: { ...LOJA_NO_AR.conteudo, ...(destaque_bolha === undefined ? {} : { destaque_bolha }) } };
    return itensDoBloco(desenhar({ loja, mapa: COM_LOJA, produtos: DA_LOJA })).map((i) => i[1]);
  };
  assert.equal(nomes("Da {loja}, {mes}")[0], `Da Loja Exemplo, ${mesDeAgora()}`);
  assert.equal(nomes("")[0], "Mais levados");
  assert.equal(nomes()[0], "Mais levados");
});

test("as prateleiras valem mesmo sem a página de catálogo no ar", () => {
  const mapa = { paginas: { "/": "no_ar", "/loja": "no_ar" }, redirecionamentos: {} } as const;
  assert.equal(itensDoBloco(desenhar({ loja: LOJA_NO_AR, mapa, produtos: DA_LOJA })).length, 3);
});

test("na prévia as prateleiras aparecem sem link", () => {
  const itens = itensDoBloco(desenhar({ modo: "previa", loja: LOJA_NO_AR, mapa: undefined, produtos: DA_LOJA }));
  assert.deepEqual(itens.map((i) => i[0]), ["", "", ""]);
  assert.equal(itens.length, 3);
});

test("menos de duas prateleiras à venda, sem Loja ou Loja fora do ar: as categorias de sempre", () => {
  const deSempre = blocoDasCategorias(desenhar({ produtos: DA_LOJA }));
  assert.match(deSempre, /href="\/catalogo\/primeira-linha"/);
  const uma = { ...LOJA_NO_AR, conteudo: { destaque_menu: "Mais levados", destaque_produtos: ["a1"], prateleiras: [{ titulo: "Sem estoque", produtos: ["z"] }] } };
  assert.equal(blocoDasCategorias(desenhar({ loja: uma, mapa: COM_LOJA, produtos: DA_LOJA })), deSempre);
  assert.equal(blocoDasCategorias(desenhar({ loja: null, mapa: COM_LOJA, produtos: DA_LOJA })), deSempre);
  assert.equal(blocoDasCategorias(desenhar({ loja: LOJA_NO_AR, produtos: DA_LOJA })), deSempre, "o mapa não tem /loja no ar");
});

test("sem a Loja, o bloco de categorias é o de antes, letra por letra", () => {
  assert.equal(
    blocoDasCategorias(desenhar()),
    '<nav class="cats" aria-label="Categorias"><a href="/catalogo/primeira-linha"><b>Primeira linha</b><small>1 produto</small></a>' +
      '<a href="/catalogo/segunda-linha"><b>Segunda linha</b><small>1 produto</small></a></nav>',
  );
});

/* Os artigos que a loja escolhe para o bloco do blog */

const artigo = (slug: string): ArtigoNaLista => ({ ...ARTIGOS[0]!, caminho: `/blog/${slug}`, titulo: `Artigo ${slug}` });
/** Do mais novo para o mais velho, como o blog entrega. */
const CINCO = ["e", "d", "c", "b", "a"].map(artigo);
const COM_CINCO = { paginas: { ...MAPA.paginas, ...Object.fromEntries(CINCO.map((a) => [a.caminho, "no_ar" as const])) }, redirecionamentos: {}, produto: "/produto" };
const escolhe = (...caminhos: string[]) => ({ ...TUDO, artigos: caminhos.map((caminho) => ({ artigo: { tipo: "pagina" as const, caminho } })) });
const noBloco = (o: Parameters<typeof desenhar>[0]) => [...corpo(desenhar({ artigos: CINCO, mapa: COM_CINCO, ...o })).matchAll(/<h3>Artigo ([a-e])<\/h3>/g)].map((m) => m[1]);

test("blog: os artigos escolhidos, na ordem da loja", () => {
  assert.deepEqual(noBloco({ conteudo: escolhe("/blog/a", "/blog/c", "/blog/b") }), ["a", "c", "b"]);
});

test("blog: o que falta para três é o mais novo, sem repetir", () => {
  assert.deepEqual(noBloco({ conteudo: escolhe("/blog/d") }), ["d", "e", "c"]);
  assert.deepEqual(noBloco({ conteudo: escolhe("/blog/a", "/blog/a") }), ["a", "e", "d"]);
});

test("blog: o que falta é o mais novo de cada assunto, e só depois os mais novos", () => {
  const de = (assuntos: string[], ...escolhidos: string[]) =>
    noBloco({ artigos: CINCO.map((a, i) => ({ ...a, categoria: assuntos[i]! })), ...(escolhidos.length ? { conteudo: escolhe(...escolhidos) } : {}) });
  assert.deepEqual(de(["Vendas", "Vendas", "Estoque", " vendas ", "Loja"]), ["e", "c", "a"]);
  // Só dois assuntos: o terceiro é o mais novo que sobrou.
  assert.deepEqual(de(["Vendas", "Vendas", "Estóque", "Vendas", "estoque"]), ["e", "c", "d"]);
  // O assunto que a loja já escolheu não se repete enquanto houver outro.
  assert.deepEqual(de(["Vendas", "Estoque", "Vendas", "Loja", "Loja"], "/blog/c"), ["c", "d", "b"]);
  assert.deepEqual(de(["", "", "", "", ""]), ["e", "d", "c"]);
});

test("blog: artigo fora do ar, página que não é artigo, outro destino e item vazio não contam", () => {
  const conteudo: Conteudo = {
    ...TUDO,
    artigos: [
      { artigo: { tipo: "pagina", caminho: "/blog/rascunho" } }, { artigo: { tipo: "pagina", caminho: "/catalogo" } },
      { artigo: { tipo: "url", url: "https://loja-exemplo.com.br/" } }, {},
    ],
  };
  assert.deepEqual(noBloco({ conteudo }), ["e", "d", "c"]);
});

test("blog: sem escolher nada, o HTML é o mesmo, byte a byte", () => {
  const semCampo = desenhar({ artigos: CINCO, mapa: COM_CINCO });
  assert.equal(desenhar({ artigos: CINCO, mapa: COM_CINCO, conteudo: { ...TUDO, artigos: [] } }), semCampo);
  assert.deepEqual(noBloco({}), ["e", "d", "c"]);
});

test("blog: artigo que mudou de endereço continua escolhido", () => {
  const mapa = { ...COM_CINCO, redirecionamentos: { "/blog/velho": "/blog/a" } };
  assert.deepEqual(noBloco({ conteudo: escolhe("/blog/velho"), mapa }), ["a", "e", "d"]);
  // A prévia não tem o mapa: quem segue o endereço é o editor, antes de montar.
  const conteudo = comArtigosNoEnderecoNovo(escolhe("/blog/velho"), mapa.redirecionamentos);
  assert.deepEqual(noBloco({ modo: "previa", mapa: undefined, conteudo }), ["a", "e", "d"]);
});

test("blog: a prévia mostra os mesmos artigos da página", () => {
  assert.deepEqual(noBloco({ modo: "previa", mapa: undefined, conteudo: escolhe("/blog/b") }), ["b", "e", "d"]);
});

/* O que o botão de compra dos escolhidos faz */

const botoes = (o: Opcoes = {}) => [...corpo(desenhar(o)).matchAll(/<a[^>]*class="btn-compra vend-btn[^"]*"[^>]*>/g)].map((m) => m[0]);
const ABRE_PRODUTO: Conteudo = { ...TUDO, botao_comprar_abre: "produto" };

test("botão de compra: sem escolher, ou em 'carrinho', o HTML é o mesmo, byte a byte", () => {
  const hoje = desenhar();
  assert.equal(desenhar({ conteudo: { ...TUDO, botao_comprar_abre: "carrinho" } }), hoje);
  assert.match(botoes()[0]!, /data-girumo-evento="sacola"/);
});

test("botão de compra em 'produto': o mesmo link da foto, sem sacola e sem contar como posto no carrinho", () => {
  const html = corpo(desenhar({ conteudo: ABRE_PRODUTO }));
  const foto = /<a tabindex="-1" aria-hidden="true" class="vend-foto" href="([^"]*)"/.exec(html)![1]!;
  const [primeiro] = botoes({ conteudo: ABRE_PRODUTO });
  assert.equal(primeiro, `<a class="btn-compra vend-btn" href="${foto}">`);
  assert.equal(lerLink(foto, { base: "https://loja-exemplo.com.br/", aqui: "loja-exemplo.com.br", dominios: [], checkout: [], visitante: "", gv: "" })?.tipo, "clique");
  assert.deepEqual(problemasDoHtml(desenhar({ conteudo: ABRE_PRODUTO })), []);
  // A sacola continua na página: o que foi posto na página do produto aparece aqui.
  assert.ok(html.includes('class="gs gs-c"'));
});

test("botão de compra em 'produto' sem página de produto no ar, ou com o produto escondido: como hoje", () => {
  const semPagina = { paginas: { "/": "no_ar" }, redirecionamentos: {} } as const;
  assert.equal(desenhar({ conteudo: ABRE_PRODUTO, mapa: semPagina }), desenhar({ mapa: semPagina }));
  const escondido = PRODUTOS.map((p) => ({ ...p, vitrine: { ...p.vitrine, visivel: false } }));
  assert.equal(desenhar({ conteudo: ABRE_PRODUTO, produtos: escondido }).match(/data-girumo-evento="sacola"/g)?.length, 2);
});

test("botão de compra em 'produto': sem estoque continua o aviso, e sem link de pagamento abre o produto", () => {
  const semEstoque = desenhar({ conteudo: ABRE_PRODUTO, produtos: [produto("a1", { temEstoque: false }), PRODUTOS[1]!] });
  assert.match(corpo(semEstoque), /<p class="acabou">/);
  assert.equal(botoes({ conteudo: ABRE_PRODUTO, venda: null }).every((b) => b.includes('href="/produto/')), true);
});
