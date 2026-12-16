// apps/web/src/components/painel/chat/aba-roteiro.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { edicaoDe } from "@/lib/chat/editor";
import { MODELOS } from "@/lib/chat/modelos";
import type { ChatDoPainel } from "@/lib/chat/painel";
import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { ChatFlow } from "@/lib/chat/tipos";

import { noDoErro, TelaDoRoteiro } from "./aba-roteiro";
import type { EditorDoChat } from "./use-editor-do-chat";

const noop = () => {};
const sim = async () => true;

// Dados fictícios: nada da loja-piloto (repo público).
const atacado = (): ChatFlow => JSON.parse(JSON.stringify(MODELOS[0].roteiro));
const chat = (rascunho: ChatFlow, over: Partial<ChatDoPainel> = {}): ChatDoPainel => ({
  id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a",
  publicId: "gw_abcdefgh12345678",
  nome: "Chat da Loja Exemplo",
  situacao: "published",
  versaoPublicada: 2,
  rev: 3,
  rascunho,
  aparencia: APARENCIA_PADRAO,
  ajustes: AJUSTES_PADRAO,
  dominios: ["loja-exemplo.com.br"],
  campaignId: null,
  criadoEm: "2026-12-01T12:00:00.000Z",
  atualizadoEm: "2026-12-01T12:00:00.000Z",
  ...over,
});

function editor(c: ChatDoPainel, over: Partial<EditorDoChat> = {}): EditorDoChat {
  return {
    carga: "ok",
    salvo: c,
    edicao: edicaoDe(c),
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

const tela = (e: EditorDoChat, aberto: string | null = null) =>
  renderToStaticMarkup(createElement(TelaDoRoteiro, { editor: e, aberto, aoAbrir: noop }));

test("lista numerada com rótulo e resumo de cada bloco; alternador com a Árvore desligada", () => {
  const h = tela(editor(chat(atacado())));
  assert.match(h, /As perguntas saem na ordem\. Em cada opção você escolhe: segue, ou para aqui num final\./);
  assert.match(h, /No ar: versão 2\./);
  assert.match(h, /value="Chat da Loja Exemplo"/);
  assert.match(h, /aria-pressed="true"[^>]*>Lista<\/button>/);
  assert.match(h, /disabled=""[^>]*>Árvore <span[^>]*>fase 2<\/span><\/button>/);
  for (const texto of ["Mensagem", "Campo · nome", "Campo · WhatsApp", "Campo · e-mail", "só texto", "guarda em Nome", "5 opções · 4 seguem · 1 para aqui", "4 opções · todas seguem", "só para quem passou", "guarda em E-mail · dá para pular"]) {
    assert.ok(h.includes(texto), texto);
  }
  assert.equal((h.match(/<li /g) ?? []).length >= 9, true);
  assert.match(h, />Adicionar bloco<\/button>/);
});

test("pergunta aberta: texto, opções com destino, Desqualifica e o rótulo do resumo", () => {
  const h = tela(editor(chat(atacado())), "uso");
  assert.match(h, /O que o chat pergunta/);
  assert.match(h, /value="Você compra pra quê\?"/);
  assert.match(h, /aria-label="Texto da opção 5"[^>]*value="É pra minha família"/);
  assert.match(h, /<option value="fim_familia" selected="">Para aqui → Só pra família<\/option>/);
  assert.equal((h.match(/>Desqualifica</g) ?? []).length, 1);
  assert.match(h, />Adicionar opção<\/button>/);
  assert.match(h, /Nome no resumo da vendedora/);
  assert.match(h, /value="Pra quê"/);
  assert.match(h, /Prévia do bloco 3/);
  assert.match(h, /Atendimento · pergunta 1 de 5/);
  assert.match(h, />Apagar bloco<\/button>/);
});

test("campo aberto: Pode pular só fora do WhatsApp", () => {
  const email = tela(editor(chat(atacado())), "email");
  assert.match(email, /type="checkbox"[^>]*checked=""/);
  assert.match(email, /Pode pular/);
  assert.match(email, /Seu e-mail é só pra achar o seu cadastro na hora do pedido\./);
  const zap = tela(editor(chat(atacado())), "zap");
  assert.doesNotMatch(zap, /Pode pular/);
  assert.match(zap, /O WhatsApp não dá para pular: sem ele não existe lead\./);
  assert.match(zap, /Seu número vai só pra vendedora te chamar\./);
});

test("finais, a regra só de leitura e o resumo do roteiro", () => {
  const h = tela(editor(chat(atacado())));
  assert.match(h, /Finais/);
  assert.match(h, />Novo final<\/button>/);
  assert.match(h, /Etiqueta quente quando “Quando” = Essa semana e \(/);
  assert.match(h, /Editar a regra chega na fase 2\./);
  assert.match(h, />Tirar a regra<\/button>/);
  for (const nome of ["Lead quente", "Lead morno", "Só pra família", "Verba abaixo do mínimo", "Só pesquisando"]) assert.ok(h.includes(nome), nome);
  assert.match(h, /Mostra o texto do final e o horário de atendimento\. Etiqueta quente\./);
  assert.match(h, /Resumo do roteiro/);
  assert.match(h, /Campos \(nome, WhatsApp, e-mail\)/);
  assert.match(h, /2 \+ 3/);
  assert.match(h, /O WhatsApp é pedido só depois da última pergunta\./);
  assert.match(h, /Nada pendente\. Dá para publicar\./);
  assert.match(h, /Abra um bloco para ver como ele aparece\./);
});

test("pendências ao vivo: destino sem número e regra órfã com Tirar a regra", () => {
  const semQuando = atacado();
  semQuando.nodes = semQuando.nodes.filter((n) => n.id !== "quando");
  semQuando.edges = semQuando.edges
    .filter((a) => a.from !== "quando")
    .map((a) => (a.to === "quando" ? { ...a, to: "zap" } : a));
  const c = chat(semQuando, { ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "whatsapp", numero: "" } } });
  const h = tela(editor(c));
  assert.match(h, /Falta o número do WhatsApp da vendedora \(aba Instalar\)\./);
  assert.match(h, /A regra olha a resposta de uma pergunta que não existe mais\./);
  assert.equal((h.match(/>Tirar a regra<\/button>/g) ?? []).length, 2);
});

test("roteiro fora da lista: só a árvore abre", () => {
  const separa = atacado();
  separa.edges = separa.edges.map((a) => (a.from === "uso" && a.out === "loja" ? { ...a, to: "verba" } : a));
  const h = tela(editor(chat(separa)));
  assert.match(h, /Ele só abre no editor em árvore, que chega na fase 2\./);
  assert.doesNotMatch(h, />Adicionar bloco<\/button>/);
});

test("noDoErro: o caminho do PATCH vira o id do bloco", () => {
  const r = atacado();
  assert.equal(noDoErro(r, "rascunho.nodes.2.text"), "uso");
  assert.equal(noDoErro(r, "rascunho.nodes.99.text"), null);
  assert.equal(noDoErro(r, "nome"), null);
  assert.equal(noDoErro(r, null), null);
});
