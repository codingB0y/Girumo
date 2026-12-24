import assert from "node:assert/strict";
import { test } from "node:test";

import {
  anunciosDoGasto, calados, comAvisoCalado, destinoDoAnuncio, diasFechados, esgotados, freteAcima, gastouOsTresDias, hrefDoAviso,
  inicioDoDia, jaPodeAvisar, lerHref, paradoSemVisita, quedaForte, textoDoAviso, trazConversa, type ProdutoDoCatalogo, type VisitaDeAnuncio,
} from "./avisos-prejuizo";

/** Regras puras dos avisos de prejuízo. Dados inventados. */

const AGORA = new Date("2026-12-24T12:00:00Z"); // quinta, 09:00 em São Paulo

const linha = (muda: Record<string, unknown> = {}) => ({
  platform: "meta", campaign: "Natal", ad_id: "111", ad: "Vitrine", cost: 20, ...muda,
});
const visita = (muda: Partial<VisitaDeAnuncio> = {}): VisitaDeAnuncio => ({
  adId: "111", em: AGORA.getTime(), superficie: "site", origem: "etiqueta", did: [], contato: false, host: "loja-exemplo.com.br", caminho: "/", produtos: [], ...muda,
});

test("dias fechados de São Paulo: a virada é às 03:00Z", () => {
  assert.deepEqual(diasFechados(AGORA), { hoje: "2026-12-24", d1: "2026-12-23", d2: "2026-12-22", d3: "2026-12-21" });
  assert.equal(diasFechados(new Date("2026-12-24T02:59:00Z")).hoje, "2026-12-23");
  assert.equal(diasFechados(new Date("2026-12-24T03:00:00Z")).hoje, "2026-12-24");
  assert.equal(inicioDoDia("2026-12-24"), Date.parse("2026-12-24T03:00:00Z"));
});

test("14 primeiros dias da Jornada ficam calados; vale o início mais novo", () => {
  const ha = (dias: number) => new Date(AGORA.getTime() - dias * 86_400_000).toISOString();
  assert.equal(jaPodeAvisar(ha(14), ha(14), AGORA), true);
  assert.equal(jaPodeAvisar(ha(90), ha(13.99), AGORA), false);
  assert.equal(jaPodeAvisar(ha(13.99), ha(90), AGORA), false);
  assert.equal(jaPodeAvisar(ha(90), null, AGORA), false);
});

test("gasto por anúncio: só google/meta com id, soma as linhas do mesmo dia, e precisa dos três dias", () => {
  const [a, ...resto] = anunciosDoGasto([
    [linha({ cost: "10.5" }), linha({ cost: 6 }), linha({ platform: "manual", ad_id: null }), linha({ ad_id: null })],
    [linha()],
    [linha({ cost: 13.5 })],
  ]);
  assert.equal(resto.length, 0);
  assert.deepEqual([a.id, a.nome, a.porDia, a.total], ["meta-111", "Vitrine", [16.5, 20, 13.5], 50]);
  assert.equal(gastouOsTresDias(a), true);
  assert.equal(gastouOsTresDias({ ...a, porDia: [30, 30, 0], total: 60 }), false);
  assert.equal(gastouOsTresDias({ ...a, total: 49.99 }), false);
  assert.equal(anunciosDoGasto([[linha({ ad: null })], [], []])[0].nome, "Natal");
});

test("anúncio que traz conversa: tantas conversas quantas visitas, ou mais; sem conversa, julga como antes", () => {
  assert.equal(trazConversa(9, 9), true);
  assert.equal(trazConversa(10, 9), true);
  assert.equal(trazConversa(8, 9), false);
  assert.equal(trazConversa(1, 0), true);
  assert.equal(trazConversa(0, 0), false);
});

test("destino do anúncio: metade das visitas em link, chat, grupo ou página de funil de contato faz dele um anúncio de contato", () => {
  const funil = (host: string, caminho: string) => (caminho === "/vip" ? "vip" : caminho === "/q" ? "quiz" : "loja");
  const venda = visita();
  for (const contato of [visita({ superficie: "link" }), visita({ superficie: "chat" }), visita({ did: ["grupo"] }), visita({ caminho: "/vip" }), visita({ caminho: "/q" })]) {
    assert.equal(destinoDoAnuncio([contato, venda], funil), "contato");
    assert.equal(destinoDoAnuncio([contato, venda, venda], funil), "venda");
  }
  assert.equal(destinoDoAnuncio([visita({ did: ["form"] })], funil), "venda");
});

test("clique sem visita: 30 cliques, nada ontem nem hoje, 5 visitas na semana anterior", () => {
  const base = { cliques: 30, visitasOntemEHoje: 0, visitasNaSemana: 5 };
  assert.equal(paradoSemVisita(base), true);
  assert.equal(paradoSemVisita({ ...base, cliques: 29 }), false);
  assert.equal(paradoSemVisita({ ...base, visitasOntemEHoje: 1 }), false);
  assert.equal(paradoSemVisita({ ...base, visitasNaSemana: 4 }), false);
  assert.equal(paradoSemVisita({ ...base, visitasNaSemana: 0 }, true), true);
  assert.equal(paradoSemVisita({ ...base, cliques: 29 }, true), false);
});

test("queda forte: as 4 semanas com visita, média de 100 ou mais e ontem na metade ou menos", () => {
  assert.equal(quedaForte(50, [100, 100, 100, 100]), true);
  assert.equal(quedaForte(51, [100, 100, 100, 100]), false);
  assert.equal(quedaForte(40, [99, 99, 99, 102]), false); // média 99,75
  assert.equal(quedaForte(0, [400, 0, 400, 400]), false);
  // Feriado numa das quatro: a média cai e um dia fraco não alarma.
  assert.equal(quedaForte(100, [200, 40, 200, 200]), false);
  // Feriado ontem: a regra não sabe dele, e avisa.
  assert.equal(quedaForte(60, [200, 200, 200, 200]), true);
});

test("frete: 30 ontem e na base, 1,5 vez o normal e 20 pontos a mais", () => {
  const normal = { total: 100, abandonou: 40 };
  assert.equal(freteAcima({ total: 30, abandonou: 18 }, normal), true); // 60% contra 40%: os dois no limite
  assert.equal(freteAcima({ total: 100, abandonou: 59 }, normal), false);
  assert.equal(freteAcima({ total: 29, abandonou: 29 }, normal), false);
  assert.equal(freteAcima({ total: 30, abandonou: 30 }, { total: 29, abandonou: 1 }), false);
  // 1,5 vez mas menos de 20 pontos.
  assert.equal(freteAcima({ total: 100, abandonou: 29 }, { total: 100, abandonou: 10 }), false);
  assert.equal(freteAcima({ total: 100, abandonou: 30 }, { total: 100, abandonou: 10 }), true);
  // 20 pontos mas menos de 1,5 vez.
  assert.equal(freteAcima({ total: 100, abandonou: 89 }, { total: 100, abandonou: 60 }), false);
  assert.equal(freteAcima({ total: 100, abandonou: 90 }, { total: 100, abandonou: 60 }), true);
});

test("sem estoque: todos os SKUs ativos do produto zerados; estoque não controlado não conta", () => {
  const p = (muda: Partial<ProdutoDoCatalogo>): ProdutoDoCatalogo => ({ sku: "1", produto: "10", nome: "Vestido Exemplo P", estoque: 0, ativo: true, ...muda });
  const catalogo = [
    p({}), p({ sku: "2", nome: "Vestido Exemplo M" }),
    p({ sku: "3", produto: "20", nome: "Saia Exemplo", estoque: 0 }), p({ sku: "4", produto: "20", nome: "Saia Exemplo G", estoque: 1 }),
    p({ sku: "5", produto: "30", nome: "Blusa Exemplo", estoque: null }),
    p({ sku: "6", produto: "40", nome: "Calça Exemplo" }), p({ sku: "7", produto: "40", nome: "Calça Exemplo G", estoque: 9, ativo: false }),
  ];
  const visitas = [
    visita({ produtos: ["1", "3"] }), visita({ produtos: [" VESTIDO exemplo m ", "Calça Exemplo"] }), visita({ produtos: ["5"] }),
  ];
  assert.deepEqual(esgotados(catalogo, visitas), [
    { id: "10", nome: "Vestido Exemplo P", peso: 2 },
    { id: "40", nome: "Calça Exemplo", peso: 1 },
  ]);
});

test("href: tela já filtrada, tipo e ids; nada de dinheiro nem nome, e só os nossos se leem de volta", () => {
  assert.equal(hrefDoAviso("gasto_sem_venda", ["meta-111", "google-2"]), "/painel/resultados?periodo=7d&por=campanha&aviso=gasto_sem_venda&obj=google-2,meta-111");
  assert.equal(hrefDoAviso("sem_estoque", ["10"]), "/painel/resultados?periodo=7d&por=produto&aviso=sem_estoque&obj=10");
  assert.equal(hrefDoAviso("frete", ["loja"]), "/painel/resultados?periodo=7d&aviso=frete&obj=loja");
  assert.equal(hrefDoAviso("gasto_pagina_pausada", ["meta-1"]), "/painel/pages?aviso=gasto_pagina_pausada&obj=meta-1");
  assert.deepEqual(lerHref(hrefDoAviso("gasto_sem_contato", ["meta-1", "meta-2"])), { tipo: "gasto_sem_contato", ids: ["meta-1", "meta-2"] });
  assert.equal(lerHref("/painel/resultados/rastreamento#fonte-site"), null);
  assert.equal(lerHref("/painel/resultados?aviso=outro&obj=1"), null);
  assert.equal(lerHref("/painel/resultados?aviso=frete"), null);
  assert.equal(lerHref(null), null);
});

test("calar: 7 dias por objeto, volta no oitavo, e a chave vencida sai na mesma gravação", () => {
  const mapa = comAvisoCalado({ "frete:loja": "2026-12-20T00:00:00.000Z" }, "gasto_sem_venda", ["meta-1"], AGORA);
  assert.deepEqual(mapa, { "gasto_sem_venda:meta-1": "2026-12-31T12:00:00.000Z" });
  const em = (dias: number) => new Date(AGORA.getTime() + dias * 86_400_000);
  assert.equal(calados(mapa, "gasto_sem_venda", em(6.99))("meta-1"), true);
  assert.equal(calados(mapa, "gasto_sem_venda", em(7))("meta-1"), false);
  assert.equal(calados(mapa, "gasto_sem_venda", AGORA)("meta-2"), false);
  assert.equal(calados(mapa, "gasto_sem_contato", AGORA)("meta-1"), false);
});

const obj = (nome: string, peso: number, valor = peso) => ({ id: `meta-${nome}`, nome, peso, valor });

test("textos: um objeto e vários, com as três que mais gastaram", () => {
  assert.deepEqual(textoDoAviso({ tipo: "gasto_sem_venda", objetos: [obj("Vitrine", 132)] }), {
    title: "Anúncio gastando sem venda",
    body: "Vitrine gastou R$ 132 em 3 dias e nenhuma venda foi ligada a ele.",
  });
  assert.deepEqual(textoDoAviso({ tipo: "gasto_sem_venda", objetos: [obj("D", 50), obj("A", 200), obj("C", 100), obj("B", 150)] }), {
    title: "4 anúncios gastando sem venda",
    body: "4 anúncios gastaram R$ 500 em 3 dias e nenhuma venda foi ligada a eles: A, B, C.",
  });
  assert.equal(
    textoDoAviso({ tipo: "gasto_sem_contato", objetos: [obj("Vitrine", 132.5)] }).body,
    "Vitrine gastou R$ 132,50 em 3 dias e nenhum contato novo foi ligado a ele.",
  );
  assert.equal(textoDoAviso({ tipo: "gasto_sem_contato", objetos: [obj("A", 1)] }).title, "Anúncio gastando sem contato novo");
  assert.equal(
    textoDoAviso({ tipo: "pagina_sem_visita", objetos: [obj("Vitrine", 132, 48)] }).body,
    "Vitrine teve 48 cliques e nenhuma visita chegou: a página pode estar fora do ar ou o link mudou.",
  );
  assert.equal(
    textoDoAviso({ tipo: "pagina_sem_visita", objetos: [obj("B", 1, 30), obj("A", 2, 40)] }).body,
    "2 anúncios tiveram 70 cliques e nenhuma visita chegou: A, B. A página pode estar fora do ar ou o link mudou.",
  );
  assert.equal(
    textoDoAviso({ tipo: "gasto_pagina_pausada", objetos: [obj("Vitrine", 60)] }).body,
    "Vitrine leva para uma página pausada ou fora do ar na Girumo.",
  );
  assert.equal(
    textoDoAviso({ tipo: "sem_estoque", objetos: [obj("Vestido Exemplo", 3)] }).body,
    "Vestido Exemplo está sem estoque na Yampi e teve visita de anúncio nos últimos 7 dias.",
  );
  assert.equal(textoDoAviso({ tipo: "sem_estoque", objetos: [obj("A", 3), obj("B", 1)] }).title, "2 produtos sem estoque com visita de anúncio");
  assert.equal(textoDoAviso({ tipo: "sem_estoque", objetos: [obj("A", 3)] }).title, "Produto sem estoque com visita de anúncio");
});

test("sem a chave de cifra o texto não leva valor nenhum", () => {
  const um = textoDoAviso({ tipo: "gasto_sem_venda", objetos: [obj("Vitrine", 132)] }, false);
  const varios = textoDoAviso({ tipo: "gasto_sem_contato", objetos: [obj("A", 100), obj("B", 90)] }, false);
  assert.equal(um.body, "Vitrine gastou nos últimos 3 dias e nenhuma venda foi ligada a ele.");
  assert.equal(varios.body, "2 anúncios gastaram nos últimos 3 dias e nenhum contato novo foi ligado a eles: A, B.");
});

test("queda e frete: dia da semana certo, com o gênero", () => {
  const queda = (dia: string, ontem = 80) => textoDoAviso({ tipo: "queda_visita", ontem, media: 210, dia });
  assert.deepEqual(queda("2026-12-23"), {
    title: "Menos visitas ontem",
    body: "Ontem foram 80 visitas; a média das últimas 4 quartas-feiras foi 210.",
  });
  assert.equal(queda("2026-12-26").body, "Ontem foram 80 visitas; a média dos últimos 4 sábados foi 210.");
  assert.equal(queda("2026-12-27", 1).body, "Ontem foi 1 visita; a média dos últimos 4 domingos foi 210.");
  assert.deepEqual(textoDoAviso({ tipo: "frete", ontem: { total: 40, abandonou: 30 }, normal: { total: 100, abandonou: 40 } }), {
    title: "Mais gente parando no frete",
    body: "Ontem, 30 de 40 que calcularam o frete não foram para o pagamento (75%). O normal da loja é 40%.",
  });
});
