import assert from "node:assert/strict";
import { test } from "node:test";

import { lerContato, lerPacote, tempoDoEvento, type EventoDoPacote, type Pacote } from "./pacote";
import { SUPERFICIES, TIPOS_DE_EVENTO, TIPOS_DO_SERVIDOR } from "./tipos";

const evento = (o: Record<string, unknown> = {}): EventoDoPacote =>
  ({ i: "abcdefgh12345678", t: "pagina", a: 1_798_000_000_000, h: "www.lojaexemplo.com.br", p: "/", ...o }) as EventoDoPacote;
const pacote = (o: Record<string, unknown> = {}): Pacote =>
  ({
    v: 1, k: "gs_abcdefgh12345678", g: "7k3f2abcdefghjkmnpqrstvwx0", s: "8m4g3abcdefghjkmnpqrstvwx0", c: 0, d: "c",
    e: [evento()], ...o,
  }) as Pacote;
const ENTRADA = { w: "site", h: "www.lojaexemplo.com.br", p: "/kits" };
const passa = (p: unknown) => lerPacote(JSON.stringify(p)).ok;

test("pacote mínimo e pacote cheio passam iguais ao que entrou", () => {
  const cheio = pacote({
    k: "gw_abcdefgh12345678", c: 2, cv: 3, d: "t",
    o: {
      ...ENTRADA, r: "l.instagram.com",
      u: { s: "ig", m: "paid", c: "Kits de verão", t: "Público ç 😀", n: "Vídeo 1|120210000000000001", i: "120210000000000002" },
      a: "120210000000000001",
      x: { fbclid: "a", gclid: "b", gbraid: "c", wbraid: "d", ttclid: "e", fbc: "fb.1.1.a", fbp: "fb.1.1.1" },
    },
    e: [evento({ t: "sacola", l: "Pôr na sacola", r: "KIT-10", n: 129.9 })],
  });
  for (const p of [pacote(), cheio]) assert.deepEqual(lerPacote(JSON.stringify(p)), { ok: true, pacote: p });
  for (const t of TIPOS_DE_EVENTO) assert.ok(passa(pacote({ e: [evento({ t })] })), t);
  for (const w of SUPERFICIES.filter((s) => s !== "whatsapp")) assert.ok(passa(pacote({ o: { ...ENTRADA, w } })), w);
});

test("texto que não é um pacote", () => {
  for (const t of ["", "null", "[]", "1", '"a"', "{", "{}", JSON.stringify([pacote()])]) assert.equal(lerPacote(t).ok, false, t);
  assert.deepEqual(lerPacote("{"), { ok: false });
});

test("8.192 bytes passam, 8.193 não, e a conta é em bytes", () => {
  const texto = JSON.stringify(pacote());
  assert.ok(lerPacote(texto.padEnd(8192)).ok);
  assert.equal(lerPacote(texto.padEnd(8193)).ok, false);
  // Mesmo texto com menos de 8.192 caracteres, mas "ç" ocupa dois bytes.
  const rotulos = (letra: string) => JSON.stringify(pacote({
    e: Array.from({ length: 20 }, (_, i) => evento({ i: `evento0000000${100 + i}`, l: letra.repeat(120), r: letra.repeat(80) })),
  }));
  assert.ok(rotulos("ç").length < 8192);
  assert.ok(lerPacote(rotulos("c")).ok);
  assert.equal(lerPacote(rotulos("ç")).ok, false);
});

test("chave a mais é recusada em todos os níveis", () => {
  assert.equal(passa(pacote({ extra: 1 })), false);
  assert.equal(passa(pacote({ e: [evento({ extra: 1 })] })), false);
  assert.equal(passa(pacote({ o: { ...ENTRADA, extra: 1 } })), false);
  assert.equal(passa(pacote({ o: { ...ENTRADA, u: { z: "a" } } })), false);
  assert.equal(passa(pacote({ o: { ...ENTRADA, x: { msclkid: "a" } } })), false);
});

test("__proto__, constructor e toString são chave a mais", () => {
  const texto = JSON.stringify(pacote({ o: { ...ENTRADA, x: { fbclid: "a" } } }));
  for (const chave of ["__proto__", "constructor", "toString", "\\u005f_proto__"]) {
    for (const [onde, troca] of [['{"v":1', `{"${chave}":{"c":1},"v":1`], ['{"i":', `{"${chave}":{},"i":`], ['{"fbclid":', `{"${chave}":"a","fbclid":`]]) {
      const torto = texto.replace(onde, troca);
      assert.notEqual(torto, texto);
      assert.equal(lerPacote(torto).ok, false, torto.slice(0, 80));
    }
  }
  assert.equal(({} as Record<string, unknown>).c, undefined);
});

test("de 1 a 20 eventos", () => {
  const n = (q: number) => pacote({ e: Array.from({ length: q }, () => evento()) });
  assert.equal(passa(n(0)), false);
  assert.ok(passa(n(20)));
  assert.equal(passa(n(21)), false);
});

test("evento só do servidor e tipo desconhecido são recusados", () => {
  for (const t of [...TIPOS_DO_SERVIDOR, "compra", ""]) assert.equal(passa(pacote({ e: [evento({ t })] })), false, t);
});

test("campo fora do formato", () => {
  const tortos: Record<string, unknown>[] = [
    { v: 2 }, { k: "gx_abcdefgh12345678" }, { k: "gs_curta" }, { k: "gs_ABCDEFGH12345678" },
    { g: "7K3F2ABCDEFGHJKMNPQRSTVWX0" }, { g: "lilo2abcdefghjkmnpqrstvwx0" }, { s: "8m4g3" }, { g: "7k3f2abcdefghjkmnpqrstvwx0\n" },
    { c: 3 }, { c: "1" }, { d: "x" }, { cv: -1 }, { cv: 1.5 }, { cv: 3_000_000_000 },
    { o: { ...ENTRADA, w: "outro" } }, { o: { ...ENTRADA, h: "Loja Exemplo" } }, { o: { ...ENTRADA, h: "<b>" } },
    { o: { ...ENTRADA, p: "sem-barra" } }, { o: { ...ENTRADA, p: "/a?email=x" } }, { o: { ...ENTRADA, p: "/a#b" } },
    { o: { ...ENTRADA, p: `/${"a".repeat(200)}` } }, { o: { ...ENTRADA, r: "https://a.com/x" } },
    { o: { ...ENTRADA, a: "12a" } }, { o: { ...ENTRADA, a: "1".repeat(26) } }, { o: { ...ENTRADA, u: { c: "a".repeat(201) } } },
    { o: { ...ENTRADA, u: { i: "1".repeat(201) } } },
  ];
  for (const t of tortos) assert.equal(passa(pacote(t)), false, JSON.stringify(t));
  const eventos: Record<string, unknown>[] = [
    { i: "curto" }, { i: "abcdefgh123456789" }, { i: "abcdefgh1234567 " }, { l: "a".repeat(121) }, { r: "a".repeat(81) },
    { n: -0.01 }, { n: 1e10 }, { n: "10" }, { n: null }, { a: "1" }, { a: null }, { h: "" }, { p: "" },
  ];
  for (const t of eventos) assert.equal(passa(pacote({ e: [evento(t)] })), false, JSON.stringify(t));
  assert.equal(lerPacote(JSON.stringify(pacote()).replace("1798000000000", "1e999")).ok, false, "infinito");
  assert.ok(passa(pacote({ e: [evento({ n: 0 }), evento({ n: 9_999_999_999.99 })] })));
});

test("caractere de controle e meio emoji são recusados", () => {
  for (const ruim of ["\u0000", "\n", "\t", "\u001f", "\u007f", "\u009f", "\ud83d", "\ude00", "\ude00\ud83d"]) {
    assert.equal(passa(pacote({ e: [evento({ l: `a${ruim}b` })] })), false, JSON.stringify(ruim));
    assert.equal(passa(pacote({ o: { ...ENTRADA, u: { c: `a${ruim}` } } })), false, JSON.stringify(ruim));
    assert.equal(passa(pacote({ o: { ...ENTRADA, x: { fbclid: ruim } } })), false, JSON.stringify(ruim));
  }
  assert.ok(passa(pacote({ e: [evento({ l: "😀😀 <b>oi</b>" })] })), "HTML é texto; quem escapa é a tela");
});

test("tempo do evento é limitado, não recusado", () => {
  const agora = Date.parse("2026-12-24T12:00:00Z");
  const HORA = 3_600_000;
  const casos: [number, number][] = [
    [agora, agora],
    [agora - 23 * HORA, agora - 23 * HORA],
    [agora - 25 * HORA, agora - 24 * HORA],
    [0, agora - 24 * HORA],
    [-5, agora - 24 * HORA],
    [agora + 4 * 60_000, agora + 4 * 60_000],
    [agora + HORA, agora + 5 * 60_000],
    [1e300, agora + 5 * 60_000],
    [agora - 0.5, agora - 1],
  ];
  for (const [a, esperado] of casos) {
    assert.ok(passa(pacote({ e: [evento({ a })] })), String(a));
    assert.equal(tempoDoEvento(a, agora), esperado, String(a));
  }
});

const CONTATO = {
  v: 1,
  k: "gs_abcdefgh12345678",
  g: "7k3f2abcdefghjkmnpqrstvwxy",
  s: "9abcdefghjkmnpqrstvwxyz012",
  c: 0,
  i: "envio-0123456789",
  h: "loja-exemplo.com.br",
  p: "/contato",
  t: "(11) 90000-0000",
  m: "cliente@exemplo.com.br",
  n: "Cliente Exemplo",
};

test("lerContato aceita o formato e o contato opcional; telefone torto passa, quem confere é a rota", () => {
  assert.deepEqual(lerContato(JSON.stringify(CONTATO)), { ok: true, contato: CONTATO });
  assert.equal(lerContato(JSON.stringify({ ...CONTATO, t: "abc", m: undefined, n: undefined })).ok, true);
  const entrada = { w: "site", h: "loja-exemplo.com.br", p: "/vip" };
  assert.equal(lerContato(JSON.stringify({ ...CONTATO, cv: 3, o: entrada })).ok, true);
  assert.equal(lerContato(JSON.stringify({ ...CONTATO, o: { ...entrada, extra: 1 } })).ok, false);
});

test("lerContato recusa inteiro o que não é o formato", () => {
  const tortos: unknown[] = [
    { ...CONTATO, v: 2 },
    { ...CONTATO, k: "gs_curta" },
    { ...CONTATO, g: "x" },
    { ...CONTATO, i: "curto" },
    { ...CONTATO, p: "/contato?email=a@b.co" },
    { ...CONTATO, t: 11900000000 },
    { ...CONTATO, n: "a".repeat(300) },
    { ...CONTATO, extra: 1 },
    [],
    null,
  ];
  for (const t of tortos) assert.deepEqual(lerContato(JSON.stringify(t)), { ok: false });
  assert.deepEqual(lerContato("{"), { ok: false });
  assert.deepEqual(lerContato(`{"__proto__":{"x":1},${JSON.stringify(CONTATO).slice(1)}`), { ok: false });
  assert.deepEqual(lerContato(JSON.stringify({ ...CONTATO, n: "é".repeat(5000) })), { ok: false });
});

test("hora da resposta: em segundos; torta some sem perder o pacote nem o contato", () => {
  const com = (ct: unknown) => {
    const p = lerPacote(JSON.stringify(pacote({ c: 1, cv: 3, ct })));
    const c = lerContato(JSON.stringify({ ...CONTATO, c: 1, cv: 3, ct }));
    assert.ok(p.ok && c.ok, JSON.stringify(ct));
    assert.deepEqual([p.pacote.c, p.pacote.cv, c.contato.c, c.contato.cv], [1, 3, 1, 3]);
    assert.equal(p.pacote.ct, c.contato.ct);
    return p.pacote.ct;
  };
  // No futuro também passa: quem sabe que horas são é o coletor.
  for (const ct of [1, 1_798_000_000, 9_000_000_000_000_000]) assert.equal(com(ct), ct);
  for (const ct of [0, -5, 1.5, 1e300, "1798000000", null, true, {}, []]) assert.equal(com(ct), undefined, JSON.stringify(ct));
  assert.equal(passa(pacote({ e: [evento({ ct: 1 })] })), false, "só no pacote, não no evento");
});

test("conversa de WhatsApp e navegador zzzzz são do servidor: do navegador, recusados", () => {
  assert.equal(passa(pacote({ o: ENTRADA })), true);
  assert.equal(passa(pacote({ o: { ...ENTRADA, w: "whatsapp" } })), false);
  assert.equal(passa(pacote({ g: `zzzzz${"0".repeat(21)}` })), false);
});
