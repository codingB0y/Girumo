import assert from "node:assert/strict";
import { test } from "node:test";

import { corpoDosAjustes, corpoDaPagina, lerTelefones, mudarAviso, textoDaChave } from "./ajustes";
import { TEXTO_MAX, TEXTO_PADRAO } from "./aviso";

test("telefone em qualquer formato vira a chave, sem repetir, e a chave salva continua igual", () => {
  const r = lerTelefones(["+55 (11) 90000-0000", "11 0000-0000", "1100000000", "(21) 3333-4444"]);
  assert.deepEqual(r, { ok: true, chaves: ["1100000000", "2133334444"] });
});

test("número torto diz a posição e nunca repete o que foi digitado", () => {
  const r = lerTelefones(["11 90000-0000", "12345"]);
  assert.deepEqual(r, { ok: false, posicao: 2 });
});

test("textoDaChave", () => {
  assert.equal(textoDaChave("1100000000"), "(11) 0000-0000");
});

test("corpo dos ajustes: campo a mais, lista grande e funil torto são recusados", () => {
  const funil = { chave: "f_natal", nome: "Natal", paginas: ["loja-exemplo.com.br/natal"] };
  assert.ok(corpoDosAjustes.safeParse({ dominios: ["a.com.br"], funis: [funil] }).success);
  for (const corpo of [
    {},
    { tenant_id: "x", dominios: [] },
    { chave: "gs_x" },
    { dominios: Array(21).fill("a.com.br") },
    { checkout: Array(6).fill("a.com.br") },
    { telefones: Array(31).fill("11900000000") },
    { funis: Array(6).fill(funil) },
    { funis: [funil, funil] },
    { funis: [{ ...funil, chave: "natal" }] },
    { funis: [{ ...funil, extra: 1 }] },
    { funis: [{ ...funil, nome: "  " }] },
    { funis: [{ ...funil, paginas: ["sem-caminho"] }] },
    { funis: [{ ...funil, paginas: ["a.com.br/x?y=1"] }] },
  ]) {
    assert.equal(corpoDosAjustes.safeParse(corpo).success, false, JSON.stringify(corpo).slice(0, 80));
  }
});

test("corpo da página: pede o que mudar, e nada além", () => {
  const p = { host: "loja-exemplo.com.br", caminho: "/oferta" };
  assert.ok(corpoDaPagina.safeParse({ ...p, funil: "vip" }).success);
  assert.ok(corpoDaPagina.safeParse({ ...p, ignorada: true }).success);
  assert.ok(corpoDaPagina.safeParse({ ...p, formulario: "desligado" }).success);
  for (const corpo of [p, { ...p, funil: "f_natal" }, { ...p, formulario: "achado" }, { ...p, ignorada: true, source: "auto" }]) {
    assert.equal(corpoDaPagina.safeParse(corpo).success, false, JSON.stringify(corpo));
  }
});

const DESLIGADO = {
  modo: "sem_aviso" as const, versao: 1, texto: null, link: null, sem_visita: true, declarado_em: null, declarado_por: null,
};
const QUEM = { id: "usuario-1", agora: "2026-12-24T12:00:00.000Z" };
const LINK = "https://loja-exemplo.com.br/privacidade";

const mudado = (atual: Parameters<typeof mudarAviso>[0], pedido: Parameters<typeof mudarAviso>[1]) => {
  const r = mudarAviso(atual, pedido, QUEM);
  assert.ok(r.ok, JSON.stringify(pedido));
  return r.aviso;
};

test("aviso: só texto diferente do que vale sobe a versão; ligar grava o texto", () => {
  const ligado = mudado(DESLIGADO, { ligado: true, politica: true, link: LINK });
  assert.deepEqual(ligado, { ...DESLIGADO, modo: "aviso", texto: TEXTO_PADRAO, link: LINK });
  assert.equal(mudado(ligado, { texto: `  ${TEXTO_PADRAO}  ` }).versao, 1);
  assert.equal(mudado(DESLIGADO, { texto: TEXTO_PADRAO }).versao, 1);
  const outro = mudado(ligado, { texto: "Podemos\r\nanotar?\u0000" });
  assert.equal(outro.versao, 2);
  assert.equal(outro.texto, "Podemos anotar?");
  assert.equal(mudado(outro, { link: `${LINK}-2`, vendaSemVisita: false }).versao, 2);
  assert.equal(mudado(outro, { ligado: false }).versao, 2);
  // Linha velha ou torta.
  assert.equal(mudado({} as typeof DESLIGADO, { vendaSemVisita: true }).versao, 1);
});

test("aviso: ligar pede política declarada e link; ligado não fica sem link", () => {
  const ligado = { ...DESLIGADO, modo: "aviso" as const, link: LINK };
  for (const [atual, pedido] of [
    [DESLIGADO, { ligado: true, link: LINK }],
    [DESLIGADO, { ligado: true, politica: true }],
    [DESLIGADO, { ligado: true, politica: false, link: LINK }],
    [ligado, { link: "" }],
    [DESLIGADO, { link: "http://loja-exemplo.com.br/segredo" }],
    [DESLIGADO, { texto: " \n " }],
    [DESLIGADO, { texto: "a".repeat(TEXTO_MAX + 1) }],
  ] as const) {
    const r = mudarAviso(atual, pedido, QUEM);
    assert.equal(r.ok, false, JSON.stringify(pedido).slice(0, 80));
    assert.ok(!r.ok && !r.erro.includes("segredo"));
  }
  assert.equal(mudado(ligado, { ligado: true }).modo, "aviso");
  assert.equal(mudado(ligado, { ligado: false, link: "" }).link, null);
});

test("aviso: a declaração da lista guarda quem e quando, uma vez", () => {
  const declarado = mudado(DESLIGADO, { lista: true });
  assert.equal(declarado.declarado_em, QUEM.agora);
  assert.equal(declarado.declarado_por, QUEM.id);
  const de_antes = { ...declarado, declarado_em: "2026-01-01T00:00:00.000Z", declarado_por: "outro" };
  assert.deepEqual(mudado(de_antes, { lista: true }), de_antes);
  const desfeita = mudado(de_antes, { lista: false });
  assert.equal(desfeita.declarado_em, null);
  assert.equal(desfeita.declarado_por, null);
});

test("corpo do aviso: nada a mais e ao menos um campo", () => {
  assert.ok(corpoDosAjustes.safeParse({ aviso: { ligado: false } }).success);
  for (const aviso of [{}, { versao: 9 }, { ligado: true, declarado_por: "x" }, { texto: 1 }, { ligado: "sim" }]) {
    assert.equal(corpoDosAjustes.safeParse({ aviso }).success, false, JSON.stringify(aviso));
  }
});

test("termos do Google: quem e quando, uma vez; mudar o resto do aviso não os perde; desfazer apaga", () => {
  const aceito = mudado(DESLIGADO, { termosDoGoogle: true });
  assert.deepEqual([aceito.termos_google_em, aceito.termos_google_por], [QUEM.agora, QUEM.id]);
  const deAntes = { ...aceito, termos_google_em: "2026-01-01T00:00:00.000Z", termos_google_por: "outro" };
  assert.deepEqual(mudado(deAntes, { termosDoGoogle: true }), deAntes);
  assert.deepEqual(mudado(deAntes, { vendaSemVisita: false }), { ...deAntes, sem_visita: false });
  assert.deepEqual(mudado(deAntes, { termosDoGoogle: false }), DESLIGADO);
  // Os da Meta são outros: um não vale pelo outro.
  const daMeta = mudado(DESLIGADO, { termosDaMeta: true });
  assert.deepEqual([daMeta.termos_meta_em, daMeta.termos_meta_por, daMeta.termos_google_em], [QUEM.agora, QUEM.id, undefined]);
  assert.deepEqual(mudado(daMeta, { termosDoGoogle: false }), daMeta);
  assert.deepEqual(mudado(daMeta, { termosDaMeta: false }), DESLIGADO);
});

test("aviso que nasceu ligado sem link: o resto muda; só ligar ou apagar o link é recusado", () => {
  const nascido = { ...DESLIGADO, modo: "aviso" as const, texto: TEXTO_PADRAO };
  assert.equal(mudado(nascido, { termosDoGoogle: true }).termos_google_em, QUEM.agora);
  assert.equal(mudado(nascido, { vendaSemVisita: false }).sem_visita, false);
  // A tela manda o campo do link vazio junto do texto: não há o que apagar.
  assert.equal(mudado(nascido, { texto: "Podemos anotar?", link: "" }).versao, 2);
  assert.equal(mudado(nascido, { ligado: false }).modo, "sem_aviso");
  assert.equal(mudado(nascido, { link: LINK }).link, LINK);
  const comLink = { ...nascido, link: LINK };
  assert.equal(mudarAviso(comLink, { link: "" }, QUEM).ok, false);
});
