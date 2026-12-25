// apps/web/src/lib/jornada/medidor/links.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { lerGv, montarGv } from "../codigo";
import { lerLink, rotuloLimpo, semGv, textoLimpo, tipoDoTexto, type ContextoDoLink } from "./links";

const G = "7k3f2abcdefghjkmnpqrstvwxy";
const S = "8m4g3abcdefghjkmnpqrstvwxy";
const AGORA = new Date("2026-12-24T12:00:00Z");
const C: ContextoDoLink = {
  base: "https://loja-exemplo.com.br/kit",
  aqui: "loja-exemplo.com.br",
  dominios: ["loja-exemplo.com.br", "www.loja-exemplo.com.br", "links.loja-exemplo.com.br", "www.girumo.com.br"],
  checkout: ["pagar.loja-exemplo.com.br"],
  visitante: G,
  gv: montarGv(G, S, "abcd1234", AGORA),
};
const texto = (href: string | null) => new URL((href ?? "").replace("whatsapp://", "https://")).searchParams.get("text");

test("WhatsApp: o código entra no texto, e o resto do endereço fica", () => {
  const casos: [string, string][] = [
    ["https://wa.me/5511900000000", "Olá! (7K3F2)"],
    ["https://wa.me/5511900000000?text=", "Olá! (7K3F2)"],
    ["https://wa.me/5511900000000?text=Quero%20o%20kit%20(CAT)", "Quero o kit (CAT·7K3F2)"],
    ["https://wa.me/+5511900000000/?text=Quero+o+kit", "Quero o kit (7K3F2)"],
    ["http://api.whatsapp.com/send?phone=5511900000000&text=Oi", "Oi (7K3F2)"],
    ["https://web.whatsapp.com/send?phone=5511900000000&text=Oi", "Oi (7K3F2)"],
    ["whatsapp://send?phone=5511900000000&text=Oi%20%F0%9F%98%80", "Oi 😀 (7K3F2)"],
  ];
  for (const [de, para] of casos) {
    const l = lerLink(de, C);
    assert.equal(l?.tipo, "whatsapp", de);
    assert.equal(texto(l!.href), para, de);
    // O segundo toque não muda mais nada.
    assert.equal(lerLink(l!.href!, C)?.href, null, de);
  }
  const l = lerLink("https://api.whatsapp.com/send?phone=5511900000000&text=Oi&app_absent=0&x=a+b%20c#f", C);
  assert.equal(l?.href, "https://api.whatsapp.com/send?phone=5511900000000&text=Oi%20(7K3F2)&app_absent=0&x=a+b%20c#f");
});

test("WhatsApp: mensagem maior que o teto do chat não perde nenhuma letra", () => {
  const longa = "Item 1; ".repeat(200).trim();
  assert.equal(texto(lerLink(`https://wa.me/5511900000000?text=${encodeURIComponent(longa)}`, C)!.href), `${longa} (7K3F2)`);
});

test("WhatsApp: sem conversa com a loja, ou sem texto que dê para escrever, o endereço não muda", () => {
  for (const href of ["https://wa.me/message/ABCDEF123", "https://wa.me/c/5511900000000", "https://wa.me/+55%2011%2090000-0000", "https://wa.me/5511900000000?text=%E0%A4%A"]) {
    assert.deepEqual(lerLink(href, C), { tipo: "whatsapp", href: null, daLoja: false }, href);
  }
  // Botão de compartilhar: a mensagem vai para uma amiga, e o código não é dela.
  for (const href of ["https://wa.me/?text=Olha%20isso", "https://api.whatsapp.com/send?text=Olha", "whatsapp://send?text=Olha"]) {
    assert.deepEqual(lerLink(href, C), { tipo: "clique", href: null, daLoja: false }, href);
  }
  assert.equal(lerLink("https://wa.me.site-estranho.com/5511900000000", C)?.tipo, "clique");
});

test("grupo: chat.whatsapp.com e whatsapp://chat; o /r/ da Girumo segue a troca de domínio", () => {
  assert.deepEqual(lerLink("https://chat.whatsapp.com/ABCDEFGHIJ", C), { tipo: "grupo", href: null, daLoja: false });
  assert.deepEqual(lerLink("whatsapp://chat?code=ABCDEFGHIJ", C), { tipo: "grupo", href: null, daLoja: false });
  assert.deepEqual(lerLink("https://www.girumo.com.br/r/meu-grupo", C), {
    tipo: "clique", href: `https://www.girumo.com.br/r/meu-grupo?gv=${C.gv}`, daLoja: true,
  });
});

test("Yampi: ganha metadata[gj] e mantém token, quantidade e o que já havia", () => {
  const casos: [string, string][] = [
    ["https://pagar.loja-exemplo.com.br/r/ABC123DEF4", `?metadata[gj]=${G}`],
    ["https://pagar.loja-exemplo.com.br/r/outro-token", `?metadata[gj]=${G}`],
    ["https://seguro.exemplo.com/r/ABC123DEF4:2,ZYX987WVU6:1", `?metadata[gj]=${G}`],
    ["https://seguro.exemplo.com/r/ABC123DEF4%3A2%2CZYX987WVU6%3A1", `?metadata[gj]=${G}`],
    ["https://seguro.exemplo.com/r/ABC123DEF4?metadata[ref]=a%20b&utm_source=x", `&metadata[gj]=${G}`],
  ];
  for (const [de, soma] of casos) {
    const l = lerLink(de, C);
    assert.deepEqual(l, { tipo: "checkout", href: de + soma, daLoja: false }, de);
    assert.equal(lerLink(l!.href!, C)?.href, null);
  }
  assert.equal(
    lerLink("https://seguro.exemplo.com/r/ABC123DEF4?metadata%5Bgj%5D=velha&a=1#x", C)?.href,
    `https://seguro.exemplo.com/r/ABC123DEF4?metadata[gj]=${G}&a=1#x`,
  );
  // A chave só sai por HTTPS.
  for (const de of ["http://pagar.loja-exemplo.com.br/r/x", "http://qualquer.exemplo.com/r/ABC123DEF4", "ftp://x.exemplo.com/r/ABC123DEF4"]) {
    assert.equal(lerLink(de, C)?.href, null, de);
  }
  // Slug só de números não é token.
  assert.equal(lerLink("https://www.girumo.com.br/r/2026122400", C)?.tipo, "clique");
});

test("troca de domínio: só para outro host da lista, só https, sem passar por cima de parâmetro da loja", () => {
  const com = (href: string) => lerLink(href, C);
  assert.equal(com("https://links.loja-exemplo.com.br/a?b=1#c")?.href, `https://links.loja-exemplo.com.br/a?b=1&gv=${C.gv}#c`);
  assert.deepEqual(com("/sacola?x=1"), { tipo: "clique", href: null, daLoja: true });
  assert.deepEqual(com("https://links.loja-exemplo.com.br/?gv=5"), { tipo: "clique", href: null, daLoja: true });
  assert.deepEqual(com("http://links.loja-exemplo.com.br/"), { tipo: "clique", href: null, daLoja: true });
  assert.deepEqual(com("https://loja-exemplo.com.br@outro-site.com.br/"), { tipo: "clique", href: null, daLoja: false });
  const velho = montarGv(S, G, "abcd1234", new Date(0));
  assert.equal(com(`https://links.loja-exemplo.com.br/?gv=${velho}&a=1`)?.href, `https://links.loja-exemplo.com.br/?gv=${C.gv}&a=1`);
});

test("sem link de verdade: null, e quem decide é o texto do botão", () => {
  for (const href of ["", "#", "#topo", "javascript:void(0)", "https://[torto"]) assert.equal(lerLink(href, C), null, href);
  assert.equal(lerLink("mailto:ana@exemplo.com", C)?.tipo, "clique");
  assert.equal(lerLink("tel:+5511900000000", C)?.tipo, "clique");
});

test("antes da configuração (sem visitante) nenhum endereço muda", () => {
  const cedo = { ...C, visitante: "", gv: "", dominios: [], checkout: [] };
  assert.deepEqual(lerLink("https://wa.me/5511900000000", cedo), { tipo: "whatsapp", href: null, daLoja: false });
  assert.deepEqual(lerLink("https://x.exemplo.com/r/ABC123DEF4", cedo), { tipo: "checkout", href: null, daLoja: false });
});

test("semGv: tira só o nosso, sem mexer no resto da busca", () => {
  const gv = montarGv(G, S, "abcd1234", AGORA);
  assert.deepEqual(semGv(`https://a.com/x?q=a+b%20c&gv=${gv}&z=1#h`), { gv, href: "https://a.com/x?q=a+b%20c&z=1#h" });
  assert.deepEqual(semGv(`https://a.com/x?gv=${gv}`), { gv, href: "https://a.com/x" });
  assert.equal(semGv("https://a.com/x?gv=5"), null);
  assert.equal(semGv("https://a.com/x?gv=a.b.c.d"), null);
  assert.ok(lerGv(semGv(`https://a.com/?gv=${gv}`)!.gv, "abcd1234", AGORA));
});

test("texto do botão: sem acento e em minúsculas", () => {
  assert.equal(tipoDoTexto("Chame no WhatsApp"), "whatsapp");
  assert.equal(tipoDoTexto("ENTRAR NO GRUPO VIP DO WHATSAPP"), "clique");
  assert.equal(tipoDoTexto("ADICIONAR À SACOLA"), "sacola");
  assert.equal(tipoDoTexto("Adicionar ao carrinho"), "sacola");
  assert.equal(tipoDoTexto("Calcular frete"), "frete");
  assert.equal(tipoDoTexto("Ver tabela"), "clique");
});

test("textos: espaços juntos, sem controle, sem meio emoji e sem dado da pessoa", () => {
  assert.equal(textoLimpo("  Quero\n\to   kit ", 60), "Quero o kit");
  assert.equal(textoLimpo(`${"a".repeat(59)}😀`, 60), "a".repeat(59));
  assert.equal(textoLimpo("a\ud800b\udc00c😀", 60), "abc😀");
  assert.equal(textoLimpo("\u0000\u0085", 60), "");
  assert.equal(rotuloLimpo("Olá, ana@exemplo.com"), "Olá,");
  assert.equal(rotuloLimpo("Ligue (11) 90000-0000 já"), "Ligue já");
  assert.equal(rotuloLimpo("Contato 11 / 90000 / 0000"), "Contato");
  assert.equal(rotuloLimpo("+55 11 9–0000–0000"), "");
  assert.equal(rotuloLimpo("CPF 123.456.789-09"), "CPF");
  assert.equal(rotuloLimpo("Kit com 10 por R$ 1.299,90"), "Kit com 10 por R$ 1.299,90");
  assert.ok(rotuloLimpo("palavra ".repeat(30)).length <= 60);
});
