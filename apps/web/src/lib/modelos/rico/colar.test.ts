import assert from "node:assert/strict";
import { test } from "node:test";

import type { BlocoRico } from "../tipos";
import { BLOCO } from "./blocos";
import { htmlParaBlocos, textoParaBlocos, type NoHtml } from "./colar";
import { marcasEmHtml, textoPuro } from "./marcas";

const t = (nodeValue: string): NoHtml => ({ nodeType: 3, nodeName: "#text", nodeValue, childNodes: [] });
const comentario = (nodeValue: string): NoHtml => ({ nodeType: 8, nodeName: "#comment", nodeValue, childNodes: [] });
function el(tag: string, attrs: Record<string, string> = {}, ...filhos: (NoHtml | string)[]): NoHtml {
  return {
    nodeType: 1, nodeName: tag.toUpperCase(), nodeValue: null,
    childNodes: filhos.map((f) => (typeof f === "string" ? t(f) : f)),
    getAttribute: (n) => attrs[n] ?? null,
  };
}
const p = (...f: (NoHtml | string)[]) => el("p", {}, ...f);
const par = (texto: string): BlocoRico => ({ tipo: "paragrafo", texto });

/** Cola e confere que todo bloco passa no esquema. */
function colar(...filhos: (NoHtml | string)[]) {
  return conferir(htmlParaBlocos(el("body", {}, ...filhos)));
}
function conferir(r: ReturnType<typeof htmlParaBlocos>) {
  assert.ok(r.blocos.length <= 300);
  for (const b of r.blocos) assert.ok(BLOCO.safeParse(b).success, JSON.stringify(b).slice(0, 200));
  return r;
}

test("nada de script, quadro, imagem, formulário ou evento passa", () => {
  const r = colar(
    el("script", {}, "alert(1)"), el("style", {}, "p{}"), el("iframe", { src: "https://loja-exemplo.com.br" }, "x"),
    el("noscript", {}, "x"), el("template", {}, p("x")), el("object", {}, "x"), el("embed"), el("svg", {}, el("a", {}, "x")),
    el("form", {}, p("x")), el("button", {}, "x"), el("input", { value: "x" }), el("select", {}, "x"), el("video", {}, "x"),
    el("audio", {}, "x"), el("img", { src: "x", onerror: "alert(1)" }),
    el("p", { onclick: "alert(1)", class: "c", style: "color:red" }, "Só o texto"),
  );
  assert.deepEqual(r, { blocos: [par("Só o texto")], fotosFora: 1, cortados: 0 });
});

test("link perigoso vira texto, em várias formas", () => {
  for (const href of [
    "javascript:alert(1)", "JAVASCRIPT:alert(1)", " javascript:alert(1)", "java\tscript:alert(1)", "java\nscript:alert(1)",
    "&#106;avascript:alert(1)", "data:text/html,x", "vbscript:x", "//loja-exemplo.com.br", "/\\loja-exemplo.com.br",
    "http://loja-exemplo.com.br", "https://www.google.com/url?q=javascript:alert(1)&sa=D",
  ]) assert.deepEqual(colar(p(el("a", { href }, "clique"))).blocos, [par("clique")], href);
});

test("link bom fica; o redirecionamento do Google é desfeito", () => {
  const google = "https://www.google.com/url?q=https://loja-exemplo.com.br/a_(b)&sa=D&ust=1";
  assert.deepEqual(colar(p("Veja ", el("a", { href: google }, "aqui "), "já")).blocos, [par("Veja [aqui](https://loja-exemplo.com.br/a_(b%29) já")]);
});

test("texto literal sai escapado", () => {
  const texto = "*R$ 10* [x](/y) \\ <b>";
  const [b] = colar(p(texto)).blocos;
  assert.equal(b.tipo, "paragrafo");
  assert.equal(textoPuro((b as { texto: string }).texto), texto);
  assert.equal(marcasEmHtml((b as { texto: string }).texto, (d) => d), "*R$ 10* [x](/y) \\ &lt;b&gt;");
});

test("negrito e itálico por tag e por estilo, sem marca quebrada", () => {
  const html = (n: NoHtml) => marcasEmHtml((colar(p(n)).blocos[0] as { texto: string }).texto, (d) => d);
  assert.equal(html(el("span", {}, el("b", {}, "um "), el("strong", {}, "dois"), " três")), "<strong>um dois</strong> três");
  assert.equal(html(el("span", { style: "font-weight: 600" }, "a")), "<strong>a</strong>");
  assert.equal(html(el("span", { style: "font-weight:bold;font-style:italic" }, "a")), "<em><strong>a</strong></em>");
  assert.equal(html(el("span", { style: "font-weight:400" }, "a")), "a");
  assert.equal(html(el("i", {}, "veja ", el("b", {}, "isto"))), "<em>veja</em> <em><strong>isto</strong></em>");
  assert.equal(textoPuro((colar(p(el("i", {}, "a"), el("b", {}, el("i", {}, "b")), "c")).blocos[0] as { texto: string }).texto), "abc");
});

test("Google Docs: o <b> de fora não engrossa e a lista é li > p", () => {
  const span = (estilo: string, x: string) => el("span", { style: estilo }, x);
  const normal = "font-weight:400;font-style:normal";
  const r = colar(
    el("meta", { charset: "utf-8" }),
    el("b", { style: "font-weight:normal", id: "docs-internal-guid-1234" },
      el("h1", {}, span("font-weight:700", "Guia da loja")),
      p(span(normal, "Pedido "), span("font-weight:700", "mínimo"), span(normal, " de seis peças.")),
      el("br"),
      el("ul", {},
        el("li", {}, p(span(normal, "Enviamos na segunda."))),
        el("ul", {}, el("li", {}, p(span(normal, "Menos em feriado."))))),
      el("div", {}, el("table", {}, el("tbody", {},
        el("tr", {}, el("td", {}, p("Tamanho")), el("td", {}, p("Idade"))),
        el("tr", {}, el("td", {}, p("2")), el("td", {}, p("1 a 2 anos"))))))),
  );
  assert.deepEqual(r.blocos, [
    { tipo: "subtitulo", texto: "Guia da loja", nivel: 2 },
    par("Pedido **mínimo** de seis peças."),
    { tipo: "lista", itens: ["Enviamos na segunda.", "Menos em feriado."] },
    { tipo: "tabela", cabecalho: ["Tamanho", "Idade"], linhas: [["2", "1 a 2 anos"]] },
  ]);
});

test("Word: parágrafos de lista viram lista, sem o marcador", () => {
  const item = (marcador: string, x: string) =>
    el("p", { class: "MsoListParagraphCxSpFirst", style: "mso-list:l0 level1 lfo1" },
      comentario("[if !supportLists]"), el("span", { style: "mso-list:Ignore" }, marcador), comentario("[endif]"), x, el("o:p"));
  const r = colar(
    el("style", {}, "p.MsoNormal{}"), comentario("StartFragment"),
    el("p", { class: "MsoNormal" }, "Como comprar:", el("o:p", {}, "\u00a0")),
    item("·", "Escolha as peças."), item("·", "Chame no WhatsApp."),
    el("p", { class: "MsoNormal" }, "Depois:"),
    item("1.", "Pague."), item("2.", "Receba."),
    el("p", { class: "MsoNormal" }, el("o:p", {}, "\u00a0")),
  );
  assert.deepEqual(r.blocos, [
    par("Como comprar:"), { tipo: "lista", itens: ["Escolha as peças.", "Chame no WhatsApp."] },
    par("Depois:"), { tipo: "lista", itens: ["Pague.", "Receba."], ordenada: true },
  ]);
});

test("página de site: títulos, citação, lista, tabela, fotos contadas", () => {
  const r = colar(
    el("article", {},
      el("h2", {}, "Novidades"), el("h4", {}, el("strong", {}, "Inverno")),
      el("div", {}, "Texto solto ", el("em", {}, "aqui"), el("br"), "outra linha"),
      el("figure", {}, el("picture", {}, el("img", {})), el("figcaption", {}, "Casacos")),
      el("blockquote", {}, p("Comprei e gostei."), p("Volto em maio.")),
      el("ol", {}, el("li", {}, "Um", el("ul", {}, el("li", {}, "Dentro"))), el("li", {}, "Dois")),
      el("table", {}, el("thead", {}, el("tr", {}, el("th", {}, "Peça"), el("th", {}, "Preço"))),
        el("tbody", {}, el("tr", {}, el("td", {}, "Body"), el("td", {}, "R$ 19")))),
      el("img", {})),
  );
  assert.deepEqual(r, {
    blocos: [
      { tipo: "subtitulo", texto: "Novidades", nivel: 2 }, { tipo: "subtitulo", texto: "Inverno", nivel: 3 },
      par("Texto solto *aqui*"), par("outra linha"), par("Casacos"),
      { tipo: "citacao", texto: "Comprei e gostei. Volto em maio." },
      { tipo: "lista", itens: ["Um", "Dentro", "Dois"], ordenada: true },
      { tipo: "tabela", cabecalho: ["Peça", "Preço"], linhas: [["Body", "R$ 19"]] },
    ],
    fotosFora: 2, cortados: 0,
  });
});

test("tabela de uma coluna é só diagramação", () => {
  assert.deepEqual(colar(el("table", {}, el("tr", {}, el("td", {}, p("Um"), p("Dois"))))).blocos, [par("Um"), par("Dois")]);
});

test("texto puro: linhas viram parágrafos e marcadores viram lista", () => {
  const r = conferir(textoParaBlocos("Bom dia\r\n\r\n- *um*\n• dois\n1. três\n2) quatro\nfim"));
  assert.deepEqual(r.blocos, [
    par("Bom dia"), { tipo: "lista", itens: ["\\*um\\*", "dois"] }, { tipo: "lista", itens: ["três", "quatro"], ordenada: true }, par("fim"),
  ]);
  assert.deepEqual(textoParaBlocos("  \n "), { blocos: [], fotosFora: 0, cortados: 0 });
});

test("texto acima do teto é dividido em frase ou espaço, sem perder nada", () => {
  const frase = "Cada peça sai da loja conferida e embalada. ";
  const texto = frase.repeat(300).trim();
  const { blocos, cortados } = colar(p(el("b", {}, texto)));
  assert.ok(blocos.length > 1);
  assert.equal(cortados, 0);
  const textos = blocos.map((b) => textoPuro((b as { texto: string }).texto));
  assert.ok(textos.every((x) => x.endsWith(".")));
  assert.equal(textos.join(" "), texto);
});

test("cada tipo respeita o próprio teto", () => {
  const longo = "a*".repeat(4000);
  const linha = el("tr", {}, ...Array.from({ length: 12 }, (_, i) => el("td", {}, i ? "x" : longo)));
  const r = colar(
    el("h2", {}, longo), el("blockquote", {}, longo), el("ul", {}, ...Array.from({ length: 120 }, () => el("li", {}, longo.slice(0, 10)))),
    el("table", {}, ...Array.from({ length: 130 }, () => linha)),
    p(el("a", { href: `https://loja-exemplo.com.br/${"a".repeat(400)}` }, "b ".repeat(4000))),
    el("h3", {}, el("a", { href: `https://loja-exemplo.com.br/${"a".repeat(400)}` }, "título")),
  );
  assert.ok(r.cortados > 0, "célula cortada é contada");
  assert.equal(r.blocos.filter((b) => b.tipo === "tabela").length, 3);
  assert.equal(r.blocos.filter((b) => b.tipo === "lista").length, 3);
});

test("passou de 300 blocos, corta e conta", () => {
  const r = colar(...Array.from({ length: 450 }, (_, i) => p(`linha ${i}`)));
  assert.equal(r.blocos.length, 300);
  assert.equal(r.cortados, 150);
});

test("100 mil caracteres e aninhamento fundo não derrubam nem demoram", () => {
  let fundo: NoHtml = t("lá no fundo");
  for (let i = 0; i < 20_000; i++) fundo = el("div", {}, fundo);
  const antes = performance.now();
  assert.deepEqual(colar(fundo).blocos, [par("lá no fundo")]);
  colar(p("*".repeat(100_000)));
  colar(p("palavra ".repeat(12_500)));
  colar(p(...Array.from({ length: 20_000 }, (_, i) => el(i % 2 ? "b" : "i", {}, "ab "))));
  conferir(textoParaBlocos("[".repeat(100_000)));
  conferir(textoParaBlocos("a\n".repeat(50_000)));
  assert.ok(performance.now() - antes < 5000);
});

test("quadro ou vídeo colado vira bloco de vídeo só quando o endereço é um que a página toca", () => {
  const video = (href: string): BlocoRico => ({ tipo: "video", video: href, capa: null, titulo: "" });
  assert.deepEqual(colar(
    p("Antes"),
    el("iframe", { src: "https://www.youtube.com/embed/dQw4w9WgXcQ" }, "x"),
    el("video", { src: "https://loja-exemplo.com.br/a.mp4" }, "Seu navegador não toca"),
    el("video", {}, el("source", { src: "https://loja-exemplo.com.br/b.webm" }), el("source", { src: "https://loja-exemplo.com.br/c.mp4" })),
    p(el("iframe", { src: "https://player.vimeo.com/video/76979871" })),
  ).blocos, [
    par("Antes"), video("https://www.youtube.com/embed/dQw4w9WgXcQ"), video("https://loja-exemplo.com.br/a.mp4"),
    video("https://loja-exemplo.com.br/b.webm"), video("https://player.vimeo.com/video/76979871"),
  ]);
  assert.deepEqual(colar(
    el("iframe", { src: "https://loja-exemplo.com.br/mapa" }), el("iframe"), el("video", {}, "x"), el("video", { src: "javascript:alert(1)" }),
  ).blocos, []);
});

test("vídeo dentro de um item de lista entra depois da lista, e o domínio sem cookie do YouTube vale", () => {
  const { blocos } = colar(
    el("ol", {}, el("li", {}, "A"), el("li", {}, "B ", el("iframe", { src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" })), el("li", {}, "C")),
  );
  assert.deepEqual(blocos.map((b) => b.tipo), ["lista", "video"]);
  assert.deepEqual(blocos[0], { tipo: "lista", ordenada: true, itens: ["A", "B", "C"] });
});
