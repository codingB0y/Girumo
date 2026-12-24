import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { codigoCurto, codigosNoTexto, comCodigo, lerGv, montarGv, novaChave } from "./codigo";

const sorteio = (n: number) => new Uint8Array(randomBytes(n));
const VISITANTE = "7k3f2abcdefghjkmnpqrstvwx0";
const VISITA = "8m4g3abcdefghjkmnpqrstvwx0";

test("novaChave: 26 do alfabeto, e os 5 primeiros sempre com letra e número", () => {
  const vistas = new Set<string>();
  for (let i = 0; i < 10_000; i++) {
    const chave = novaChave(sorteio);
    assert.match(chave, /^[0-9a-hjkmnp-tv-z]{26}$/);
    assert.match(chave.slice(0, 5), /[a-z]/);
    assert.match(chave.slice(0, 5), /[0-9]/);
    vistas.add(chave);
  }
  assert.equal(vistas.size, 10_000);
});

test("novaChave: pede 16 bytes, usa todos e sorteia de novo quando o começo não serve", () => {
  const pedidos: number[] = [];
  const filas = [new Uint8Array(16), new Uint8Array(16).fill(0xff), Uint8Array.from({ length: 16 }, (_, i) => i * 16 + i)];
  const chave = novaChave((n) => {
    pedidos.push(n);
    return filas[pedidos.length - 1];
  });
  assert.deepEqual(pedidos, [16, 16, 16]);
  // 00 11 22 33 44 … ff em grupos de 5 bits, com dois zeros no fim.
  assert.equal(chave, "008j4ct4ank7f24snaxwsqfezw");
});

test("novaChave: sorteio quebrado não trava a página", () => {
  assert.throws(() => novaChave((n) => new Uint8Array(n)));
  assert.throws(() => novaChave(() => new Uint8Array(4)));
});

test("codigoCurto", () => {
  assert.equal(codigoCurto(VISITANTE), "7K3F2");
});

test("codigosNoTexto: o que a vendedora digita", () => {
  const casos: [string, string[]][] = [
    ["7K3F2", ["7K3F2"]],
    ["7k3f2", ["7K3F2"]],
    ["7K3FZ", ["7K3FZ"]],
    ["cliente 7k3fz, retira amanhã", ["7K3FZ"]],
    // O por 0, I e L por 1.
    ["7KOF2", ["7K0F2"]],
    ["7kIf2 e 7klf2", ["7K1F2"]],
    ["Oi! (CAT·7K3F2)", ["7K3F2"]],
    ["Oi! (CAT · 7K3F2)", ["7K3F2"]],
    ["Oi! (7K3F2)", ["7K3F2"]],
    ["Oi! ( 7k3f2 )", ["7K3F2"]],
    ["Quero ver\nCódigo VIP·7K3F2", ["7K3F2"]],
    // Código escrito só com letra (0 virou O): entre parênteses vale, solto não.
    ["Oi! (KOFAB)", ["K0FAB"]],
    ["pedido KOFAB", []],
    // Entre parênteses primeiro, depois solto; sem repetir.
    ["8m4g3 e (7K3F2) e 7k3f2 de novo", ["7K3F2", "8M4G3"]],
    ["*7K3F2* e _8M4G3_", ["7K3F2", "8M4G3"]],
  ];
  for (const [texto, esperado] of casos) assert.deepEqual(codigosNoTexto(texto), esperado, texto);
});

test("codigosNoTexto: o que não é código", () => {
  const nada = [
    "", "CARTA", "LOJAS", "carta para as lojas", "pedido 12345", "CEP 74000-000", "74000000", "tamanho P M G 10",
    "7K3F", "7K3F22", "7K3U2", "ação7K3F2", "7K3F2ção", "(CAT)", "(11) 90000-0000", "R$ 129,90",
  ];
  for (const texto of nada) assert.deepEqual(codigosNoTexto(texto), [], texto);
});

test("codigosNoTexto: no máximo 10, e texto enorme não trava", () => {
  const muitos = Array.from({ length: 30 }, (_, i) => `7K3${"ABCDEFGHJK"[i % 10]}${2 + Math.floor(i / 10)}`).join(" ");
  assert.equal(codigosNoTexto(muitos).length, 10);
  const antes = performance.now();
  for (const c of ["(", " ", "·", "a", "( "]) codigosNoTexto(c.repeat(200_000));
  assert.ok(performance.now() - antes < 2000);
});

test("comCodigo: os formatos do contrato", () => {
  const casos: [string, string][] = [
    ["Oi! (CAT)", "Oi! (CAT·7K3F2)"],
    ["Oi!", "Oi! (7K3F2)"],
    ["Oi!\n\n", "Oi! (7K3F2)"],
    ["Oi! Vim pela página da loja.\nCódigo VIP", "Oi! Vim pela página da loja.\nCódigo VIP·7K3F2"],
    ["Oi!\nCódigo KIT 10", "Oi!\nCódigo KIT 10·7K3F2"],
    ["", "(7K3F2)"],
    // Já tem: troca.
    ["Oi! (8M4G3)", "Oi! (7K3F2)"],
    ["Oi! (CAT·8M4G3)", "Oi! (CAT·7K3F2)"],
    ["Oi!\nCódigo VIP·8M4G3", "Oi!\nCódigo VIP·7K3F2"],
    ["Oi!\nCódigo 8M4G3", "Oi!\nCódigo 7K3F2"],
    // Parêntese no meio da frase, ou com frase dentro, não é etiqueta.
    ["Oi (tudo bem)? Quero o kit", "Oi (tudo bem)? Quero o kit (7K3F2)"],
    ["Quero o kit (com frete grátis)", "Quero o kit (com frete grátis) (7K3F2)"],
    ["Código VIP\nOi!", "Código VIP\nOi! (7K3F2)"],
  ];
  for (const [mensagem, esperado] of casos) {
    const uma = comCodigo(mensagem, "7K3F2");
    assert.equal(uma, esperado);
    assert.equal(comCodigo(uma, "7K3F2"), uma, "repetir não muda");
    assert.deepEqual(codigosNoTexto(uma)[0], "7K3F2");
  }
});

test("comCodigo: etiqueta de qualquer tamanho troca o código em vez de somar outro", () => {
  for (let n = 1; n <= 40; n++) {
    for (const mensagem of [`Oi! (${"V".repeat(n)})`, `Oi!\nCódigo ${"V".repeat(n)}`]) {
      const uma = comCodigo(mensagem, "8M4G3");
      assert.equal(comCodigo(uma, "8M4G3"), uma, mensagem);
      assert.deepEqual(codigosNoTexto(comCodigo(uma, "7K3F2")), ["7K3F2"], mensagem);
    }
  }
});

test("comCodigo: no teto encurta o texto, nunca o código", () => {
  const longo = "a".repeat(1000);
  for (const [mensagem, fim] of [
    [longo, " (7K3F2)"],
    [`${longo} (CAT)`, " (CAT·7K3F2)"],
    [`${longo}\nCódigo VIP`, "\nCódigo VIP·7K3F2"],
  ]) {
    const pronta = comCodigo(mensagem, "7K3F2");
    assert.equal(pronta.length, 1000);
    assert.ok(pronta.endsWith(`a${fim}`));
    assert.equal(comCodigo(pronta, "7K3F2"), pronta);
  }
  assert.equal(comCodigo("Oi, tudo bem?", "7K3F2", 12), "Oi, (7K3F2)");
  assert.equal(comCodigo(`Código ${"x".repeat(20)}`, "7K3F2", 15), "(7K3F2)");
});

test("comCodigo: não parte emoji ao meio (o link quebraria no encodeURIComponent)", () => {
  for (let teto = 10; teto < 20; teto++) {
    const pronta = comCodigo("😀".repeat(20), "7K3F2", teto);
    assert.ok(pronta.length <= teto);
    assert.doesNotThrow(() => encodeURIComponent(pronta));
  }
});

test("gv: leva visitante e visita, por 2 minutos, só na mesma loja", () => {
  const agora = new Date("2026-12-24T12:00:30Z");
  const mais = (s: number) => new Date(agora.getTime() + s * 1000);
  const gv = montarGv(VISITANTE, VISITA, "abcd1234", agora);
  const certo = { visitante: VISITANTE, visita: VISITA };
  assert.match(gv, new RegExp(`^${VISITANTE}\\.${VISITA}\\.[0-9a-z]+\\.abcd1234$`));
  assert.equal(encodeURIComponent(gv), gv);
  assert.deepEqual(lerGv(gv, "abcd1234", agora), certo);
  assert.deepEqual(lerGv(gv, "abcd1234", mais(120)), certo);
  assert.equal(lerGv(gv, "abcd1234", mais(180)), null);
  assert.deepEqual(lerGv(gv, "abcd1234", mais(-60)), certo, "celular 1 minuto adiantado em relação ao servidor");
  assert.equal(lerGv(gv, "abcd1234", mais(-120)), null, "do futuro");
  assert.equal(lerGv(gv, "outra123", agora), null, "de outra loja");
});

test("gv torto", () => {
  const agora = new Date("2026-12-24T12:00:30Z");
  const minuto = Math.floor(agora.getTime() / 60_000).toString(36);
  const tortos = [
    "", "...", "a.b.c.d", `${VISITANTE}.${VISITA}.${minuto}`, `${VISITANTE}.${VISITA}.${minuto}.loja.mais`,
    `${VISITANTE}.${VISITA}..loja`, `${VISITANTE}.${VISITA}.-1.loja`, `${VISITANTE}.${VISITA}.${minuto}!.loja`,
    `${VISITANTE.toUpperCase()}.${VISITA}.${minuto}.loja`, `${VISITANTE}.curta.${minuto}.loja`,
  ];
  for (const gv of tortos) assert.equal(lerGv(gv, "loja", agora), null, gv);
  assert.equal(lerGv(`${VISITANTE}.${VISITA}.${minuto}.`, "", agora), null, "sem loja");
});

test("comCodigo não trava com mensagem gigante cheia de pontos", () => {
  const inicio = Date.now();
  comCodigo(`(${"a·".repeat(50_000)}b c)`, "7K3F2");
  assert.ok(Date.now() - inicio < 1000);
});
