// apps/web/src/lib/chat/widget/mensagens-aparencia.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { LETRAS_DO_CHAT, LIMITES_DA_APARENCIA } from "@/lib/chat/schema";
import type { Aparencia } from "@/lib/chat/tipos";
import { APP_HOST } from "@/lib/domain-redirects";

import { aparenciaLimpa, lerDoCarregador, ORIGEM_DO_PAINEL, origemDoPainel, TETOS_DA_APARENCIA } from "./mensagens";

const APARENCIA: Aparencia = {
  nome: "Loja Exemplo",
  linha: "Atendimento",
  foto: "https://www.girumo.com.br/api/p/media/abc123",
  cores: { topo: "#173F68", botoes: "#E98B2B", respostas: "#D6E6F6" },
  letra: "lexend",
  balao: { ligado: true, texto: "Fale com a gente", lado: "esquerda", abrirSozinhoSeg: 20, telaCheiaNoCelular: false },
};

test("os tetos e a origem do painel repetidos aqui são os do schema e do domain-redirects", () => {
  for (const chave of Object.keys(TETOS_DA_APARENCIA) as (keyof typeof TETOS_DA_APARENCIA)[]) {
    assert.equal(TETOS_DA_APARENCIA[chave], LIMITES_DA_APARENCIA[chave], chave);
  }
  assert.equal(ORIGEM_DO_PAINEL, `https://${APP_HOST}`);
  for (const letra of LETRAS_DO_CHAT) assert.ok(aparenciaLimpa({ ...APARENCIA, letra }), letra);
});

test("origemDoPainel: o painel de produção ou a própria origem; nunca outra nem \"null\"", () => {
  const propria = "https://www.girumo.com.br";
  assert.equal(origemDoPainel("https://app.girumo.com.br", propria), true);
  assert.equal(origemDoPainel(propria, propria), true);
  assert.equal(origemDoPainel("http://localhost:3000", "http://localhost:3000"), true);
  assert.equal(origemDoPainel("https://loja-exemplo.com.br", propria), false);
  assert.equal(origemDoPainel("https://app.girumo.com.br.loja-exemplo.com.br", propria), false);
  assert.equal(origemDoPainel("null", "null"), false);
});

test("aparencia: a mensagem do painel sai com um objeto novo, só com as chaves do tipo", () => {
  const sujo = { ...APARENCIA, extra: 1, cores: { ...APARENCIA.cores, outra: "#000000" }, balao: { ...APARENCIA.balao, x: true } };
  const m = lerDoCarregador({ girumoChat: 1, tipo: "aparencia", aparencia: sujo });
  assert.deepEqual(m, { girumoChat: 1, tipo: "aparencia", aparencia: APARENCIA });
  assert.deepEqual(aparenciaLimpa({ ...APARENCIA, foto: null, nome: "", balao: { ...APARENCIA.balao, texto: "", abrirSozinhoSeg: null } }), {
    ...APARENCIA,
    foto: null,
    nome: "",
    balao: { ...APARENCIA.balao, texto: "", abrirSozinhoSeg: null },
  });
});

test("aparencia: qualquer campo torto derruba a mensagem inteira", () => {
  const tortos: unknown[] = [
    null,
    "x",
    { ...APARENCIA, cores: undefined },
    { ...APARENCIA, balao: undefined },
    { ...APARENCIA, nome: "x".repeat(61) },
    { ...APARENCIA, linha: 3 },
    { ...APARENCIA, foto: "http://www.girumo.com.br/a.png" },
    { ...APARENCIA, foto: "javascript:alert(1)" },
    { ...APARENCIA, foto: `https://${"a".repeat(500)}` },
    { ...APARENCIA, letra: "comic" },
    { ...APARENCIA, cores: { ...APARENCIA.cores, topo: "red" } },
    { ...APARENCIA, cores: { ...APARENCIA.cores, botoes: "#FFF" } },
    { ...APARENCIA, cores: { ...APARENCIA.cores, respostas: "#12345G" } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, lado: "meio" } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, ligado: "sim" } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, texto: "x".repeat(41) } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, abrirSozinhoSeg: 2 } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, abrirSozinhoSeg: 121 } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, abrirSozinhoSeg: 20.5 } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, telaCheiaNoCelular: undefined } },
  ];
  for (const t of tortos) {
    assert.equal(aparenciaLimpa(t), null, JSON.stringify(t));
    assert.equal(lerDoCarregador({ girumoChat: 1, tipo: "aparencia", aparencia: t }), null);
  }
});
