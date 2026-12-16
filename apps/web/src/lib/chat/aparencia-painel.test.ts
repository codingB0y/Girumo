// apps/web/src/lib/chat/aparencia-painel.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import type { Aparencia } from "@/lib/chat/tipos";
import { lerDoCarregador } from "@/lib/chat/widget/mensagens";

import {
  ABRIR_SOZINHO_PADRAO,
  AVISO_DE_CONTRASTE,
  avisoDeContraste,
  ehPronto,
  fotoNoPainel,
  iniciais,
  mensagemDeAparencia,
  mensagensDoInicio,
  origemDaPrevia,
  TAMANHO_DA_PREVIA,
  textoDoAbrirSozinho,
  urlDaFoto,
} from "./aparencia-painel";

const SITE = "https://www.girumo.com.br";
const APARENCIA: Aparencia = {
  nome: "Loja Exemplo",
  linha: "Atendimento",
  foto: null,
  cores: { topo: "#173F68", botoes: "#E98B2B", respostas: "#D6E6F6" },
  letra: "sistema",
  balao: { ligado: true, texto: "Fale com a gente", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
};

test("avisoDeContraste: as cores do padrão passam; o cinza do meio não", () => {
  for (const cor of ["#173F68", "#E98B2B", "#D6E6F6", "#000000", "#FFFFFF"]) assert.equal(avisoDeContraste(cor), null, cor);
  assert.equal(avisoDeContraste("#808080"), AVISO_DE_CONTRASTE);
  assert.equal(avisoDeContraste("azul"), null);
});

test("iniciais: duas primeiras palavras, maiúsculas", () => {
  assert.equal(iniciais("Loja Exemplo do Sul"), "LE");
  assert.equal(iniciais("  exemplo  "), "E");
  assert.equal(iniciais(""), "");
});

test("foto: endereço público no www e caminho relativo no painel", () => {
  assert.equal(urlDaFoto("abc_123", SITE), "https://www.girumo.com.br/api/p/media/abc_123");
  assert.equal(fotoNoPainel("https://www.girumo.com.br/api/p/media/abc_123", SITE), "/api/p/media/abc_123");
  assert.equal(fotoNoPainel("https://projeto.supabase.co/x.png", SITE), "https://projeto.supabase.co/x.png");
  assert.equal(fotoNoPainel(null, SITE), null);
});

test("textoDoAbrirSozinho acompanha o número; sem número, o padrão", () => {
  assert.equal(textoDoAbrirSozinho(45), "Abrir o chat sozinho depois de 45 segundos na página");
  assert.equal(textoDoAbrirSozinho(null), `Abrir o chat sozinho depois de ${ABRIR_SOZINHO_PADRAO} segundos na página`);
});

test("origemDaPrevia: absoluta, relativa e lixo", () => {
  assert.equal(origemDaPrevia("https://www.girumo.com.br/chat/gw_abcdefgh12345678?teste=t", "https://app.girumo.com.br/painel"), SITE);
  assert.equal(origemDaPrevia("/chat/gw_abcdefgh12345678?teste=t", "http://localhost:3000/painel"), "http://localhost:3000");
  assert.equal(origemDaPrevia("javascript:alert(1)", "https://app.girumo.com.br/"), null);
});

test("as mensagens do painel passam no leitor da conversa, na ordem ola, abrir, aparencia", () => {
  const msgs = mensagensDoInicio(APARENCIA);
  assert.deepEqual(msgs.map((m) => m.tipo), ["ola", "abrir", "aparencia"]);
  for (const m of msgs) assert.deepEqual(lerDoCarregador(JSON.parse(JSON.stringify(m))), m);
  assert.equal((msgs[0] as { largura: number }).largura, TAMANHO_DA_PREVIA.largura);
  assert.deepEqual(lerDoCarregador(mensagemDeAparencia(APARENCIA)), mensagemDeAparencia(APARENCIA));
});

test("ehPronto só para o pronto da conversa", () => {
  assert.equal(ehPronto({ girumoChat: 1, tipo: "pronto" }), true);
  assert.equal(ehPronto({ girumoChat: 1, tipo: "tamanho" }), false);
  assert.equal(ehPronto({ tipo: "pronto" }), false);
  assert.equal(ehPronto("pronto"), false);
});
