// apps/web/src/lib/chat/conversas.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChatFlow } from "./tipos";

import {
  desdeDoPeriodo,
  detalheDaConversa,
  diasAtePedido,
  FILTRO_PADRAO,
  lerCorpoDasConversas,
  lerFiltroDasConversas,
  linhaDaConversa,
  linkParaChamar,
  nomeCurto,
  pedidoDoCadastro,
  quandoDaConversa,
  rotuloDoAnuncio,
  SEM_ANUNCIO_NO_CHAT,
  situacaoDaSessao,
  textoDoPedido,
  type ConversaLida,
  type SessaoLida,
} from "./conversas";

/** Dados inventados (repo público): Loja Exemplo, Ana Exemplo, +5511900000000. */
const AGORA = new Date("2026-12-07T18:00:00.000Z"); // 15:00 em Brasília, segunda
const UUID_A = "0f1e2d3c-4b5a-4968-8776-655443322110";

const ROTEIRO: ChatFlow = {
  v: 1,
  start: "p1",
  nodes: [
    { id: "p1", type: "pergunta", text: "Pra que você quer?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja física" }, { id: "familia", text: "Pra família" }] },
    { id: "n1", type: "campo", field: "nome", text: "Seu nome?", label: "Nome" },
    { id: "w1", type: "campo", field: "whatsapp", text: "Seu WhatsApp?", label: "WhatsApp" },
    { id: "e1", type: "campo", field: "email", text: "Seu e-mail?", label: "E-mail", opcional: true },
    { id: "t1", type: "campo", field: "texto", text: "Algo mais?", label: "Recado" },
    { id: "fq", type: "fim", result: "qualificado", name: "Lojista", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
    { id: "fd", type: "fim", result: "desqualificado", name: "Só pra família", text: "Obrigada!" },
  ],
  edges: [],
};

function sessao(o: Partial<SessaoLida> = {}): SessaoLida {
  return {
    id: UUID_A,
    flow_version: 1,
    status: "qualificado",
    answers: { p1: "loja" },
    filled: ["n1", "w1", "e1"],
    label: "quente",
    reason: null,
    fields: { nome: "Ana Exemplo", textos: { t1: "Quero o kit" }, email: true },
    utm_source: "meta",
    utm_medium: "paid",
    utm_campaign: "Atacado verão",
    utm_term: "Lojistas SP",
    utm_content: "Vídeo kit",
    entry_url: "https://www.loja-exemplo.com.br/atendimento?email=ana%40exemplo.com",
    page_url: "https://www.loja-exemplo.com.br/kits",
    referrer: "https://l.instagram.com/",
    fbclid: "abc",
    gclid: null,
    fbc: null,
    capture_id: "c1",
    created_at: "2026-12-07T17:00:00.000Z",
    updated_at: "2026-12-07T17:02:00.000Z",
    ended_at: "2026-12-07T17:02:00.000Z",
    pixel_fired_at: "2026-12-07T17:02:01.000Z",
    lead_capi_at: "2026-12-07T17:02:03.000Z",
    whatsapp_clicked_at: "2026-12-07T17:02:30.000Z",
    gads_sent_at: "2026-12-07T17:03:10.000Z",
    ...o,
  };
}

const CADASTRO = { id: "c1", whatsapp: "+5511900000000", phone_key: "1100000000", created_at: "2026-12-07T17:02:00.000Z" };
const PEDIDO = { valor: 2310, pedidos: 1, primeiroEm: "2026-12-08T13:00:00.000Z", cadastroEm: CADASTRO.created_at };

const DESQUALIFICADA: SessaoLida = sessao({
  status: "desqualificado",
  answers: { p1: "familia" },
  filled: [],
  label: null,
  reason: "Só pra família",
  fields: null,
  capture_id: null,
  pixel_fired_at: null,
  lead_capi_at: null,
  whatsapp_clicked_at: null,
});

test("desdeDoPeriodo: meia-noite de Brasília, contando hoje", () => {
  assert.equal(desdeDoPeriodo("hoje", AGORA), "2026-12-07T03:00:00.000Z");
  assert.equal(desdeDoPeriodo("7d", AGORA), "2026-12-01T03:00:00.000Z");
  assert.equal(desdeDoPeriodo("90d", AGORA), "2026-09-09T03:00:00.000Z");
});

test("situacaoDaSessao: aberta há mais de 30 min largou; menos, em andamento", () => {
  assert.equal(situacaoDaSessao({ status: "aberta", updated_at: "2026-12-07T17:29:00.000Z" }, AGORA), "largou");
  assert.equal(situacaoDaSessao({ status: "aberta", updated_at: "2026-12-07T17:31:00.000Z" }, AGORA), "andamento");
  assert.equal(situacaoDaSessao({ status: "desqualificado", updated_at: "2026-01-01T00:00:00.000Z" }, AGORA), "desqualificado");
});

test("rotuloDoAnuncio: campanha › conjunto e o anúncio embaixo; nada de UTM é entrada direta", () => {
  assert.deepEqual(rotuloDoAnuncio({ campanha: " Atacado verão ", conjunto: "Lojistas SP", anuncio: "Vídeo kit" }), {
    titulo: "Atacado verão › Lojistas SP",
    detalhe: "Vídeo kit",
  });
  assert.deepEqual(rotuloDoAnuncio({ campanha: "Atacado verão", conjunto: null, anuncio: null }), {
    titulo: "Atacado verão › (sem conjunto)",
    detalhe: "(sem anúncio)",
  });
  assert.deepEqual(rotuloDoAnuncio({ campanha: null, conjunto: "  ", anuncio: null }), { titulo: SEM_ANUNCIO_NO_CHAT, detalhe: null });
});

test("nomeCurto", () => {
  assert.equal(nomeCurto("Ana Exemplo"), "Ana E.");
  assert.equal(nomeCurto("  ana maria  de souza "), "ana S.");
  assert.equal(nomeCurto("Ana"), "Ana");
  assert.equal(nomeCurto("   "), "");
});

test("pedidoDoCadastro: o pedido vai ao último cadastro da chave nos 90 dias, e soma", () => {
  const h = {
    daChave: [
      { id: "antigo", phone_key: "1100000000", created_at: "2026-11-01T12:00:00.000Z" },
      { id: "c1", phone_key: "1100000000", created_at: CADASTRO.created_at },
    ],
    leads: [{ id: "lead-1", phone: "5511900000000", entered_at: "2026-12-07T18:00:00.000Z" }],
    pedidos: [
      // Antes do cadastro do chat: é do cadastro antigo.
      { id: "o0", phone: "11900000000", lead_id: null, value: 500, created_at: "2026-11-20T12:00:00.000Z" },
      { id: "o1", phone: "5511900000000", lead_id: null, value: "2310.00", created_at: "2026-12-08T13:00:00.000Z" },
      // Sem telefone no pedido: vale o do lead.
      { id: "o2", phone: null, lead_id: "lead-1", value: 90, created_at: "2026-12-10T13:00:00.000Z" },
      // Outra pessoa.
      { id: "o3", phone: "11911112222", lead_id: null, value: 70, created_at: "2026-12-09T13:00:00.000Z" },
    ],
  };
  assert.deepEqual(pedidoDoCadastro(CADASTRO, h), { valor: 2400, pedidos: 2, primeiroEm: "2026-12-08T13:00:00.000Z", cadastroEm: CADASTRO.created_at });
  // Um cadastro mais novo da mesma chave leva o pedido seguinte.
  const novo = { id: "c2", phone_key: "1100000000", created_at: "2026-12-09T12:00:00.000Z" };
  assert.deepEqual(pedidoDoCadastro(CADASTRO, { ...h, daChave: [...h.daChave, novo] }), {
    valor: 2310, pedidos: 1, primeiroEm: "2026-12-08T13:00:00.000Z", cadastroEm: CADASTRO.created_at,
  });
  // 91 dias depois: fora da janela.
  assert.equal(
    pedidoDoCadastro(CADASTRO, { ...h, pedidos: [{ id: "o9", phone: "11900000000", lead_id: null, value: 1, created_at: "2027-03-09T12:00:00.000Z" }] }),
    null,
  );
  assert.equal(pedidoDoCadastro({ ...CADASTRO, phone_key: null }, h), null);
});

test("diasAtePedido e textoDoPedido: dias de calendário de Brasília", () => {
  // 23:30 de Brasília num dia e 00:30 do dia seguinte: um dia.
  assert.equal(diasAtePedido("2026-12-08T02:30:00.000Z", "2026-12-08T03:30:00.000Z"), 1);
  assert.equal(diasAtePedido("2026-12-07T17:00:00.000Z", "2026-12-07T20:00:00.000Z"), 0);
  assert.equal(textoDoPedido(null), null);
  assert.deepEqual(textoDoPedido(PEDIDO), { valor: "R$\u00a02.310", quando: "pedido no dia seguinte" });
  assert.deepEqual(textoDoPedido({ ...PEDIDO, primeiroEm: "2026-12-10T13:00:00.000Z" }), { valor: "R$\u00a02.310", quando: "pedido 3 dias depois" });
  assert.deepEqual(textoDoPedido({ ...PEDIDO, pedidos: 2, primeiroEm: "2026-12-07T20:00:00.000Z" }), {
    valor: "R$\u00a02.310",
    quando: "2 pedidos, o primeiro no mesmo dia",
  });
});

test("quandoDaConversa", () => {
  assert.equal(quandoDaConversa("2026-12-07T17:02:00.000Z", AGORA), "hoje 14:02");
  assert.equal(quandoDaConversa("2026-12-06T12:10:00.000Z", AGORA), "ontem 09:10");
  assert.equal(quandoDaConversa("2026-12-02T19:20:00.000Z", AGORA), "qua 16:20");
  assert.equal(quandoDaConversa("2026-11-30T19:20:00.000Z", AGORA), "30/11 16:20");
});

test("linhaDaConversa: qualificada com nome curto, telefone mascarado, etiqueta e pedido", () => {
  const c: ConversaLida = { sessao: sessao(), cadastro: CADASTRO, pedido: PEDIDO };
  assert.deepEqual(linhaDaConversa(c, AGORA), {
    id: UUID_A,
    quando: "2026-12-07T17:00:00.000Z",
    situacao: "qualificado",
    lead: { nome: "Ana E.", telefone: "(11) 9••••-0000" },
    etiqueta: "quente",
    motivo: null,
    origem: "Instagram (pago)",
    anuncio: { titulo: "Atacado verão › Lojistas SP", detalhe: "Vídeo kit" },
    pedido: { valor: "R$\u00a02.310", quando: "pedido no dia seguinte" },
  });
  // Cadastro apagado: a linha fica, o número não.
  assert.deepEqual(linhaDaConversa({ sessao: sessao(), cadastro: null, pedido: null }, AGORA).lead, { nome: "Ana E.", telefone: "•••" });
});

const SEM_UTM = { utm_source: null, utm_medium: null, utm_campaign: null, utm_term: null, utm_content: null };

test("linhaDaConversa: origem do Google pago, orgânica, direta e só fbclid", () => {
  const linha = (o: Partial<SessaoLida>) => linhaDaConversa({ sessao: sessao({ ...SEM_UTM, fbclid: null, referrer: null, ...o }), cadastro: null, pedido: null }, AGORA);
  const pago = linha({ utm_source: "google", utm_medium: "cpc", utm_campaign: "Busca", gclid: "g1", referrer: "https://www.google.com/" });
  assert.equal(pago.origem, "Google (pago)");
  assert.deepEqual(pago.anuncio, { titulo: "Busca › (sem conjunto)", detalhe: "(sem anúncio)" });
  const organica = linha({ referrer: "https://www.google.com.br/" });
  assert.equal(organica.origem, "Google (orgânico)");
  assert.equal(organica.anuncio, null);
  const direta = linha({});
  assert.equal(direta.origem, "Direto");
  assert.equal(direta.anuncio, null);
  const soFbclid = linha({ fbclid: "abc" });
  assert.equal(soFbclid.origem, "Meta");
  const d = detalheDaConversa({ sessao: sessao({ ...SEM_UTM, fbclid: "abc", referrer: null }), cadastro: null, pedido: null }, ROTEIRO, AGORA);
  assert.equal(d.origem.tipo, "indefinido");
  const g = detalheDaConversa({ sessao: sessao({ ...SEM_UTM, gclid: "g1", fbclid: null, referrer: null }), cadastro: null, pedido: null }, ROTEIRO, AGORA);
  assert.equal(g.origem.cliqueDoGoogle, true);
  assert.equal(g.origem.rotulo, "Google (pago)");
});

test("linhaDaConversa: desqualificada e largada nunca trazem nome nem número, mesmo se vierem", () => {
  // Defesa em profundidade: o banco recusa isso (CHECK do PR 1); a regra pura ignora mesmo assim.
  const forjada: ConversaLida = { sessao: { ...DESQUALIFICADA, fields: { nome: "Ana Exemplo" } }, cadastro: CADASTRO, pedido: PEDIDO };
  const linha = linhaDaConversa(forjada, AGORA);
  assert.equal(linha.lead, null);
  assert.equal(linha.pedido, null);
  assert.equal(linha.etiqueta, null);
  assert.equal(linha.motivo, "Só pra família");
  assert.doesNotMatch(JSON.stringify(linha), /Ana|0000/);
  const largada = linhaDaConversa(
    { sessao: sessao({ status: "aberta", fields: null, capture_id: null, label: null, updated_at: "2026-12-07T16:00:00.000Z", ended_at: null }), cadastro: null, pedido: null },
    AGORA,
  );
  assert.equal(largada.situacao, "largou");
  assert.equal(largada.lead, null);
});

test("detalheDaConversa: respostas pelo label, origem sem query, linha do tempo e WhatsApp", () => {
  const d = detalheDaConversa({ sessao: sessao(), cadastro: CADASTRO, pedido: null }, ROTEIRO, AGORA);
  assert.deepEqual(d.lead, {
    nome: "Ana Exemplo",
    whatsapp: "+5511900000000",
    mascarado: "(11) 9••••-0000",
    chamar: "https://wa.me/5511900000000",
  });
  assert.equal(d.email, "deu");
  assert.deepEqual(d.respostas, [
    { rotulo: "Pra quê", valor: "Tenho loja física" },
    { rotulo: "Recado", valor: "Quero o kit" },
  ]);
  assert.deepEqual(d.origem, {
    campanha: "Atacado verão",
    conjunto: "Lojistas SP",
    anuncio: "Vídeo kit",
    pagina: "/atendimento",
    rotulo: "Instagram (pago)",
    tipo: "pago",
    site: "l.instagram.com",
    cliqueDoMeta: true,
    cliqueDoGoogle: false,
    conversaoGoogleEm: "2026-12-07T17:03:10.000Z",
  });
  assert.deepEqual(
    d.linhaDoTempo.map((e) => e.texto),
    ["Começou a conversa", "Terminou qualificada", "Lead no pixel do site", "Lead pelo servidor", "Abriu o WhatsApp da vendedora"],
  );
  assert.equal(d.pedido, null);
  const pulou = detalheDaConversa({ sessao: sessao({ fields: { nome: "Ana Exemplo" } }), cadastro: CADASTRO, pedido: null }, ROTEIRO, AGORA);
  assert.equal(pulou.email, "pulou");
});

test("detalheDaConversa: desqualificada sem contato, sem texto livre, e roteiro sumido mostra os ids", () => {
  const d = detalheDaConversa({ sessao: { ...DESQUALIFICADA, fbclid: null }, cadastro: CADASTRO, pedido: PEDIDO }, ROTEIRO, AGORA);
  assert.equal(d.lead, null);
  assert.equal(d.email, null);
  assert.equal(d.pedido, null);
  assert.deepEqual(d.respostas, [{ rotulo: "Pra quê", valor: "Pra família" }]);
  assert.equal(d.origem.cliqueDoMeta, false);
  assert.deepEqual(d.linhaDoTempo.map((e) => e.texto), ["Começou a conversa", "Terminou desqualificada: Só pra família"]);
  assert.doesNotMatch(JSON.stringify(d), /Ana|0000|Quero o kit/);
  assert.deepEqual(detalheDaConversa({ sessao: DESQUALIFICADA, cadastro: null, pedido: null }, null, AGORA).respostas, [{ rotulo: "p1", valor: "familia" }]);
});

test("linkParaChamar", () => {
  assert.equal(linkParaChamar("+5511900000000"), "https://wa.me/5511900000000");
  assert.equal(linkParaChamar(null), null);
  assert.equal(linkParaChamar("123"), null);
});

test("lerFiltroDasConversas: padrão, completo e recusas", () => {
  assert.deepEqual(lerFiltroDasConversas({}), FILTRO_PADRAO);
  const completo = {
    periodo: "30d",
    situacao: "qualificado",
    etiqueta: "quente",
    anuncio: { campanha: "Atacado verão", conjunto: null, anuncio: null },
    pedido: "com",
    cursor: { em: "2026-12-07T17:00:00.123456+00:00", id: UUID_A },
  };
  assert.deepEqual(lerFiltroDasConversas(completo), completo);
  assert.equal(lerFiltroDasConversas(null), null);
  assert.equal(lerFiltroDasConversas([]), null);
  assert.equal(lerFiltroDasConversas({ busca: "11900000000" }), null);
  assert.equal(lerFiltroDasConversas({ periodo: "1a" }), null);
  assert.equal(lerFiltroDasConversas({ situacao: "andamento" }), null);
  assert.equal(lerFiltroDasConversas({ etiqueta: "x".repeat(25) }), null);
  assert.equal(lerFiltroDasConversas({ anuncio: { campanha: "a" } }), null);
  assert.equal(lerFiltroDasConversas({ cursor: { em: "ontem", id: UUID_A } }), null);
  assert.equal(lerFiltroDasConversas({ cursor: { em: "2026-12-07T17:00:00Z", id: "1 or 1=1" } }), null);
});

test("lerCorpoDasConversas: vazio é o padrão; JSON quebrado e corpo grande são 400", async () => {
  const pedido = (corpo: string) => new Request("http://girumo.test/x", { method: "POST", body: corpo });
  assert.deepEqual(await lerCorpoDasConversas(pedido("")), FILTRO_PADRAO);
  assert.deepEqual(await lerCorpoDasConversas(pedido('{"periodo":"hoje"}')), { ...FILTRO_PADRAO, periodo: "hoje" });
  assert.equal(await lerCorpoDasConversas(pedido("{")), null);
  assert.equal(await lerCorpoDasConversas(pedido(JSON.stringify({ etiqueta: "a" }) + " ".repeat(5000))), null);
});

test("detalheDaConversa: conversão enviada ao Google Ads vem de gads_sent_at; sem carimbo é null", () => {
  const com = detalheDaConversa({ sessao: sessao({ gclid: "g1" }), cadastro: null, pedido: null }, ROTEIRO, AGORA);
  assert.equal(com.origem.conversaoGoogleEm, "2026-12-07T17:03:10.000Z");
  const sem = detalheDaConversa({ sessao: sessao({ gclid: "g1", gads_sent_at: null }), cadastro: null, pedido: null }, ROTEIRO, AGORA);
  assert.equal(sem.origem.conversaoGoogleEm, null);
});
