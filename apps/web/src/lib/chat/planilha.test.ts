// apps/web/src/lib/chat/planilha.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import type { SessaoLida } from "./conversas";
import { celulaDoCsv, COLUNAS_DA_PLANILHA, csvDasConversas, nomeDaPlanilha, telefoneLegivel } from "./planilha";
import type { ChatFlow } from "./tipos";

/** Dados inventados (repo público). */
const ROTEIRO: ChatFlow = {
  v: 1,
  start: "p1",
  nodes: [
    { id: "p1", type: "pergunta", text: "Pra quê?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja; física" }] },
    { id: "e1", type: "campo", field: "email", text: "E-mail?", label: "E-mail", opcional: true },
  ],
  edges: [],
};

function sessao(o: Partial<SessaoLida>): SessaoLida {
  return {
    id: "s1", flow_version: 2, status: "qualificado", answers: { p1: "loja" }, filled: [], label: "quente", reason: null,
    fields: { nome: "Ana \"Exemplo\"", email: true }, utm_source: null, utm_medium: null, utm_campaign: "=HYPERLINK(\"http://x\")", utm_term: "Lojistas\nSP",
    utm_content: null, entry_url: null, page_url: null, referrer: null, fbclid: null, gclid: null, fbc: null, capture_id: "c1",
    created_at: "2026-12-07T17:02:00.000Z", updated_at: "2026-12-07T17:02:00.000Z", ended_at: null,
    pixel_fired_at: null, lead_capi_at: null, whatsapp_clicked_at: null, gads_sent_at: null, ...o,
  };
}

test("celulaDoCsv: aspas, separador, quebra de linha e fórmula", () => {
  assert.equal(celulaDoCsv("Loja Exemplo"), '"Loja Exemplo"');
  assert.equal(celulaDoCsv('a;b "c"\nd'), '"a;b ""c""\nd"');
  for (const perigo of ["=1+1", "+55", "-2", "@SOMA(A1)", " =1", "\tx", "\rx"]) {
    assert.ok(celulaDoCsv(perigo).startsWith(`"'`), perigo);
  }
  assert.equal(celulaDoCsv("R$ 10"), '"R$ 10"');
});

test("telefoneLegivel", () => {
  assert.equal(telefoneLegivel("+5511900000000"), "(11) 90000-0000");
  assert.equal(telefoneLegivel("+551130000000"), "(11) 3000-0000");
  assert.equal(telefoneLegivel(null), "");
});

test("csvDasConversas: BOM, ponto e vírgula, só qualificadas, pedido e respostas", () => {
  const csv = csvDasConversas(
    [
      {
        sessao: sessao({}),
        cadastro: { id: "c1", whatsapp: "+5511900000000", phone_key: "1100000000", created_at: "2026-12-07T17:02:00.000Z" },
        pedido: { valor: 2310.5, pedidos: 1, primeiroEm: "2026-12-10T13:00:00.000Z", cadastroEm: "2026-12-07T17:02:00.000Z" },
      },
      // Desqualificada: fora da planilha, mesmo se chegasse aqui.
      { sessao: sessao({ id: "s2", status: "desqualificado", fields: null, capture_id: null, label: null }), cadastro: null, pedido: null },
    ],
    new Map([[2, ROTEIRO]]),
  );
  assert.ok(csv.startsWith("﻿"));
  assert.ok(csv.endsWith("\r\n"));
  const linhas = csv.slice(1).split("\r\n");
  assert.equal(linhas[0], COLUNAS_DA_PLANILHA.map((c) => `"${c}"`).join(";"));
  assert.equal(
    linhas[1],
    [
      '"07/12/2026 14:02"',
      '"Ana ""Exemplo"""',
      '"(11) 90000-0000"',
      '"deu o e-mail"',
      '"quente"',
      `"'=HYPERLINK(""http://x"")"`,
      '"Lojistas\nSP"',
      '""',
      '"2310,50"',
      '"3"',
      '"Pra quê: Tenho loja; física"',
    ].join(";"),
  );
  // Cabeçalho, uma linha (com a quebra dentro das aspas) e o fim.
  assert.equal(linhas.length, 3);
  assert.equal(linhas[2], "");
});

test("nomeDaPlanilha", () => {
  assert.equal(nomeDaPlanilha(new Date("2026-12-08T02:00:00.000Z")), "conversas-do-chat-2026-12-07.csv");
});
