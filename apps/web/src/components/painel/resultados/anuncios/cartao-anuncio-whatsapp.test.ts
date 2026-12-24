import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { CodigoComVendas } from "@/lib/jornada/anuncio-codigo";

import { VistaDosCodigos, type AcoesDosCodigos, type EstadoDosCodigos } from "./cartao-anuncio-whatsapp";

const acoes: AcoesDosCodigos = {
  tentarDeNovo: () => {}, buscar: () => {}, criar: async () => null, mudar: async () => null, arquivar: async () => null,
};
const html = (estado: EstadoDosCodigos) => renderToStaticMarkup(createElement(VistaDosCodigos, { estado, criado: null, acoes }));
const pronto = (codigos: CodigoComVendas[], falhou = false): EstadoDosCodigos => ({
  tipo: "pronto", lista: { codigos, anuncios: [] }, temLidos: false, falhou,
});
const CODIGO: CodigoComVendas = {
  code: "7K3F2", platform: "meta", campaign: 'Verão "Exemplo" <novo>', adset: null, ad: "Vestidos", ad_id: null,
  message: "Oi! Vi o anúncio.", created_at: "2026-12-01T12:00:00Z", archived_at: null, vendas30: 1, valor30: 189.9, vendas90: 3, valor90: 500,
};

test("loja fora (sem Jornada ou sem permissão): não aparece nada", () => {
  assert.equal(html({ tipo: "fora" }), "");
});

test("carregando é esqueleto, sem número nem lista vazia", () => {
  const h = html({ tipo: "carregando" });
  assert.match(h, /role="status"/);
  assert.doesNotMatch(h, /Nenhum código/);
});

test("lista vazia ensina, diz o que entra na conta e traz o lembrete", () => {
  const h = html(pronto([]));
  for (const t of ["Nenhum código ainda", "colou o código no pedido", "Criar código", "Lembrete para quem vende", "entre parênteses"]) assert.match(h, new RegExp(t), t);
});

test("lista: campanha escapada, código, mensagem com o código, vendas de 30 e 90 dias e onde colar", () => {
  const h = html(pronto([CODIGO]));
  assert.match(h, /&lt;novo&gt;/);
  assert.match(h, /Oi! Vi o anúncio\. \(7K3F2\)/);
  assert.match(h, /1 venda ·/);
  assert.match(h, /189,90/);
  assert.match(h, /3 vendas ·/);
  assert.match(h, /Arquivar</);
  assert.match(h, /business\/help\/687252309996046/);
  assert.match(h, /análise de novo/);
});

test("fora da Meta a orientação é geral; arquivado diz que continua valendo", () => {
  const h = html(pronto([{ ...CODIGO, platform: "tiktok", archived_at: "2026-12-02T12:00:00Z" }]));
  assert.doesNotMatch(h, /Gerenciador de Anúncios/);
  assert.match(h, /continua valendo/);
  assert.match(h, /Desarquivar/);
});

test("erro nunca vira zero", () => {
  const h = html({ tipo: "erro" });
  assert.match(h, /role="alert"/);
  assert.match(h, /Tentar de novo/);
  assert.doesNotMatch(h, /Nenhum código/);
  const comLista = html(pronto([CODIGO], true));
  assert.match(comLista, /Não deu para atualizar/);
  assert.match(comLista, /7K3F2/);
});
