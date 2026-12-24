import assert from "node:assert/strict";
import { test } from "node:test";

import type { ResumoDaSemana } from "@/lib/jornada/resumo-semanal";

import { resumoDaJornadaEmail } from "./templates";

const semVenda: ResumoDaSemana = {
  vendido: 0, pagos: 0,
  comparacao: { texto: "Na semana anterior: R$ 500 (7 pedidos pagos).", tom: "neutro" },
  origens: [], perda: null, anuncios: null,
  acao: { id: "poucas_visitas", texto: "Amanhã, poste no grupo.", rotulo: "Abrir campanhas", href: "/painel/campanhas" },
};

test("semana sem venda: assunto e corpo sem porcentagem, sem lista vazia e sem gasto", () => {
  const { subject, html } = resumoDaJornadaEmail("Ana Exemplo", "https://loja-exemplo.com.br", "14 a 20 de dezembro", semVenda);
  assert.equal(subject, "Nenhuma venda paga de 14 a 20 de dezembro");
  assert.doesNotMatch(html, /\d% a (mais|menos)|De onde vieram|O passo que mais perde gente|Anúncios|<script|<img/);
  assert.match(html, /href="https:\/\/loja-exemplo\.com\.br\/painel\/campanhas"/);
  assert.match(html, /secao=notificacoes/);
});

test("nome da lojista e texto da ação saem escapados", () => {
  const { html } = resumoDaJornadaEmail("<b>Ana", "https://loja-exemplo.com.br", "14 a 20 de dezembro", {
    ...semVenda,
    acao: { ...semVenda.acao, texto: "Comece por <img src=x>." },
  });
  assert.match(html, /Oi &lt;b&gt;Ana!/);
  assert.match(html, /Comece por &lt;img src=x&gt;\./);
});
