// apps/web/src/components/painel/chat/editor.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { edicaoDe } from "@/lib/chat/editor";
import { MODELOS } from "@/lib/chat/modelos";
import type { AbaDoChat, ChatDoPainel } from "@/lib/chat/painel";
import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";

import { TelaDoEditorDoChat } from "./editor";
import type { EditorDoChat } from "./use-editor-do-chat";

const noop = () => {};
const sim = async () => true;

// Dados fictícios: nada da loja-piloto (repo público).
const CHAT: ChatDoPainel = {
  id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a",
  publicId: "gw_abcdefgh12345678",
  nome: "Chat da Loja Exemplo",
  situacao: "published",
  versaoPublicada: 1,
  rev: 3,
  rascunho: JSON.parse(JSON.stringify(MODELOS[1].roteiro)),
  aparencia: APARENCIA_PADRAO,
  ajustes: AJUSTES_PADRAO,
  dominios: ["loja-exemplo.com.br"],
  campaignId: null,
  criadoEm: "2026-12-01T12:00:00.000Z",
  atualizadoEm: "2026-12-01T12:00:00.000Z",
};

function editor(over: Partial<EditorDoChat> = {}): EditorDoChat {
  return {
    carga: "ok",
    salvo: CHAT,
    edicao: edicaoDe(CHAT),
    pendencias: [],
    sujo: false,
    salvando: false,
    erro: null,
    mudar: noop,
    descartar: noop,
    salvar: sim,
    alternarPausa: sim,
    excluir: sim,
    recarregar: noop,
    atualizarSalvo: noop,
    limparErro: noop,
    ...over,
  };
}

const tela = (e: EditorDoChat, aba: AbaDoChat = "roteiro") =>
  renderToStaticMarkup(createElement(TelaDoEditorDoChat, { editor: e, aba, aoEscolherAba: noop, aoExcluir: noop }));

test("cabeçalho: caminho, nome, situação e a linha de onde está no ar", () => {
  const h = tela(editor());
  assert.match(h, /href="\/painel\/chat-do-site"[^>]*>Chat do site<\/a>/);
  assert.match(h, /<h1[^>]*>Chat da Loja Exemplo<\/h1>/);
  assert.match(h, /<span class="pn-chip[^"]*">No ar<\/span>/);
  assert.match(h, /No ar em loja-exemplo\.com\.br/);
});

test("as quatro abas, a ativa marcada, e o painel da aba ativa", () => {
  const h = tela(editor(), "instalar");
  for (const rotulo of ["Roteiro", "Aparência", "Instalar", "Conversas"]) assert.match(h, new RegExp(`role="tab"[^>]*>${rotulo}</button>`));
  assert.match(h, /id="aba-instalar" aria-selected="true"/);
  assert.match(h, /id="aba-roteiro" aria-selected="false"/);
  assert.match(h, /role="tabpanel" id="painel-da-aba" aria-labelledby="aba-instalar"/);
  assert.match(h, /Cole esta linha no site/);
  assert.doesNotMatch(h, /Resultados/);
});

test("ações: Salvar só com alteração; Pausar no ar; Retomar pausado; Apagar só em rascunho nunca publicado", () => {
  const limpo = tela(editor());
  assert.doesNotMatch(limpo, /Alterações não salvas/);
  assert.match(limpo, />Pausar<\/button>/);
  assert.doesNotMatch(limpo, /Apagar rascunho/);

  const sujo = tela(editor({ sujo: true }));
  assert.match(sujo, /Alterações não salvas/);
  assert.match(sujo, />Descartar<\/button>/);
  assert.match(sujo, />Salvar<\/button>/);

  assert.match(tela(editor({ salvo: { ...CHAT, situacao: "paused" } })), />Retomar<\/button>/);

  const rascunho = tela(editor({ salvo: { ...CHAT, situacao: "draft", versaoPublicada: null } }));
  assert.match(rascunho, /Rascunho · ainda não publicado/);
  assert.match(rascunho, />Apagar rascunho<\/button>/);
  assert.doesNotMatch(rascunho, />Pausar<\/button>/);
});

test("erro de rev pede Recarregar; erro de campo mostra a mensagem", () => {
  const rev = tela(editor({ erro: { campo: null, mensagem: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.", recarregar: true } }));
  assert.match(rev, /role="alert"[^>]*>[\s\S]*Outra pessoa salvou antes/);
  assert.match(rev, />Recarregar<\/button>/);
  const campo = tela(editor({ erro: { campo: "dominios.0", mensagem: "Endereço de site inválido.", recarregar: false } }));
  assert.match(campo, /Endereço de site inválido\./);
  assert.doesNotMatch(campo, />Recarregar<\/button>/);
});

test("estados de carga: esqueleto, erro, desligado e não encontrado", () => {
  assert.match(tela(editor({ carga: "carregando", salvo: null, edicao: null })), /Carregando o chat/);
  assert.match(tela(editor({ carga: "erro", salvo: null, edicao: null })), /Não deu pra abrir o chat\./);
  assert.match(tela(editor({ carga: "desligado", salvo: null, edicao: null })), /O Chat do site ainda não foi liberado para a sua loja\./);
  const sumiu = tela(editor({ carga: "nao-encontrado", salvo: null, edicao: null }));
  assert.match(sumiu, /Chat não encontrado\./);
  assert.match(sumiu, /href="\/painel\/chat-do-site"/);
});

test("Testar conversa e Publicar alterações; pendência de erro desliga o Publicar", () => {
  const ok = tela(editor());
  assert.match(ok, />Testar conversa<\/button>/);
  assert.match(ok, /<button[^>]*>Publicar alterações<\/button>/);
  assert.doesNotMatch(ok, /<button[^>]*disabled=""[^>]*>Publicar alterações<\/button>/);
  assert.doesNotMatch(ok, /Falta resolver/);

  const semNumero = { ...CHAT, ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "whatsapp" as const, numero: "" } } };
  const barrado = tela(editor({ salvo: semNumero, edicao: edicaoDe(semNumero) }));
  assert.match(barrado, /<button[^>]*disabled=""[^>]*>Publicar alterações<\/button>/);
  assert.match(barrado, /Falta resolver 1 pendência/);
  assert.match(barrado, />Testar conversa<\/button>/);
});

test("aba Instalar: site adicionado e não salvo vira \"Falta salvar\"; lista igual não avisa", () => {
  const novo = "outra-loja-exemplo.com.br";
  const h = tela(editor({ sujo: true, edicao: { ...edicaoDe(CHAT), dominios: [...CHAT.dominios, novo] } }), "instalar");
  assert.match(h, /Falta salvar/);
  assert.match(h, /O chat só abre no site novo depois de salvar\./);
  assert.doesNotMatch(h, /O site removido continua valendo/);

  const igual = tela(editor(), "instalar");
  assert.doesNotMatch(igual, /Falta salvar/);
  assert.doesNotMatch(igual, /depois de salvar\./);
  assert.doesNotMatch(igual, /continua valendo até você salvar/);
});

test("aba Instalar: site removido e não salvo avisa que continua valendo", () => {
  const h = tela(editor({ sujo: true, edicao: { ...edicaoDe(CHAT), dominios: [] } }), "instalar");
  assert.match(h, /O site removido continua valendo até você salvar\./);
  assert.doesNotMatch(h, /Falta salvar/);
});
