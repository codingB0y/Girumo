import assert from "node:assert/strict";
import { test } from "node:test";

import { CSS_DO_PRODUTO } from "./catalogo/css-do-produto";
import { montarContexto, type EntradaDoContexto } from "./contexto";
import { lerMarca } from "./marca";
import { MODELOS_PRONTOS } from "./registro";
import { renderNaoEncontrada, renderPagina } from "./render";
import { problemasDoHtml } from "./teste/conferir";
import { modeloDeTeste as M } from "./teste/modelo-de-teste";
import type { Busca, Conteudo, DadosDaPagina, ModoDaPagina } from "./tipos";

const NONCE = "bm9uY2UtZG8tdGVzdGUtMTIz";
const CAMPANHA = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
const HOSTIL = `"><img src=x onerror=alert(1)><script>alert(1)</script>' style='x`;
const BUSCA: Busca = { titulo: "Loja Exemplo", descricao: "Atacado", imagem: null, indexar: false, canonica: null };
const PRONTO: Conteudo = { ...M.exemplo, foto_capa: { midia: "abc", foco: { x: 0.5, y: 0.2 }, alt: "Capa" }, galeria: [] };

function pagina(o: Partial<EntradaDoContexto> = {}, d: Partial<DadosDaPagina> = {}, modo: ModoDaPagina = "publica"): string {
  const contexto = montarContexto({
    modelo: M, modo, conteudo: PRONTO, marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "5511900000000" }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], ...o,
  });
  return renderPagina({ modelo: M, contexto, busca: BUSCA, medidor: null, rastreio: { pixel: null, ga4: null }, ...d }, { modo, nonce: modo === "publica" ? NONCE : null });
}
const conteudo = (c: Conteudo) => ({ conteudo: { ...PRONTO, ...c } });

test("a página sai inteira, com cada parte marcada e {loja} trocado pelo nome", () => {
  const html = pagina();
  assert.match(html, /^<!doctype html><html lang="pt-BR">/);
  for (const p of M.partes) assert.ok(html.includes(`data-parte="${p.id}"`), p.id);
  assert.match(html, /<h1>Moda infantil no atacado na Loja Exemplo<\/h1>/);
  assert.match(html, /semana\.<br>Peça/);
  assert.deepEqual(problemasDoHtml(html), []);
});

test("texto hostil da loja sai como texto em todo lugar: conteúdo, marca, busca e dado estruturado", () => {
  const html = pagina(
    { ...conteudo({ titulo: HOSTIL.slice(0, 80), apoio: HOSTIL, beneficios: [{ texto: HOSTIL.slice(0, 60) }], foto_capa: { midia: "abc", alt: HOSTIL } }), marca: lerMarca({ nome: "</script><script>alert(2)</script>{loja}" }) },
    { busca: { titulo: HOSTIL, descricao: HOSTIL, imagem: `https://x.test/${HOSTIL}`, indexar: true, canonica: `https://x.test/"onload="x` } },
  );
  assert.deepEqual(problemasDoHtml(html), []);
  // A CSP não é a única defesa: nenhuma tag nem atributo da loja existe no documento.
  assert.equal(/<img src=x/.test(html), false);
  assert.equal(html.match(/<script/g)?.length, 2); // o do modelo e o JSON-LD
});

test("endereço hostil não vira href, nem chega gravado à mão no banco", () => {
  for (const botao of [
    { tipo: "url", url: "javascript:alert(1)" }, { tipo: "url", url: "JaVaScRiPt:alert(1)" }, { tipo: "url", url: "data:text/html,x" },
    { tipo: "pagina", caminho: "//exemplo.com" }, { tipo: "grupo", campanha: CAMPANHA, slug: "../x" }, { tipo: "grupo", campanha: CAMPANHA },
    { tipo: "outro" }, "javascript:alert(1)", 3,
  ]) {
    const html = pagina(conteudo({ botao } as unknown as Conteudo));
    assert.equal(html.includes("mt-botao\""), false, JSON.stringify(botao));
  }
});

test("cada tipo de link leva ao lugar certo", () => {
  const href = (botao: unknown, o: Partial<EntradaDoContexto> = {}) =>
    /class="mt-botao" href="([^"]*)"/.exec(pagina({ ...conteudo({ botao } as Conteudo), ...o }))?.[1];
  assert.equal(href({ tipo: "pagina", caminho: "/contato" }), "/s/loja-exemplo/contato");
  assert.equal(href({ tipo: "pagina", caminho: "/contato" }, { lugar: { uso: "links", loja: "loja-exemplo" } }), "/s/contato");
  assert.equal(href({ tipo: "pagina", caminho: "/contato" }, { lugar: { uso: "principal", loja: "loja-exemplo" } }), "/contato");
  assert.equal(href({ tipo: "produto", slug: "kit-1" }), "/s/loja-exemplo/produto/kit-1");
  assert.equal(href({ tipo: "grupo", campanha: CAMPANHA }, { grupos: { [CAMPANHA]: "grupo-vip" } }), "/r/grupo-vip");
  assert.equal(href({ tipo: "whatsapp", mensagem: "Oi & tchau, {loja}" }), "https://wa.me/5511900000000?text=Oi%20%26%20tchau%2C%20Loja%20Exemplo");
  assert.equal(href({ tipo: "url", url: "https://exemplo.com/a?b=1&c=2" }), "https://exemplo.com/a?b=1&amp;c=2");
  assert.equal(href({ tipo: "whatsapp" }, { marca: lerMarca({}) }), undefined);
});

test("botão para página que não está no ar some; o de endereço que mudou leva ao novo", () => {
  const href = (botao: unknown, mapa: EntradaDoContexto["mapa"]) =>
    /class="mt-botao" href="([^"]*)"/.exec(pagina({ ...conteudo({ botao } as Conteudo), mapa }))?.[1];
  const mapa = {
    paginas: { "/contato": "no_ar", "/parada": "pausada", "/produto": "no_ar" },
    redirecionamentos: { "/antiga": "/contato", "/velha": "/parada" },
    produto: "/produto",
  } as const;
  assert.equal(href({ tipo: "pagina", caminho: "/contato" }, mapa), "/s/loja-exemplo/contato");
  assert.equal(href({ tipo: "pagina", caminho: "/antiga" }, mapa), "/s/loja-exemplo/contato");
  assert.equal(href({ tipo: "produto", slug: "kit-1" }, mapa), "/s/loja-exemplo/produto/kit-1");
  for (const caminho of ["/", "/parada", "/velha", "/nunca-existiu", "/constructor"]) {
    assert.equal(pagina({ ...conteudo({ botao: { tipo: "pagina", caminho } }), mapa }).includes("mt-botao\""), false, caminho);
  }
  // Produto abre pela página de produto: sem ela não há para onde ir, e se ela mudou o produto mudou junto.
  assert.equal(href({ tipo: "produto", slug: "kit-1" }, { paginas: {}, redirecionamentos: {} }), undefined);
  assert.equal(href({ tipo: "produto", slug: "kit-1" }, { paginas: { "/pecas": "no_ar" }, redirecionamentos: { "/produto": "/pecas" }, produto: "/pecas" }), "/s/loja-exemplo/pecas/kit-1");
});

test("parte escondida some; a que o modelo não deixa esconder fica", () => {
  const html = pagina({ escondidas: ["beneficios", "chamada"] });
  assert.equal(html.includes('data-parte="beneficios"'), false);
  assert.ok(html.includes('data-parte="chamada"'));
});

test("foto: srcset pelo otimizador e o foco numa regra do <style>, nunca em style=", () => {
  const html = pagina();
  assert.match(html, /class="mt-capa f-50-20" src="\/_next\/image\?url=%2Fapi%2Fp%2Fmedia%2Fabc&amp;w=828&amp;q=75"/);
  assert.match(html, /&amp;w=1920&amp;q=75 1920w/);
  assert.match(html, /\.f-50-20\{object-position:50% 20%\}/);
});

test("foto de exemplo aparece na prévia e nunca na página pública", () => {
  assert.equal(pagina({ conteudo: M.exemplo }).includes("/modelos/"), false);
  assert.match(pagina({ conteudo: M.exemplo }, {}, "previa"), /src="\/modelos\/grupo-vip\/capa\.webp"/);
});

test("a prévia não tem script, medidor, dado estruturado nem para onde navegar", () => {
  const html = pagina({}, { medidor: { chave: "gs_0123456789abcdef" }, rastreio: { pixel: "123456789", ga4: "G-ABCD1234" } }, "previa");
  assert.equal(html.includes("<script"), false);
  assert.equal(/<a[^>]* href=/.test(html), false);
  assert.match(html, /<a class="mt-botao">/);
});

test("todo script e estilo leva o nonce; sem nonce válido o atributo não sai", () => {
  const html = pagina({}, { medidor: { chave: "gs_0123456789abcdef" }, rastreio: { pixel: "123456789", ga4: null } });
  for (const tag of html.match(/<(?:script|style)[^>]*>/g) ?? []) assert.ok(tag.includes(`nonce="${NONCE}"`), tag);
  assert.deepEqual(problemasDoHtml(html), []);
});

test("a linha do t.js aponta para o www e só com chave no formato", () => {
  const com = (chave: string) => pagina({}, { medidor: { chave } });
  assert.ok(com("gs_0123456789abcdef").includes(`<script async src="https://www.girumo.com.br/j/t.js" data-girumo="gs_0123456789abcdef" nonce="${NONCE}"></script>`));
  for (const ruim of ["", "gs_x", 'gs_0123456789abcdef"onload="x']) assert.equal(com(ruim).includes("t.js"), false, ruim);
  assert.equal(pagina().includes("t.js"), false);
});

test("pixel e GA4 só com id no formato", () => {
  const html = pagina({}, { rastreio: { pixel: "123456789", ga4: "G-ABCD1234" } });
  assert.ok(html.includes('"init","123456789"'));
  assert.ok(html.includes("gtag/js?id=G-ABCD1234"));
  const ruim = pagina({}, { rastreio: { pixel: '1");alert(1)//', ga4: "GTM-ABC" } });
  assert.equal(/fbq|googletagmanager/.test(ruim), false);
});

test("busca: noindex enquanto não for para indexar; canônica e imagem só https", () => {
  assert.match(pagina(), /<meta name="robots" content="noindex">/);
  const html = pagina({}, { busca: { ...BUSCA, indexar: true, canonica: "https://loja-exemplo.com.br/vip", imagem: "https://loja-exemplo.com.br/i.jpg" } });
  assert.equal(html.includes("noindex"), false);
  assert.ok(html.includes('<link rel="canonical" href="https://loja-exemplo.com.br/vip">'));
  assert.ok(html.includes('property="og:image" content="https://loja-exemplo.com.br/i.jpg"'));
  assert.equal(pagina({}, { busca: { ...BUSCA, canonica: "javascript:alert(1)", imagem: "http://x.test/i.jpg" } }).includes("canonical"), false);
});

test("na busca, a foto pode sair grande; fora dela, só o noindex", () => {
  const robos = (html: string) => [...html.matchAll(/<meta name="robots" content="([^"]*)">/g)].map((m) => m[1]);
  assert.deepEqual(robos(pagina({}, { busca: { ...BUSCA, indexar: true } })), ["max-image-preview:large"]);
  assert.deepEqual(robos(pagina()), ["noindex"]);
  assert.deepEqual(robos(pagina({}, { busca: { ...BUSCA, indexar: true } }, "previa")), ["noindex"]);
});

test("cartão do link: nome do site, idioma, endereço e foto grande; o que falta não vira marca vazia", () => {
  const html = pagina({}, { busca: { ...BUSCA, canonica: "https://loja-exemplo.com.br/vip", imagem: "https://loja-exemplo.com.br/i.jpg" } });
  for (const marca of [
    '<meta property="og:type" content="website">', '<meta property="og:locale" content="pt_BR">',
    '<meta property="og:site_name" content="Loja Exemplo">', '<meta property="og:url" content="https://loja-exemplo.com.br/vip">',
    '<meta name="twitter:card" content="summary_large_image">',
  ]) assert.ok(html.includes(marca), marca);
  assert.equal(html.includes("article:"), false);
  const vazia = pagina({ marca: lerMarca(null) }, { busca: { ...BUSCA, descricao: "" } });
  assert.equal(/og:(?:site_name|url|image|description)|twitter:card|content=""/.test(vazia), false);
  const hostil = pagina({ marca: lerMarca({ nome: HOSTIL }) });
  assert.deepEqual(problemasDoHtml(hostil), []);
});

const doNavegador = (html: string) => [...html.matchAll(/<meta name="theme-color" content="([^"]*)">/g)].map((m) => m[1]);

test("barra do navegador: a cor que o modelo escolheu, com a da loja quando ela tem uma; sem escolha, nenhuma", () => {
  const comCor: Partial<DadosDaPagina> = { modelo: { ...M, corDoNavegador: "principal" } };
  const daLoja = { marca: lerMarca({ nome: "Loja Exemplo", cores: { principal: "#aa0000" } }) };
  assert.deepEqual(doNavegador(pagina({}, comCor)), ["#0B6B4F"]);
  assert.deepEqual(doNavegador(pagina(daLoja, comCor)), ["#AA0000"]);
  assert.deepEqual(doNavegador(pagina(daLoja)), []);
  assert.deepEqual(doNavegador(pagina({}, comCor, "previa")), []);
});

test("nos modelos, a barra do navegador continua o topo: escuro na loja e no produto, claro no quiz", () => {
  const cores = Object.fromEntries(Object.values(MODELOS_PRONTOS).map(({ modelo }) => {
    const contexto = montarContexto({
      modelo, modo: "publica", conteudo: {}, marca: lerMarca({ nome: "Loja Exemplo" }), lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
    });
    const html = renderPagina({ modelo, contexto, busca: BUSCA, medidor: null, rastreio: { pixel: null, ga4: null } }, { modo: "publica", nonce: NONCE });
    return [modelo.id, doNavegador(html)] as const;
  }).filter(([, cor]) => cor.length));
  assert.deepEqual(cores, { loja: ["#173F68"], produto: ["#173F68"], quiz: ["#F6F6F2"] });
});

test("a página vai até a borda do celular, e o texto não fica embaixo do recorte da câmera quando ele deita", () => {
  const lados = "body{padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}";
  assert.match(pagina(), /<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">/);
  assert.ok(pagina().includes(`<style nonce="${NONCE}">${lados}`));
  // O que é preso na tela não herda a margem da página: conta o recorte na própria regra.
  const comBarra: string[] = [];
  for (const { modelo } of Object.values(MODELOS_PRONTOS)) {
    const css = modelo.css + (modelo.id === "catalogo" ? CSS_DO_PRODUTO : ""); // a página de cada produto traz um estilo a mais
    for (const [barra] of css.matchAll(/\.barra\{position:fixed;[^}]*\}/g)) {
      comBarra.push(modelo.id);
      const noMeio = modelo.id === "quiz"; // coluna estreita, no centro
      assert.equal(/env\(safe-area-inset-right,0px\)[^}]*env\(safe-area-inset-left,0px\)/.test(barra), !noMeio, `${modelo.id}: ${barra}`);
    }
    for (const [gaveta] of css.matchAll(/\.gs\{[^}]*position:fixed;[^}]*\}/g)) assert.match(gaveta, /padding:0 env\(safe-area-inset-right,0px\) 0 0;/, modelo.id);
  }
  assert.deepEqual(comBarra.sort(), ["artigo", "atendimento", "blog", "catalogo", "inicio", "oferta", "produto", "quiz"]);
});

test("o balão do chat sobe em toda largura que tem a barra do pé", () => {
  const comBalao = Object.values(MODELOS_PRONTOS).map(({ modelo }) => modelo).filter((m) => m.css.includes("quadro=balao"));
  assert.deepEqual(comBalao.map((m) => m.id).sort(), ["atendimento", "inicio"]);
  for (const { id, css } of comBalao) {
    const ate = css.match(/@media \(max-width:(\d+)px\)\{\s*body:has\(\.barra\)>iframe/)?.[1];
    const some = css.match(/@media \(min-width:(\d+)px\)\{\.barra\{display:none\}/)?.[1];
    assert.equal(Number(ate) + 1, Number(some), id);
  }
});

test("vídeo: player ou arquivo, nunca tocando sozinho", () => {
  assert.match(pagina(conteudo({ video: "https://youtu.be/dQw4w9WgXcQ" })), /<iframe class="mt-v" src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?rel=0"/);
  const arquivo = pagina(conteudo({ video: "https://loja-exemplo.com.br/v.mp4" }));
  assert.match(arquivo, /<video class="mt-v" src="https:\/\/loja-exemplo\.com\.br\/v\.mp4"/);
  assert.equal(arquivo.includes("autoplay"), false);
});

test("na prévia o vídeo é um lugar marcado: nada carrega de fora", () => {
  const html = pagina(conteudo({ video: "https://youtu.be/dQw4w9WgXcQ" }), {}, "previa");
  assert.equal(/<iframe|<video|youtube/.test(html), false);
  assert.match(html, /<div class="mt-v" data-video="" role="img" aria-label="Vídeo da loja">/);
});

test("texto rico sai em HTML simples, com tudo escapado", () => {
  const html = pagina(conteudo({ historia: [{ tipo: "subtitulo", texto: "A <b>" }, { tipo: "lista", itens: ["<i>"] }, { tipo: "citacao", texto: "c" }] }));
  assert.ok(html.includes("<h2>A &lt;b&gt;</h2><ul><li>&lt;i&gt;</li></ul><blockquote>c</blockquote>"));
});

test("sem nenhum conteúdo a página ainda desenha", () => {
  assert.deepEqual(problemasDoHtml(pagina({ conteudo: {}, marca: lerMarca(null) })), []);
});

test("404 com a cara da loja: nome escapado, cor dela, noindex", () => {
  const html = renderNaoEncontrada({ marca: lerMarca({ nome: HOSTIL, cores: { principal: "#AA0000" } }), inicio: "/s/loja-exemplo", nonce: NONCE });
  assert.deepEqual(problemasDoHtml(html), []);
  assert.match(html, /noindex/);
  assert.match(html, /href="\/s\/loja-exemplo"/);
  assert.match(html, /#AA0000/);
  // O 404 não vai até a borda da tela: é a mesma resposta de sempre no domínio de links, que está em anúncio.
  assert.match(html, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
  assert.equal(renderNaoEncontrada({ marca: lerMarca(null), inicio: null, nonce: NONCE }).includes("<a "), false);
});
