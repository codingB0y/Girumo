import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MOTIVO_NA_TELA, type EstadoDoWhatsappNaTela, type NumeroNaTela } from "@/lib/jornada/conversa/contrato";

import { AntesDeConectar, CartaoDoWhatsapp } from "./whatsapp";

const nada = () => {};
const n = (extra: Partial<NumeroNaTela>): NumeroNaTela => ({
  chave: "1100000001", texto: "(11) 0000-0001", id: null, situacao: "nao_ligado", desde: null, ultimoSinal: null, motivo: null, hoje: 0, sete: 0, ...extra,
});
const desenhar = (estado: EstadoDoWhatsappNaTela) =>
  renderToStaticMarkup(
    createElement(CartaoDoWhatsapp, {
      estado, agora: new Date("2026-12-24T12:00:00Z"), aberto: null, ocupado: false, recado: null, acoes: { abrir: nada, conectar: nada, desligar: nada },
    }),
  );

test("loja sem a liberação: nada na tela", () => assert.equal(desenhar({ liberada: false }), ""));

test("uma linha por número, cada um com a sua situação e o que dá para fazer", () => {
  const html = desenhar({
    liberada: true, podeMudar: true,
    numeros: [
      n({ id: "n1", situacao: "ligado", desde: "2026-12-20T02:00:00Z", ultimoSinal: "2026-12-24T11:57:00Z", hoje: 1, sete: 1080 }),
      n({ chave: "1100000002", texto: "(11) 0000-0002", id: "n2", situacao: "caiu", desde: "2026-12-01T12:00:00Z", motivo: MOTIVO_NA_TELA.desconectou }),
      n({ chave: "1100000003", texto: "(11) 0000-0003", id: "n3", situacao: "conectando" }),
      n({ chave: "1100000004", texto: "(11) 0000-0004" }),
    ],
  });
  // 02:00 UTC ainda é a véspera em São Paulo.
  assert.match(html, /Desde 19\/12\/2026\. Última mensagem há 3 minutos\./);
  assert.match(html, /1 conversa hoje · 1\.080 conversas em 7 dias/);
  assert.match(html, /cerca de 14 dias sem abrir/);
  assert.match(html, /Nenhuma mensagem ainda/);
  assert.deepEqual([...html.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]).slice(1), [
    "Desligar o (11) 0000-0001", "Conectar o (11) 0000-0002", "Desligar o (11) 0000-0002", "Conectar o (11) 0000-0003", "Cancelar o (11) 0000-0003", "Conectar o (11) 0000-0004",
  ]);
});

test("quem não pode mudar vê tudo, sem botão", () => {
  const html = desenhar({ liberada: true, podeMudar: false, numeros: [n({ id: "n1", situacao: "ligado" })] });
  assert.doesNotMatch(html, /<button/);
  assert.match(html, /Só o dono ou a administração/);
});

test("antes de conectar diz tudo o que muda, e o botão nasce travado", () => {
  const html = renderToStaticMarkup(createElement(AntesDeConectar, { numero: n({}), ocupado: false, aoConectar: nada, aoFechar: nada }));
  for (const trecho of [
    /listas de transmissão deste número param/, /só para ler/, /WhatsApp para Windows deixa de funcionar/, /caem uma vez/, /visualização única/,
    /a cada 14 dias/, /Grupos e ligações ficam iguais/, /continua de graça/, /histórico de conversas\. Recuse/, /não são guardados/, /2\.24\.17/,
  ]) assert.match(html, trecho);
  assert.match(html, /type="checkbox"[^>]*>Entendi que as listas de transmissão deste número param/);
  assert.match(html, /<button type="button" disabled=""[^>]*>Continuar para a Meta/);
});
