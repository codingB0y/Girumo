// apps/web/src/components/painel/chat/aba-conversas.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AVISO_SEM_CONTATO, FILTRO_PADRAO, type DetalheDaConversa, type LinhaDaConversa } from "@/lib/chat/conversas";

import { PainelDaConversa, TelaDasConversas, type PropsDaTelaDasConversas } from "./aba-conversas";

/** Dados inventados (repo público). O Intl põe espaço sem quebra no "R$": vira espaço comum para o teste ler. */
const html = (el: ReactElement) => renderToStaticMarkup(el).replace(/\u00a0/g, " ");
const noop = () => {};
const AGORA = new Date("2026-12-07T18:00:00.000Z");

const QUALIFICADA: LinhaDaConversa = {
  id: "s1",
  quando: "2026-12-07T17:02:00.000Z",
  situacao: "qualificado",
  lead: { nome: "Ana E.", telefone: "(11) 9••••-0000" },
  etiqueta: "quente",
  motivo: null,
  origem: "Instagram (pago)",
  anuncio: { titulo: "Atacado verão › Lojistas SP", detalhe: "Vídeo kit" },
  pedido: { valor: "R$ 2.310", quando: "pedido no dia seguinte" },
};
const DESQUALIFICADA: LinhaDaConversa = {
  id: "s2",
  quando: "2026-12-07T16:00:00.000Z",
  situacao: "desqualificado",
  lead: null,
  etiqueta: null,
  motivo: "Só pra família",
  origem: "Direto",
  anuncio: null,
  pedido: null,
};

function props(o: Partial<PropsDaTelaDasConversas> = {}): PropsDaTelaDasConversas {
  return {
    carga: "ok",
    filtro: FILTRO_PADRAO,
    contadores: { qualificados: 61, desqualificados: 118, largaram: 33 },
    opcoes: { etiquetas: ["quente"], anuncios: [{ campanha: "Atacado verão", conjunto: "Lojistas SP", anuncio: "Vídeo kit" }] },
    linhas: [QUALIFICADA],
    temMais: false,
    carregandoMais: false,
    baixando: false,
    aberta: null,
    agora: AGORA,
    aoFiltrar: noop,
    aoAbrir: noop,
    aoCarregarMais: noop,
    aoBaixar: noop,
    aoTentarDeNovo: noop,
    detalhe: null,
    ...o,
  };
}

test("TelaDasConversas: contadores, filtros, tabela e planilha", () => {
  const h = html(createElement(TelaDasConversas, props()));
  for (const texto of [
    "Qualificados", "61", "Desqualificados", "118", "Largaram no meio", "33", "Últimos 7 dias",
    "Período", "Etiqueta", "Anúncio", "Pedido no Bling", "Com e sem pedido", "Baixar planilha",
    "Quando", "Lead", "Origem", "Instagram (pago)", "hoje 14:02", "Ana E.", "(11) 9••••-0000", "quente",
    "Atacado verão › Lojistas SP", "Vídeo kit", "R$ 2.310", "pedido no dia seguinte",
    "Atacado verão › Lojistas SP · Vídeo kit",
  ]) {
    assert.ok(h.includes(texto), texto);
  }
  assert.match(h, /aria-pressed="true"[^>]*>.*?Qualificados/);
  assert.ok(!h.includes(AVISO_SEM_CONTATO));
});

test("TelaDasConversas: desqualificados com o aviso, sem contato e com o motivo", () => {
  const h = html(
    createElement(TelaDasConversas, props({ filtro: { ...FILTRO_PADRAO, situacao: "desqualificado" }, linhas: [DESQUALIFICADA] })),
  );
  assert.ok(h.includes(AVISO_SEM_CONTATO));
  assert.ok(h.includes("Sem nome nem número · ver respostas"));
  assert.ok(h.includes("Só pra família"));
  assert.ok(h.includes("Direto"));
  assert.ok(!h.includes("Sem anúncio"));
  // Etiqueta e pedido não se aplicam: os dois selects desligados.
  assert.equal((h.match(/<select[^>]*disabled=""/g) ?? []).length, 2);
});

test("TelaDasConversas: vazio, erro e carregar mais", () => {
  assert.ok(html(createElement(TelaDasConversas, props({ linhas: [] }))).includes("Nenhuma conversa neste período."));
  assert.ok(html(createElement(TelaDasConversas, props({ carga: "erro" }))).includes("Não deu pra carregar as conversas."));
  assert.ok(html(createElement(TelaDasConversas, props({ temMais: true }))).includes("Carregar mais"));
});

const DETALHE: DetalheDaConversa = {
  id: "s1",
  situacao: "qualificado",
  comecouEm: "2026-12-07T17:00:00.000Z",
  lead: { nome: "Ana Exemplo", whatsapp: "+5511900000000", mascarado: "(11) 9••••-0000", chamar: "https://wa.me/5511900000000" },
  etiqueta: "quente",
  motivo: null,
  email: "pulou",
  respostas: [{ rotulo: "Pra quê", valor: "Tenho loja física" }],
  origem: { campanha: "Atacado verão", conjunto: "Lojistas SP", anuncio: "Vídeo kit", pagina: "/atendimento", rotulo: "Instagram (pago)", tipo: "pago", site: "l.instagram.com", cliqueDoMeta: true, cliqueDoGoogle: false, conversaoGoogleEm: null },
  linhaDoTempo: [
    { em: "2026-12-07T17:00:00.000Z", texto: "Começou a conversa" },
    { em: "2026-12-07T17:02:00.000Z", texto: "Terminou qualificada" },
  ],
  pedido: null,
};

test("PainelDaConversa: qualificada com respostas, origem, linha do tempo e os dois botões", () => {
  const h = html(createElement(PainelDaConversa, { conversa: DETALHE, aoFechar: noop }));
  for (const texto of [
    "Ana Exemplo", "Qualificada · quente", "Respostas", "Pra quê", "Tenho loja física", "E-mail", "pulou",
    "De onde veio", "Origem", "Instagram (pago)", "Veio do site", "l.instagram.com", "Clique do Google guardado", "Campanha", "Conjunto", "Página de entrada", "/atendimento", "Clique do Meta guardado", "sim",
    "Linha do tempo", "14:00", "Começou a conversa", "14:02", "Terminou qualificada",
    "Pedido no Bling: ainda não. Quando a pessoa comprar com este número, o pedido aparece aqui e em Anúncios.",
    'href="https://wa.me/5511900000000"', "Chamar no WhatsApp", "Ver contato",
  ]) {
    assert.ok(h.includes(texto), texto);
  }
  assert.ok(!h.includes("Não dá para saber se foi anúncio"));
  // O número inteiro só aparece depois do "Ver contato".
  assert.ok(!h.includes("+5511900000000"));
});

test("PainelDaConversa: desqualificada sem contato e sem botões", () => {
  const h = html(
    createElement(PainelDaConversa, {
      conversa: { ...DETALHE, situacao: "desqualificado", lead: null, etiqueta: null, motivo: "Só pra família", email: null },
      aoFechar: noop,
    }),
  );
  assert.ok(h.includes("Desqualificada · Só pra família"));
  for (const proibido of ["Ana", "0000", "Chamar no WhatsApp", "Ver contato", "Pedido no Bling"]) assert.ok(!h.includes(proibido), proibido);
});

test("PainelDaConversa: origem indefinida explica que veio de app do Meta sem UTM", () => {
  const conversa = { ...DETALHE, origem: { ...DETALHE.origem, rotulo: "Meta", tipo: "indefinido" as const, site: null } };
  const h = html(createElement(PainelDaConversa, { conversa, aoFechar: noop }));
  assert.ok(h.includes("O link veio de um app do Meta sem UTM de anúncio. Não dá para saber se foi anúncio ou publicação."));
});

test("PainelDaConversa: mostra quando a conversão foi enviada ao Google Ads, ou “não”", () => {
  const sem = html(createElement(PainelDaConversa, { conversa: DETALHE, aoFechar: noop }));
  assert.match(sem, /Conversão enviada ao Google Ads<\/dt><dd[^>]*>não</);
  const com = html(
    createElement(PainelDaConversa, {
      conversa: { ...DETALHE, origem: { ...DETALHE.origem, cliqueDoGoogle: true, conversaoGoogleEm: "2026-12-07T17:03:00.000Z" } },
      aoFechar: noop,
    }),
  );
  assert.match(com, /Conversão enviada ao Google Ads<\/dt><dd[^>]*>[^<]*14:03</);
});
