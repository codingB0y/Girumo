import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ForaDoPlano } from "./fora-do-plano";

const html = (props: Parameters<typeof ForaDoPlano>[0]) => renderToStaticMarkup(createElement(ForaDoPlano, props));

test("diz o que faz, em que tamanho vem e o preço do catálogo", () => {
  const h = html({ recurso: "ads", podePedir: false });
  assert.match(h, /pn-card/);
  assert.match(h, /Quanto cada campanha de anúncio gastou, vendeu e voltou\./);
  assert.match(h, /Vem no M, R\$ 297 por mês\./);
  assert.doesNotMatch(h, /<a |Quero/);
  assert.match(html({ recurso: "bling", podePedir: false }), /Vem no G, R\$ 697 por mês\./);
});

test("o M ela assina sozinha: o botão leva à aba Plano, na mesma aba do navegador", () => {
  for (const recurso of ["ads", "yampi", "full_site"] as const) {
    const h = html({ recurso, podePedir: true });
    assert.match(h, /<a href="\/painel\/configuracoes\?secao=plano"[^>]*>Quero o M<\/a>/, recurso);
    assert.doesNotMatch(h, /wa\.me|_blank/, recurso);
  }
});

test("o G é fechado com a gente: o link do WhatsApp, em nova aba, com a letra certa", () => {
  const h = html({ recurso: "bling", podePedir: true });
  const link = h.match(/<a [^>]*>/)?.[0] ?? "";
  assert.match(link, /target="_blank"/);
  assert.match(link, /rel="noopener noreferrer"/);
  assert.match(link, /min-h-11/);
  const href = new URL(link.match(/href="([^"]+)"/)![1].replaceAll("&amp;", "&"));
  assert.equal(href.searchParams.get("text"), "Oi, Igor. Uso a Girumo e quero passar para o G.");
  assert.match(h, />Quero o G</);
});

test("sem moldura: dentro de um cartão que já tem título", () => {
  const h = html({ recurso: "yampi", podePedir: false, semMoldura: true });
  assert.doesNotMatch(h, /pn-card|<h2/);
});
