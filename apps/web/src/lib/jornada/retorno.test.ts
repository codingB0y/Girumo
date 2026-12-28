import assert from "node:assert/strict";
import { test } from "node:test";

import type { NumerosDaRede, RelatorioDaJornada } from "./relatorio";
import { escreverVezes, gastoNoCone, notaDoGasto, resumoDoGasto, retornoDosAnuncios } from "./retorno";

type Entrada = Pick<RelatorioDaJornada, "gasto" | "tipos" | "anuncios" | "doFunil">;

const rede = (muda: Partial<NumerosDaRede> = {}): NumerosDaRede => ({ conta: null, gasto: 0, vendido: 0, pedidos: 0, visitas: 0, ...muda });
const semConta = { google: rede(), meta: rede(), outra: rede() };
const lida = (gasto: number, muda: Partial<NumerosDaRede> = {}) => rede({ conta: true, gasto, vendido: 100, pedidos: 2, visitas: 40, ...muda });
const semLer = (muda: Partial<NumerosDaRede> = {}) => rede({ vendido: 900, pedidos: 9, visitas: 160, ...muda });

/** Nove em cada dez reais vieram da Meta; o gasto é o do Google, a menos que o teste diga outra coisa. */
function entrada(redes: Partial<NonNullable<Entrada["anuncios"]>> | null, muda: Partial<Entrada> = {}): Entrada {
  const anuncios = redes && { ...semConta, ...redes };
  const gasto = muda.gasto ?? (anuncios ? anuncios.google.gasto + anuncios.meta.gasto : 250);
  return {
    gasto, anuncios, doFunil: { vendido: 1000, pedidos: 11, gasto },
    tipos: [{ tipo: "pago", valor: 1000, pedidos: 11 }],
    ...muda,
  };
}
const nota = (e: Entrada) => notaDoGasto(retornoDosAnuncios(e)!);
/** `Intl` separa "R$" do número com espaço sem quebra. */
const limpo = (s: string | null) => s?.replace(/\u00a0/g, " ") ?? null;
const SEM_ORIGEM: Entrada["tipos"] = [{ tipo: "pago", valor: 1000, pedidos: 11 }, { tipo: "sem", valor: 50, pedidos: 1 }];

test("a venda de uma rede sem conta não entra no retorno da outra", () => {
  const e = entrada({ google: lida(250), meta: semLer() }, { tipos: SEM_ORIGEM });
  assert.deepEqual(retornoDosAnuncios(e), {
    gasto: 250, vendido: 100, pedidos: 2, so: ["google"], faltam: [{ rede: "meta", conectada: false }], minimo: true,
  });
  assert.equal(nota(e), "No Google, voltou pelo menos 0,4 vez. A conta da Meta não está conectada.");
  assert.equal(nota(entrada({ google: semLer(), meta: lida(20) })), "Na Meta, voltou 5,0 vezes. A conta do Google não está conectada.");
});

test("todo o gasto é conhecido: a conta e a frase são as de sempre", () => {
  const frase = "Voltou 4,0 vezes nas vendas que vieram de anúncio";
  for (const e of [
    entrada(null), // o banco ainda sem a função nova
    entrada({ meta: semLer() }, { gasto: 250 }), // nenhuma conta conectada: o gasto é o que a loja lançou
    entrada({ google: lida(100), meta: lida(150, { vendido: 900 }) }),
    entrada({ google: lida(250) }, { tipos: SEM_ORIGEM }), // só o Google anuncia
    entrada({ google: lida(200) }, { gasto: 250 }), // e a loja lançou à mão os dias de antes da conta
    entrada({ google: lida(100), meta: lida(100), outra: semLer() }, { gasto: 250 }), // o TikTok não se conecta: vale o lançado
    entrada({ google: lida(0), meta: semLer() }, { gasto: 250 }), // o único gasto que há é o lançado
  ]) {
    assert.equal(nota(e), frase);
    assert.deepEqual([retornoDosAnuncios(e)?.so, retornoDosAnuncios(e)?.faltam], [null, []]);
  }
});

test("o gasto lançado à mão não cobre a rede sem conta quando há gasto lido de outra", () => {
  const e = entrada({ google: lida(250), meta: semLer() }, { gasto: 315 });
  assert.equal(nota(e), "No Google, voltou 0,4 vez. A conta da Meta não está conectada.");
});

test("uma visita solta não muda a conta; uma venda ou uma parte das visitas muda", () => {
  const faltam = (meta: NumerosDaRede) => retornoDosAnuncios(entrada({ google: lida(250, { visitas: 190 }), meta }))!.faltam.length;
  assert.deepEqual(
    [rede({ visitas: 9 }), rede({ visitas: 10 }), rede({ pedidos: 1 }), rede()].map(faltam),
    [0, 1, 1, 0],
  );
  // A base é toda visita de anúncio, também a de rede que não se conecta.
  assert.deepEqual(retornoDosAnuncios(entrada({
    google: lida(250, { visitas: 100 }), meta: rede({ visitas: 10 }), outra: rede({ visitas: 100 }),
  }))!.faltam, []);
  // Sem visita nenhuma no período, zero não é parte que pese.
  assert.equal(retornoDosAnuncios(entrada({ google: lida(250, { visitas: 0 }) }))!.so, null);
});

test("a conta que não soma ou parou manda conferir, no lugar onde a situação dela aparece", () => {
  const parada = semLer({ conta: false, gasto: 30 });
  assert.equal(nota(entrada({ google: lida(250), meta: parada })), "No Google, voltou 0,4 vez. Falta gasto da conta da Meta: confira em Resultados › Anúncios.");
  assert.equal(nota(entrada({ google: parada, meta: lida(250) })), "Na Meta, voltou 0,4 vez. Falta gasto da conta do Google: confira em Resultados › Rastreamento.");
  assert.equal(nota(entrada({ google: parada, meta: semLer() })),
    "Falta gasto da conta do Google: confira em Resultados › Rastreamento. A conta da Meta não está conectada.");
});

test("sem gasto lido, só o que falta; sem venda, a frase diz isso", () => {
  assert.equal(nota(entrada({ google: lida(0), meta: semLer() })), "A conta da Meta não está conectada.");
  assert.equal(nota(entrada({ google: lida(250, { vendido: 0, pedidos: 0 }), meta: semLer() })),
    "Nenhuma venda paga ligada aos anúncios do Google. A conta da Meta não está conectada.");
  assert.equal(nota(entrada({ google: lida(250) }, { tipos: [] })), "Nenhuma venda paga ligada a anúncio");
  assert.equal(nota(entrada(null, { gasto: 0 })), "Nenhum gasto lançado");
  assert.equal(nota(entrada({ meta: semLer() })), "Nenhum gasto lançado"); // loja sem conta nenhuma: como antes
  assert.equal(nota(entrada({ google: lida(0), outra: semLer() })), "Nenhum gasto lançado");
});

test("as duas contas em dia e outra rede com venda: o retorno diz de quais é", () => {
  const e = entrada({ google: lida(100), meta: lida(100, { vendido: 900 }), outra: semLer({ pedidos: 0 }) });
  assert.equal(nota(e), "No Google e na Meta, voltou 5,0 vezes.");
  // O que sobra da conta com centavos não é gasto lançado à mão.
  assert.deepEqual(retornoDosAnuncios(entrada({ google: lida(0.1), meta: lida(0.7), outra: semLer() }, { gasto: 0.8 }))!.so, ["google", "meta"]);
  // A venda de fonte que não se conhece pode ser de uma das duas.
  assert.match(nota(entrada({ google: lida(100), meta: lida(100), outra: semLer() })), /voltou pelo menos 1,0 vez\.$/);
});

test("é o mínimo quando há venda sem origem, ou contada pela cliente", () => {
  const minimo = (tipo: Entrada["tipos"][number]["tipo"], pedidos: number) =>
    retornoDosAnuncios(entrada({ google: lida(250), meta: semLer() }, { tipos: [{ tipo, valor: 0, pedidos }] }))!.minimo;
  assert.deepEqual([minimo("sem", 1), minimo("indefinido", 1), minimo("sem", 0), minimo("organico", 3)], [true, true, false, false]);
});

test("sem ads:manage não há retorno", () => {
  const e = { ...entrada({ google: lida(250), meta: semLer() }), gasto: null };
  assert.equal(retornoDosAnuncios(e), null);
  assert.deepEqual(gastoNoCone(e), { porPessoa: null, pe: null });
});

test("vez até 1,9 e vezes de 2,0 em diante, com o que a tela mostra", () => {
  assert.deepEqual([0.39, 1, 1.94, 1.96, 2, 1234.5].map(escreverVezes), ["0,4 vez", "1,0 vez", "1,9 vez", "2,0 vezes", "2,0 vezes", "1.234,5 vezes"]);
  assert.deepEqual([0.094, 0.021, 0.0004, 0].map(escreverVezes), ["0,09 vez", "0,02 vez", "0,0004 vez", "0,0 vez"]);
});

test("resumo da semana: gasto, venda e retorno das mesmas redes, e o que falta", () => {
  const resumo = (e: Entrada) => limpo(resumoDoGasto(retornoDosAnuncios(e)!, 5));
  assert.equal(resumo(entrada(null)), "Gasto em anúncio: R$ 250. Vendas que vieram de anúncio: R$ 1.000. Voltou 4,0 vezes.");
  assert.equal(resumo(entrada(null, { tipos: [{ tipo: "pago", valor: 1000, pedidos: 4 }] })), "Gasto em anúncio: R$ 250. Vendas que vieram de anúncio: R$ 1.000.");
  assert.equal(resumo(entrada({ google: lida(250), meta: semLer() })),
    "Gasto em anúncio no Google: R$ 250. Vendas que vieram de anúncio do Google: R$ 100. A conta da Meta não está conectada.");
  assert.equal(resumo(entrada({ google: lida(250, { pedidos: 5 }), meta: semLer() }, { tipos: SEM_ORIGEM })),
    "Gasto em anúncio no Google: R$ 250. Vendas que vieram de anúncio do Google: R$ 100. Voltou pelo menos 0,4 vez. A conta da Meta não está conectada.");
  assert.equal(resumo(entrada({ meta: semLer({ conta: false, gasto: 30 }) })), "Falta gasto da conta da Meta: confira em Resultados › Anúncios.");
});

test("cone: com gasto faltando não há custo por pessoa, e o pé diz de quem falta", () => {
  const cone = (e: Entrada) => { const c = gastoNoCone(e); return [c.porPessoa, limpo(c.pe)]; };
  assert.deepEqual(cone(entrada(null)), [250, "R$ 250 em anúncio"]);
  assert.deepEqual(cone(entrada({ google: lida(250), meta: semLer() })), [null, "R$ 250 em anúncio, sem o gasto da Meta"]);
  assert.deepEqual(cone(entrada({ google: lida(0), meta: semLer() })), [null, "sem o gasto da Meta"]);
  assert.deepEqual(cone(entrada({ google: semLer({ conta: false }), meta: semLer() })), [null, "sem o gasto do Google e da Meta"]);
  assert.deepEqual(cone(entrada(null, { gasto: 0 })), [0, "sem gasto em anúncio"]);
  assert.deepEqual(cone(entrada({ google: lida(100), meta: lida(100), outra: semLer() })), [null, "R$ 200 em anúncio"]);
  // Funil por onde o anúncio não passou: a loja tem gasto, e ele não.
  assert.deepEqual(cone(entrada(null, { doFunil: { vendido: 0, pedidos: 0, gasto: 0 } })), [0, null]);
});
