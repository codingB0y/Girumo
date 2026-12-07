import assert from "node:assert/strict";
import { test } from "node:test";

import type { DadosDoChat } from "@/lib/chat/tipos";

import { documentoDoChat, jsonParaBloco } from "./documento";

const VERSAO = "0123456789";

function dados(over: Partial<DadosDoChat> = {}): DadosDoChat {
  return {
    chat: "gw_0123456789abcdef",
    versao: 3,
    token: "token-de-exemplo",
    teste: false,
    roteiro: {
      v: 1,
      start: "m1",
      nodes: [
        { id: "m1", type: "mensagem", text: "Oi! Sou da Loja Exemplo." },
        { id: "p1", type: "pergunta", text: "Você compra pra revender?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja" }, { id: "eu", text: "É pra mim" }] },
        { id: "w1", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
        { id: "f1", type: "fim", result: "qualificado", name: "Lojista", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
        { id: "f2", type: "fim", result: "desqualificado", name: "Só pra família", text: "Aqui é só atacado." },
      ],
      edges: [
        { from: "m1", out: "next", to: "p1" },
        { from: "p1", out: "loja", to: "w1" },
        { from: "p1", out: "eu", to: "f2" },
        { from: "w1", out: "next", to: "f1" },
      ],
    },
    aparencia: {
      nome: "",
      linha: "Atendimento",
      foto: null,
      cores: { topo: "#075E54", botoes: "#25D366", respostas: "#DCF8C6" },
      letra: "sistema",
      balao: { ligado: true, texto: "Fale com a gente", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
    },
    loja: "Loja Exemplo",
    destino: "whatsapp",
    abrirWhatsappSozinho: true,
    reconhecerRetorno: true,
    horario: "Seg a sex, 9h às 18h",
    pixel: true,
    privacidadeUrl: null,
    ...over,
  };
}

/** O que a conversa faz no navegador: lê o texto do bloco e dá `JSON.parse`. */
function lerBloco(html: string): unknown {
  const m = /<script type="application\/json" id="gw-dados">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, "bloco gw-dados não encontrado");
  return JSON.parse(m[1]);
}

/** U+2028 e U+2029, por código (cru, o caractere quebraria a linha do arquivo). */
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);
const temSeparador = (texto: string): boolean => texto.includes(LS) || texto.includes(PS);

const quantos = (html: string, re: RegExp): number => (html.match(re) ?? []).length;

test("documento: folha e script por endereço com a versão, raiz e bloco de dados", () => {
  const html = documentoDoChat(dados(), VERSAO);
  assert.ok(html.startsWith('<!doctype html>\n<html lang="pt-BR">'));
  assert.ok(html.includes('<meta charset="utf-8">'));
  assert.ok(html.includes('<meta name="robots" content="noindex">'));
  assert.ok(html.includes("<title>Loja Exemplo</title>"));
  assert.ok(html.includes('<link rel="stylesheet" href="/chat/c.css?v=0123456789">'));
  assert.ok(html.includes('<script src="/chat/c.js?v=0123456789" defer></script>'));
  assert.ok(html.includes('<div id="gw-raiz"></div>'));
  assert.deepEqual(lerBloco(html), dados());
});

test("documento: nada inline (a CSP não tem nonce nem 'unsafe-inline')", () => {
  const html = documentoDoChat(dados({ aparencia: { ...dados().aparencia, nome: "Ateliê Exemplo", foto: "https://exemplo.supabase.co/storage/v1/object/public/chat/foto.jpg" } }), VERSAO);
  assert.equal(quantos(html, /<style/gi), 0, "<style> no documento");
  assert.equal(quantos(html, /\sstyle\s*=/gi), 0, "atributo style= no documento");
  assert.equal(quantos(html, /\son[a-z]+\s*=/gi), 0, "atributo on*= no documento");
  // Dois <script>: o bloco de dados (não executa) e o arquivo da conversa.
  assert.deepEqual(html.match(/<script[^>]*>/g), ['<script type="application/json" id="gw-dados">', '<script src="/chat/c.js?v=0123456789" defer>']);
  // Nenhum endereço de fora: tudo relativo à origem do documento.
  assert.equal(quantos(html, /(?:src|href)="(?:https?:)?\/\//g), 0);
  assert.ok(html.includes("<title>Ateliê Exemplo</title>"), "o título é o nome do topo quando a loja preencheu");
});

test("documento: texto de fora não fecha o bloco nem vira marcação", () => {
  const ataque = "</script><script>alert(1)</script>";
  const d = dados({
    loja: ataque,
    horario: `<!-- <script> ]]> & "aspas" ${LS} ${PS} </SCRIPT>`,
    aparencia: { ...dados().aparencia, linha: "<img src=x onerror=alert(1)>" },
  });
  const html = documentoDoChat(d, VERSAO);
  assert.equal(html.includes("<script>alert(1)"), false);
  assert.equal(html.includes("<img"), false);
  assert.equal(html.includes("<!--"), false);
  assert.equal(quantos(html, /<script/gi), 2);
  assert.equal(quantos(html, /<\/script>/gi), 2);
  assert.ok(html.includes("<title>&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>"));
  assert.equal(temSeparador(html), false);
  // O que a conversa lê é exatamente o que o servidor mandou.
  assert.deepEqual(lerBloco(html), d);
});

test("jsonParaBloco: escapa <, >, &, U+2028 e U+2029 e continua sendo o mesmo JSON", () => {
  const valor = { a: "<b>&</b>", b: [LS, PS], c: 'aspas " e barra \\' };
  const texto = jsonParaBloco(valor);
  assert.equal(/[<>&]/.test(texto) || temSeparador(texto), false);
  assert.ok(texto.includes("\\u003cb\\u003e\\u0026\\u003c/b\\u003e"));
  assert.ok(texto.includes("\\u2028") && texto.includes("\\u2029"));
  assert.deepEqual(JSON.parse(texto), valor);
});

test("versão do widget fora do formato não vira endereço", () => {
  for (const ruim of ["", "abc", "0123456789a", "012345678G", '0123456789" onload="x', "../../../x"]) {
    assert.throws(() => documentoDoChat(dados(), ruim), /Versão do widget/, ruim);
  }
});
