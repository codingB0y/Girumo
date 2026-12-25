import assert from "node:assert/strict";
import { test } from "node:test";

import { destinoDoZapDaLoja, escaparMarcas, lerMarcas, linkSeguro, linksDoTexto, marcasEmHtml, textoPuro } from "./marcas";

const html = (t: string) => marcasEmHtml(t, (d) => d);

test("linkSeguro aceita https, caminho do site, e-mail e WhatsApp", () => {
  for (const d of [
    "https://loja-exemplo.com.br/a?b=1#c", "/", "/contato", "/blog/frete?x=1#topo", "mailto:oi@loja-exemplo.com.br",
    "mailto:oi@loja-exemplo.com.br?subject=Pedido", "whatsapp://send?phone=5511900000001&text=oi",
  ]) assert.equal(linkSeguro(d), d, d);
});

test("linkSeguro recusa todo o resto", () => {
  const ruins: unknown[] = [
    null, 3, "", "contato", "#topo", "?a=1",
    "javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\tscript:alert(1)", "java\nscript:alert(1)",
    "\u0000javascript:alert(1)", "&#106;avascript:alert(1)", "data:text/html,x", "DATA:text/html,x", "vbscript:x", "VBScript:x",
    "http://loja-exemplo.com.br", "//loja-exemplo.com.br", "/\\loja-exemplo.com.br", "/a\\b", "\\\\x",
    "https://a:b@loja-exemplo.com.br", "https://a@loja-exemplo.com.br", "https://", "https:loja-exemplo.com.br",
    "https://loja-exemplo.com.br/a b", " https://loja-exemplo.com.br", "https://loja-exemplo.com.br\n", "/a\u00a0b", "/a\u200bb",
    `https://loja-exemplo.com.br/${"a".repeat(500)}`, "mailto:oi", "mailto:@loja-exemplo.com.br", "mailto:oi@loja",
    "whatsapp://chat?x=1", "tel:+5511900000001",
  ];
  for (const d of ruins) assert.equal(linkSeguro(d), null, JSON.stringify(d));
});

test("negrito, itálico, link e escapes", () => {
  assert.equal(html("**Frete** *grátis* na [loja](/contato)."), '<strong>Frete</strong> <em>grátis</em> na <a href="/contato">loja</a>.');
  assert.equal(html("***os dois***"), "<em><strong>os dois</strong></em>");
  assert.equal(html("**um *dois* três**"), "<strong>um <em>dois</em> três</strong>");
  assert.equal(html("*um **dois** três*"), "<em>um <strong>dois</strong> três</em>");
  assert.equal(html("*um**dois**três*"), "<em>um<strong>dois</strong>três</em>");
  assert.equal(html("\\*sem\\* \\[nada\\](/x) \\\\ \\a"), "*sem* [nada](/x) \\ \\a");
  assert.equal(html("[**Ver** peças](/pecas)"), '<a href="/pecas"><strong>Ver</strong> peças</a>');
});

test("marcador sem par fica como texto", () => {
  for (const t of ["*R$ 10 o par.", "**R$ 10", "2 * 3 * 4", "[sem destino]", "[aberto](/x", "a](/x)", "*oi [ tudo"]) {
    assert.equal(textoPuro(t), t, t);
  }
  assert.equal(html("*R$ 10 o par."), "*R$ 10 o par.");
  assert.equal(html("*antes [aqui*](/x)"), '*antes <a href="/x">aqui*</a>');
  assert.equal(html("*oi [ tudo*"), "<em>oi [ tudo</em>");
});

test("link inseguro vira só o texto; o destino vai até o primeiro )", () => {
  assert.equal(html("[clique](javascript:alert(1))"), "clique)");
  assert.equal(html("[clique](http://loja-exemplo.com.br)"), "clique");
  assert.deepEqual(lerMarcas("[a](data:x)"), [{ tipo: "texto", texto: "a" }]);
  assert.deepEqual(linksDoTexto("[a](javascript:x) e [b](/ok) e \\[c](/nao)"), ["javascript:x", "/ok"]);
});

test("um link não tem outro dentro", () => {
  assert.equal(html("[fora [dentro](/a) fim](/b)"), '[fora <a href="/a">dentro</a> fim](/b)');
});

test("HTML sai escapado, hrefDe decide o destino e https ganha rel", () => {
  assert.equal(html('<b onclick="x">'), "&lt;b onclick=&quot;x&quot;&gt;");
  assert.equal(html('[<i>](/a"><x)'), '<a href="/a&quot;&gt;&lt;x">&lt;i&gt;</a>');
  assert.equal(html("[a](https://loja-exemplo.com.br)"), '<a href="https://loja-exemplo.com.br" rel="noopener">a</a>');
  assert.equal(marcasEmHtml("[a](/x)", () => null), "a");
  assert.equal(marcasEmHtml("[a](/x)", () => "/s/loja-exemplo/x"), '<a href="/s/loja-exemplo/x">a</a>');
});

test("textoPuro e escaparMarcas se desfazem", () => {
  const t = "a * b [c](d) \\ **e** ]";
  assert.equal(textoPuro(escaparMarcas(t)), t);
  assert.deepEqual(linksDoTexto(escaparMarcas(t)), []);
  assert.equal(textoPuro("**a** [b](/x) *c*"), "a b c");
});

test("100 mil caracteres hostis passam rápido", () => {
  const n = 100_000;
  const casos = ["*", "[", "](", "**", "*a ", "[a](", "*a *a* ", "\\", "**a*", "[*"].map((p) => p.repeat(Math.ceil(n / p.length)));
  casos.push("*a ".repeat(n / 6) + "a* ".repeat(n / 6), "[".repeat(n / 2) + "](".repeat(n / 4), "[a](/x)".repeat(n / 7));
  const antes = performance.now();
  for (const t of casos) {
    html(t);
    linksDoTexto(t);
    textoPuro(t);
  }
  assert.ok(performance.now() - antes < 3000);
});

test("WhatsApp da loja como destino: com e sem mensagem, só com o que vem codificado", () => {
  assert.equal(destinoDoZapDaLoja("  "), "whatsapp:");
  const destino = destinoDoZapDaLoja("Olá (tudo bem?) 100%");
  assert.equal(destino, "whatsapp:Ol%C3%A1%20%28tudo%20bem%3F%29%20100%25");
  for (const d of ["whatsapp:", destino, "whatsapp:a-b._~!'*"]) assert.equal(linkSeguro(d), d, d);
  for (const d of ["whatsapp:oi você", "whatsapp:a(b", "whatsapp:a?b", "whatsapp:a/b", "whatsapp:a&b=1", "whatsapp://x", "whatsapp:" + "a".repeat(500)]) {
    assert.equal(linkSeguro(d), null, d);
  }
  assert.deepEqual(linksDoTexto(`[fale](${destino})`), [destino]);
});
