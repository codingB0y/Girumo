import assert from "node:assert/strict";
import { test } from "node:test";

import {
  chegamCem,
  comecaLotacao,
  comecaVendas,
  deVerdade,
  extenso,
  hhmm,
  mensagem,
  naMao,
  planoDeTeste,
  recomendacao,
  recomendado,
  slug,
  textoDoResultado,
  type Chaves,
} from "./contas";
import { NUMEROS } from "./textos";

const NADA: Chaves = { anuncio: false, insta: false, bling: false, monta: false };
/** As 16 combinações das quatro chaves. */
const COMBINACOES: Chaves[] = Array.from({ length: 16 }, (_, n) => ({
  anuncio: Boolean(n & 1),
  insta: Boolean(n & 2),
  bling: Boolean(n & 4),
  monta: Boolean(n & 8),
}));

test("o tempo de verdade segue o ritmo de 35 grupos em 23 minutos", () => {
  assert.equal(deVerdade(35), 23);
  assert.equal(deVerdade(36), 24);
  assert.equal(deVerdade(1), 1);
  assert.equal(extenso(1), "1 minuto");
  assert.equal(extenso(125), "2 horas e 5 minutos");
  assert.ok(textoDoResultado(36, 1).resto.includes("vão 36 minutos"));
  assert.ok(textoDoResultado(60, 2).resto.includes("vão 2 horas"));
  assert.ok(textoDoResultado(60, 1).resto.includes("vai 1 hora"));
});

test("a conta na mão: 26 dias por mês e dia de 8 horas", () => {
  assert.equal(naMao(36, 2, 1).numero, "31");
  assert.match(naMao(36, 2, 1).legenda, /^horas por mês .+4 dias/);
  const pouco = naMao(3, 1, 1);
  assert.equal(pouco.numero, "1h18");
  assert.match(pouco.legenda, /^por mês /);
  assert.doesNotMatch(pouco.legenda, /dias/);
});

test("hora do dia e endereço do link", () => {
  assert.equal(hhmm(14 * 3600 + 43 * 60), "14:43");
  assert.equal(hhmm(86_400 + 60), "00:01");
  assert.equal(slug("  Ação & Moda!  "), "acao-moda");
  assert.equal(slug("🧡"), "loja-exemplo");
});

test("perto de lotar o próximo abre, e quem passa do teto vai para ele", () => {
  assert.deepEqual([NUMEROS.abre, NUMEROS.teto], [922, 973]);
  let l = comecaLotacao(36);
  l = chegamCem(chegamCem(l, 36, NUMEROS), 36, NUMEROS);
  assert.deepEqual([l.atual, l.gente, l.nasceu], [36, 924, true]);
  l = chegamCem(l, 36, NUMEROS);
  assert.deepEqual([l.atual, l.gente, l.nasceu, l.novos], [37, 51, false, 1]);
  assert.equal(l.fala, "49 entraram no 36. As outras 51 já foram para o 37, pelo mesmo link.");
});

test("os grupos de exemplo não passam do total que ela tem", () => {
  assert.deepEqual(comecaVendas(3).grupos.map((x) => x.g), [3, 1, 2]);
  assert.equal(comecaVendas(36).grupos.length, 6);
  for (const total of [3, 4, 36, 60]) {
    const v = comecaVendas(total);
    for (const { g } of v.clientes) assert.ok(v.grupos.some((x) => x.g === g), `${total}: VIP ${g}`);
  }
});

test("o tamanho recomendado em cada combinação das quatro chaves", () => {
  for (const c of COMBINACOES) {
    const nome = JSON.stringify(c);
    const esperado = c.monta || c.bling ? "g" : c.anuncio ? "m" : "p";
    assert.equal(recomendado(c), esperado, nome);
    const r = recomendacao(c, 36, NUMEROS);
    assert.equal(r.tamanho, esperado, nome);
    // O Instagram só é cobrado à parte no P e no M.
    const aparte = c.insta && esperado !== "g";
    assert.equal(Boolean(r.instagram), aparte, nome);
    assert.equal(Boolean(r.comInstagram), aparte, nome);
    if (aparte) assert.match(r.frase, esperado === "m" ? /R\$\s594/ : /R\$\s494/, nome);
    if (c.monta) assert.match(r.frase, /gente monta/, nome);
    else if (c.bling) assert.match(r.frase, /Bling/, nome);
    if (c.insta && esperado === "g") assert.match(r.frase, /Instagram já vem junto/, nome);
  }
  assert.deepEqual([planoDeTeste("p"), planoDeTeste("m"), planoDeTeste("g")], ["p", "m", "m"]);
});

test("a mensagem do WhatsApp, sem e com o nome da loja", () => {
  assert.equal(
    mensagem({ ...NADA, loja: "  ", grupos: 36 }),
    "Oi! Tenho 36 grupos no WhatsApp. Quero ver a Girumo funcionando neles. Acho que o meu é o P.",
  );
  assert.ok(mensagem({ ...NADA, loja: "Exemplo", grupos: 36 }).startsWith("Oi! Aqui é da loja Exemplo. Tenho 36 grupos"));
  assert.ok(mensagem({ ...NADA, loja: "Loja Exemplo", grupos: 36 }).startsWith("Oi! Aqui é da Loja Exemplo. "));
  assert.equal(
    mensagem({ loja: "", grupos: 40, anuncio: true, insta: true, bling: false, monta: false }),
    "Oi! Tenho 40 grupos no WhatsApp, faço anúncio e quero que quem comenta no Instagram receba o link do grupo. Quero ver a Girumo funcionando neles. Acho que o meu é o M com o Instagram à parte.",
  );
  assert.equal(
    mensagem({ loja: "", grupos: 8, anuncio: true, insta: true, bling: true, monta: true }),
    "Oi! Tenho 8 grupos no WhatsApp, faço anúncio, uso o Bling e quero que quem comenta no Instagram receba o link do grupo. Quero que vocês montem para mim, no G.",
  );
});
