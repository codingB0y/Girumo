import assert from "node:assert/strict";
import { test } from "node:test";

import type { FimDaTarefa, FonteAberta } from "@/lib/jornada/vendas/rodada";
import type { CodigoDeAnuncio } from "@/lib/jornada/anuncio-codigo";
import { lerDetalhes, type DepsDoDetalhe } from "@/lib/jornada/vendas/detalhe";
import type { VendaSemDetalhe } from "@/lib/stores/jornada-detalhe";
import type { VendaParaGravar } from "@/lib/stores/jornada-vendas";
import { AGORA, avisar, capturarLogs, chamadasDoBling, criarBlingFalso, HORA, json, linhaPendente, LOJA, MINUTO, pedidoDoBling, VIDA, type BlingFalso } from "@/test/bling-falso";

import { criarClienteBling } from "./cliente";
import { sincronizarLoja, type Gatilho } from "./sincronizar";

/**
 * O passo do detalhe da Jornada no fim da sincronização: depois da fila, com o cliente da rodada, e sem deixar rastro no que
 * a sincronização já faz (conexão, disjuntor, resultado).
 */

const OUTRA = "loja-2";
const SEGREDOS = /Fulana|Inventada|zap/;
const VISITANTE = "00000000-0000-4000-8000-0000000000aa";

type Mundo = ReturnType<typeof jornada>;
/** O lado da Jornada em memória: só a venda gravada com `detalhePendente: false` sai da espera. */
function jornada(f: BlingFalso, o: { ligada?: boolean; codigos?: Record<string, string>; anuncios?: Record<string, string>; recusa?: number[]; estado?: Record<string, unknown> } = {}) {
  const esperando = new Map<string, VendaSemDetalhe[]>([[LOJA, []]]);
  const leituras: string[] = [];
  const gravadas: { loja: string; v: VendaParaGravar }[] = [];
  const buscas: { loja: string; codigo: string; ate: Date }[] = [];
  const fins: FimDaTarefa[] = [];
  const estados = new Map<string, Record<string, unknown>>(o.estado ? [[LOJA, o.estado]] : []);
  const deps: DepsDoDetalhe = {
    ligada: async (t) => { leituras.push(`ligada ${t}`); return o.ligada ?? true; },
    pendentes: async (t, limite) => { leituras.push(`pendentes ${t}`); return (esperando.get(t) ?? []).slice(0, limite); },
    abrir: async (tenantId, fonte): Promise<FonteAberta> => ({ tenantId, fonte, trava: "t", cursor: null, estado: structuredClone(estados.get(tenantId) ?? {}) }),
    fechar: async (a, fim) => { estados.set(a.tenantId, JSON.parse(JSON.stringify(a.estado))); fins.push(fim); },
    visitante: async (loja, codigo, ate) => {
      buscas.push({ loja, codigo, ate });
      return o.codigos?.[codigo] === loja ? { visitanteId: VISITANTE, visitante: "g", visitaId: "v", visita: "s", pessoaId: null } : null;
    },
    anuncio: async (loja, codigo) => (o.anuncios?.[codigo] === loja ? ({ code: codigo } as CodigoDeAnuncio) : null),
    gravarVenda: async (loja, v) => {
      const id = (v.fonte as { blingOrderId: number }).blingOrderId;
      if (o.recusa?.includes(id)) throw new Error("venda_invalida: Fulana");
      gravadas.push({ loja, v });
      if (v.detalhePendente === false) esperando.set(loja, (esperando.get(loja) ?? []).filter((p) => p.pedido !== id));
      return "s1";
    },
  };
  f.deps.detalhes = (t, cliente, quando) => lerDetalhes(t, cliente, quando, deps);
  return { deps, esperando, leituras, gravadas, buscas, fins, estados, estado: () => estados.get(LOJA) ?? {} };
}

/** Pedidos à espera na loja (o primeiro é o mais novo) e o detalhe que o Bling devolve de cada um. */
function esperar(f: BlingFalso, m: Mundo, pedidos: (Partial<VendaSemDetalhe> & { pedido: number })[], detalhe: (id: number) => Response = (id) => json(200, { data: { id, itens: [] } }), loja = LOJA): void {
  m.esperando.set(loja, [...(m.esperando.get(loja) ?? []), ...pedidos.map((p) => ({ em: new Date(AGORA - HORA), pagaEm: null, numeroNaYampi: null, numeroNoBling: null, jaTinhaCodigo: false, ...p }))]);
  for (const { pedido } of pedidos) f.bling.forcadas.push({ caminho: new RegExp(`^/pedidos/vendas/${pedido}$`), vezes: Infinity, resposta: () => detalhe(pedido) });
}

async function rodar(f: BlingFalso, gatilho: Gatilho = "cron", orcamento = 60_000, detalhes?: number) {
  const logs = capturarLogs();
  const r = await sincronizarLoja(LOJA, gatilho, orcamento, VIDA[gatilho], f.deps, detalhes).finally(logs.restaurar);
  return { r, logs: logs.linhas.join("\n") };
}
const lidos = (f: BlingFalso, de = 5000) => f.bling.chamadas.map((c) => Number(/^\/pedidos\/vendas\/(\d+)$/.exec(c.caminho)?.[1])).filter((id) => id >= de);
const faixa = (de: number, n: number) => Array.from({ length: n }, (_, i) => ({ pedido: de + i }));
const comNaFila = (f: BlingFalso, id: number) => { f.bling.pedidos.set(id, pedidoDoBling(id)); f.pedidos.set(id, linhaPendente(id)); };

test("lê depois da fila, no ritmo do cliente da rodada, e grava itens e o código achado", async () => {
  const f = criarBlingFalso();
  const m = jornada(f, { codigos: { "7K302": LOJA } });
  comNaFila(f, 1001);
  esperar(f, m, [{ pedido: 5001 }], (id) => json(200, {
    data: {
      id, numeroLoja: "10", contato: { nome: "Fulana Exemplo" },
      observacoes: "Fulana, Rua Inventada 10, combinado no zap, codigo 7k3o2 e AT123", itens: [{ codigo: "V1", descricao: "Vestido", quantidade: 1, valor: 99.9 }],
    },
  }));
  const { r, logs } = await rodar(f);
  assert.deepEqual([r.processados, r.falhas, r.parou], [1, 0, undefined]);
  const ids = lidos(f, 1000);
  assert.deepEqual(ids, [1001, 5001]);
  assert.ok(new Set(f.bling.chamadas.map((c) => c.token)).size === 1);
  assert.deepEqual(m.gravadas, [{ loja: LOJA, v: {
    fonte: { blingOrderId: 5001 }, itens: [{ nome: "Vestido", sku: "V1", quantidade: 1, preco: 99.9 }],
    visitante: { id: VISITANTE, via: "codigo" }, detalhePendente: false,
  } }]);
  assert.deepEqual(m.buscas.map((b) => b.codigo), ["7K302"], "achou no primeiro: não procura os outros");
  assert.ok(m.buscas[0].ate.getTime() <= AGORA + MINUTO);
  const { lidos: n, com_itens, com_observacao, com_codigo, com_numero, iguais, diferentes } = m.estado();
  assert.deepEqual([n, com_itens, com_observacao, com_codigo, com_numero, iguais, diferentes], [1, 1, 1, 1, 1, 0, 0]);
  assert.deepEqual(m.fins, [{ ok: true, aviso: null, feitas: 1 }]);
  assert.doesNotMatch(JSON.stringify([m.gravadas, m.estado(), m.fins]) + logs, SEGREDOS);
});

test("candidato que não é de visitante da loja (AT123) não vale", async () => {
  const f = criarBlingFalso();
  const m = jornada(f, { codigos: { AT123: OUTRA } });
  esperar(f, m, [{ pedido: 5001 }], (id) => json(200, { data: { id, observacoes: "AT123" } }));
  await rodar(f);
  assert.deepEqual(m.gravadas[0].v, { fonte: { blingOrderId: 5001 }, itens: null, visitante: null, detalhePendente: false });
  assert.equal(m.estado().com_codigo, 0);
});

test("loja desligada: as mesmas chamadas ao Bling e ao banco de antes, mais uma leitura", async () => {
  const sem = criarBlingFalso();
  comNaFila(sem, 1001);
  const antes = await rodar(sem);
  const f = criarBlingFalso();
  const m = jornada(f, { ligada: false });
  comNaFila(f, 1001);
  esperar(f, m, [{ pedido: 5001 }]);
  const depois = await rodar(f);
  const vistas = (x: BlingFalso) => x.bling.chamadas.map((c) => `${c.caminho}?${c.query}`);
  assert.deepEqual(vistas(f), vistas(sem));
  assert.deepEqual(f.trilha, sem.trilha);
  assert.deepEqual(depois, antes);
  assert.deepEqual(m.leituras, [`ligada ${LOJA}`]);
});

test("ligada e sem nada à espera: só a leitura, nenhuma escrita", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  await rodar(f);
  assert.deepEqual([m.leituras, m.fins, m.gravadas], [[`ligada ${LOJA}`, `pendentes ${LOJA}`], [], []]);
});

test("só no cron: o aviso e a conexão não leem detalhe", async () => {
  for (const gatilho of ["aviso", "conexao"] as const) {
    const f = criarBlingFalso();
    const m = jornada(f);
    esperar(f, m, [{ pedido: 5001 }]);
    await rodar(f, gatilho);
    assert.deepEqual(m.leituras, []);
  }
});

test("uma vez por execução, mesmo com outra rodada para o pedido que chegou no meio", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  const passo = f.deps.detalhes;
  f.deps.detalhes = async (...a) => { await passo(...a); f.bling.pedidos.set(1002, pedidoDoBling(1002)); avisar(f, 1002); };
  await rodar(f);
  assert.equal(chamadasDoBling(f, "/pedidos/vendas/1002").length, 1, "a segunda rodada houve");
  assert.equal(m.leituras.filter((l) => l.startsWith("ligada")).length, 1);
});

test("a fila acabou com o tempo: o detalhe fica para a próxima", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  comNaFila(f, 1001);
  esperar(f, m, [{ pedido: 5001 }]);
  const { r } = await rodar(f, "cron", 19_000);
  assert.equal(r.parou, "orcamento");
  assert.deepEqual(m.leituras, []);
});

test("teto de 20 por execução, e o prazo de 20 s encerra antes", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  esperar(f, m, faixa(5000, 45));
  await rodar(f);
  assert.deepEqual(lidos(f), faixa(5000, 20).map((p) => p.pedido));
  await rodar(f);
  assert.equal(lidos(f).length, 40);

  const g = criarBlingFalso();
  const n = jornada(g);
  esperar(g, n, faixa(5000, 20), (id) => { g.agora += 4_000; return json(200, { data: { id } }); });
  const inicio = g.agora;
  await rodar(g);
  assert.ok(g.agora - inicio < 25_000);
  assert.equal(n.gravadas.length, lidos(g).length, "o que leu, gravou");
  assert.ok(n.gravadas.length < 6);
});

test("o tempo que o cron deu ao detalhe é o teto dele, e com zero nem começa", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  esperar(f, m, faixa(5000, 20), (id) => { f.agora += 1_000; return json(200, { data: { id } }); });
  await rodar(f, "cron", 60_000, 0);
  assert.deepEqual(m.leituras, []);
  const inicio = f.agora;
  await rodar(f, "cron", 60_000, 8_000);
  assert.ok(m.gravadas.length >= 2 && f.agora - inicio < 10_000, `${m.gravadas.length} em ${f.agora - inicio} ms`);
});

const RUINS: [string, () => Response][] = [
  ["500", () => json(500, {})],
  ["403 do escopo", () => json(403, { error: { type: "FORBIDDEN", message: "Fulana" } })],
  ["429 da cota do dia", () => json(429, { error: { type: "TOO_MANY_REQUESTS", period: "day" } })],
  ["429 do segundo", () => json(429, { error: { type: "TOO_MANY_REQUESTS", period: "second" } })],
  ["400", () => json(400, { error: { type: "VALIDATION_ERROR", message: "Fulana" } })],
  ["corpo torto", () => json(200, { data: "Fulana" })],
];
for (const [nome, resposta] of RUINS) {
  test(`detalhe com ${nome}: nem a conexão nem o resultado do Bling mudam`, async () => {
    const sem = criarBlingFalso();
    comNaFila(sem, 1001);
    const antes = await rodar(sem);
    const f = criarBlingFalso();
    const m = jornada(f);
    comNaFila(f, 1001);
    esperar(f, m, faixa(5000, 20), resposta);
    const depois = await rodar(f);
    assert.deepEqual(depois.r, antes.r);
    assert.deepEqual(f.atualizacoes, sem.atualizacoes);
    assert.deepEqual([f.conexao?.pausedUntil, f.conexao?.lastError, f.conexao?.consecutiveFailures], [null, null, 0]);
    assert.ok(new Set(lidos(f)).size <= 3, "três seguidos bastam para parar");
    assert.equal(m.gravadas.length, 0);
    assert.equal(m.fins.length, 1);
    assert.ok(m.fins[0].aviso);
    assert.doesNotMatch(JSON.stringify([m.estado(), m.fins]) + depois.logs, SEGREDOS);
  });
}

test("401 no detalhe: renova uma vez pela rodada, e o par novo vai para o banco", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  const passo = f.deps.detalhes;
  f.deps.detalhes = (...a) => { f.bling.aceitos = new Set(); return passo(...a); };
  m.esperando.set(LOJA, [{ pedido: 5001, em: new Date(AGORA), pagaEm: null, numeroNaYampi: null, numeroNoBling: null, jaTinhaCodigo: false }]);
  f.bling.pedidos.set(5001, pedidoDoBling(5001));
  const versao = f.conexao!.tokenVersion;
  const { r } = await rodar(f);
  assert.equal(chamadasDoBling(f, "/oauth/token").length, 1);
  assert.equal(f.conexao!.tokenVersion, versao + 1);
  assert.equal(m.gravadas.length, 1);
  assert.deepEqual([r.falhas, r.parou], [0, undefined]);
});

test("renovação que falha no detalhe: o resultado não conta falha, e o pedido segue à espera sem gastar tentativa", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  const passo = f.deps.detalhes;
  f.deps.detalhes = (...a) => { f.bling.aceitos = new Set(); f.bling.oauth = () => json(500, {}); return passo(...a); };
  m.esperando.set(LOJA, [{ pedido: 5001, em: new Date(AGORA), pagaEm: null, numeroNaYampi: null, numeroNoBling: null, jaTinhaCodigo: false }]);
  const { r } = await rodar(f);
  assert.deepEqual([r.falhas, r.parou], [0, undefined]);
  assert.deepEqual(m.estado().falhas, []);
  assert.equal(m.esperando.get(LOJA)?.length, 1);
});

test("o passo que lança não derruba a rodada", async () => {
  const f = criarBlingFalso();
  f.deps.detalhes = async () => { throw new Error("Fulana"); };
  const { r, logs } = await rodar(f);
  assert.deepEqual([r.falhas, r.parou], [0, undefined]);
  assert.doesNotMatch(logs, SEGREDOS);
});

test("vinte pedidos que sempre dão erro não seguram o vigésimo primeiro, e um dia saem da espera", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  esperar(f, m, faixa(5000, 20), () => json(400, {}));
  esperar(f, m, [{ pedido: 6000 }]);
  let voltas = 0;
  while (m.esperando.get(LOJA)!.some((p) => p.pedido === 6000)) {
    await rodar(f);
    f.agora += 5 * MINUTO;
    voltas += 1;
    assert.ok(voltas <= 30, "o bom nunca foi lido");
  }
  for (let i = 0; i < 80 && m.esperando.get(LOJA)!.length > 0; i++) {
    await rodar(f);
    f.agora += HORA;
  }
  assert.deepEqual(m.esperando.get(LOJA), []);
  assert.deepEqual(m.estado().falhas, []);
  assert.equal(lidos(f, 5000).filter((id) => id === 5000).length, 6);
});

test("banco que recusa a venda conta falha do pedido, sem a mensagem", async () => {
  const f = criarBlingFalso();
  const m = jornada(f, { recusa: [5000] });
  esperar(f, m, faixa(5000, 2));
  const { logs } = await rodar(f);
  assert.deepEqual(m.gravadas.map((g) => (g.v.fonte as { blingOrderId: number }).blingOrderId), [5001]);
  assert.equal(m.estado().lidos, 1);
  assert.equal((m.estado().falhas as unknown[]).length, 1);
  assert.doesNotMatch(logs, SEGREDOS);
});

test("pedido apagado no Bling sai da espera", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  esperar(f, m, [{ pedido: 5001 }], () => json(404, {}));
  await rodar(f);
  assert.deepEqual(m.gravadas.map((g) => g.v), [{ fonte: { blingOrderId: 5001 }, detalhePendente: false }]);
  assert.deepEqual([m.estado().apagados, m.estado().lidos, m.esperando.get(LOJA)], [1, 0, []]);
});

test("número da loja: só vai depois de 20 iguais, e um diferente para de mandar", async () => {
  const numero = (igual: (id: number) => boolean) => (id: number) => json(200, { data: { id, numeroLoja: igual(id) ? String(id) : "outro" } });
  const f = criarBlingFalso();
  const m = jornada(f);
  const par = (de: number, n: number) => faixa(de, n).map((p) => ({ ...p, numeroNaYampi: String(p.pedido) }));
  esperar(f, m, [...par(5000, 21), { pedido: 5021 }, { pedido: 5022, numeroNaYampi: "5022", numeroNoBling: "5022" }], numero(() => true));
  await rodar(f);
  await rodar(f);
  const mandados = () => m.gravadas.flatMap(({ v }) => ("blingOrderId" in v.fonte && v.fonte.numeroDaLoja ? [v.fonte.blingOrderId] : []));
  assert.deepEqual(mandados(), [5019, 5020, 5021, 5022], "o vigésimo igual abre, inclusive para ele");
  assert.equal(m.estado().iguais, 21, "par feito pelo próprio número não prova nada");
  esperar(f, m, [...par(5100, 1), { pedido: 5101 }], numero((id) => id !== 5100));
  await rodar(f);
  assert.deepEqual(mandados(), [5019, 5020, 5021, 5022]);
  assert.equal(m.estado().diferentes, 1);
  // O par errado não trava a loja: vinte iguais depois, volta a mandar.
  esperar(f, m, [...par(5200, 20), { pedido: 5220 }], numero(() => true));
  await rodar(f);
  await rodar(f);
  assert.deepEqual(mandados(), [5019, 5020, 5021, 5022, 5219, 5220]);
});

test("número da loja: o de outro canal do Bling não vai junto", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  esperar(f, m, [...faixa(5000, 20).map((p) => ({ ...p, numeroNaYampi: String(p.pedido) })), { pedido: 5020 }, { pedido: 5021 }],
    (id) => json(200, { data: { id, numeroLoja: String(id), loja: { id: id === 5020 ? 9 : 7 } } }));
  await rodar(f);
  await rodar(f);
  assert.deepEqual(m.gravadas.flatMap(({ v }) => ("blingOrderId" in v.fonte && v.fonte.numeroDaLoja ? [v.fonte.blingOrderId] : [])), [5019, 5021]);
});

test("duas lojas com o mesmo pedido e o mesmo código: cada uma só mexe no seu", async () => {
  const f = criarBlingFalso();
  const m = jornada(f, { codigos: { "7K3F2": OUTRA } });
  const detalhe = (id: number) => json(200, { data: { id, observacoes: "(7K3F2)" } });
  esperar(f, m, [{ pedido: 5001 }], detalhe);
  esperar(f, m, [{ pedido: 5001 }], detalhe, OUTRA);
  const cliente = criarClienteBling({ token: async () => "t", renovar: async () => "t", fetchImpl: f.deps.fetchImpl, esperar: f.deps.esperar, agora: () => f.agora });
  for (const loja of [LOJA, OUTRA]) await lerDetalhes(loja, cliente, { agora: () => f.agora, prazo: f.agora + 20_000 }, m.deps);
  assert.deepEqual(m.gravadas.map((g) => [g.loja, g.v.visitante?.via ?? null]), [[LOJA, null], [OUTRA, "codigo"]]);
  assert.deepEqual([m.estados.get(LOJA)?.com_codigo, m.estados.get(OUTRA)?.com_codigo], [0, 1]);
});

test("a visita vale até a hora do pedido; pago antes, até o pagamento; pedido que só tem o dia, até o fim dele", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  esperar(f, m, [
    { pedido: 5001, em: new Date("2026-10-11T01:30:00Z") },
    { pedido: 5002, em: new Date("2026-10-11T01:30:00Z"), pagaEm: new Date("2026-10-10T23:10:00Z") },
    { pedido: 5003, em: new Date("2026-10-10T15:00:00Z") },
  ], (id) => json(200, { data: { id, observacoesInternas: "(7K3F2)" } }));
  await rodar(f);
  assert.deepEqual(m.buscas.map((b) => b.ate.toISOString()), ["2026-10-11T01:30:00.000Z", "2026-10-10T23:10:00.000Z", "2026-10-11T02:59:59.999Z"]);
});

test("pedido de hoje que só tem o dia: a visita vale até agora", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  // `AGORA` é meio-dia em ponto de São Paulo, a hora de quem só tem o dia. A leitura é às 18h.
  const seis = AGORA + 6 * HORA;
  f.agora = seis;
  esperar(f, m, [{ pedido: 5001, em: new Date(AGORA) }], (id) => json(200, { data: { id, observacoesInternas: "(7K3F2)" } }));
  await rodar(f);
  const ate = m.buscas[0].ate.getTime();
  assert.ok(ate >= seis && ate <= seis + MINUTO, m.buscas[0].ate.toISOString());
});

test("sobra tempo para outra rodada: o pedido avisado durante o detalhe não espera o próximo cron", async () => {
  const f = criarBlingFalso();
  const m = jornada(f);
  esperar(f, m, faixa(5000, 20), (id) => {
    f.agora += 4_000;
    if (id === 5000) { f.bling.pedidos.set(1002, pedidoDoBling(1002)); avisar(f, 1002); }
    return json(200, { data: { id } });
  });
  const { r } = await rodar(f, "cron", 40_000);
  assert.ok(m.gravadas.length > 0);
  assert.equal(r.processados, 1);
  const curto = criarBlingFalso();
  const n = jornada(curto);
  esperar(curto, n, [{ pedido: 5001 }]);
  await rodar(curto, "cron", 28_000);
  assert.deepEqual(n.leituras, [], "sem essa sobra, nem começa");
});

test("a falha de um pedido que saiu da espera por outro caminho não deixa aviso", async () => {
  const f = criarBlingFalso();
  const m = jornada(f, { estado: { falhas: [[4000, 1, 1]] } });
  esperar(f, m, [{ pedido: 5001 }]);
  await rodar(f);
  assert.deepEqual(m.fins, [{ ok: true, aviso: null, feitas: 1 }]);
  assert.deepEqual(m.estado().falhas, []);
});

test("código de anúncio e código de visita na mesma observação: cada um vai para o seu lugar", async () => {
  const f = criarBlingFalso();
  const m = jornada(f, { codigos: { "7K3F2": LOJA }, anuncios: { "9M4P1": LOJA } });
  esperar(f, m, [{ pedido: 5001 }], (id) => json(200, { data: { id, observacoes: "(7K3F2) (9M4P1)" } }));
  await rodar(f);
  assert.deepEqual(m.gravadas[0].v, {
    fonte: { blingOrderId: 5001 }, itens: null, visitante: { id: VISITANTE, via: "codigo" }, codigoDeAnuncio: "9M4P1", detalhePendente: false,
  });
  assert.equal(m.estado().com_codigo, 1);
});

test("só o código do anúncio encerra a espera e conta; o de outra loja não acha nada", async () => {
  const f = criarBlingFalso();
  const m = jornada(f, { anuncios: { "9M4P1": LOJA, "8N5Q2": OUTRA } });
  esperar(f, m, [{ pedido: 5001 }, { pedido: 5002 }], (id) => json(200, { data: { id, observacoes: id === 5001 ? "(9M4P1)" : "(8N5Q2)" } }));
  await rodar(f);
  const por = (id: number) => m.gravadas.find((g) => (g.v.fonte as { blingOrderId: number }).blingOrderId === id)!.v;
  assert.deepEqual(por(5001), { fonte: { blingOrderId: 5001 }, itens: null, visitante: null, codigoDeAnuncio: "9M4P1", detalhePendente: false });
  assert.deepEqual(por(5002), { fonte: { blingOrderId: 5002 }, itens: null, visitante: null, detalhePendente: false });
  assert.equal(m.estado().com_codigo, 1);
});

test("candidato que é de anúncio não é procurado como visitante", async () => {
  const f = criarBlingFalso();
  const m = jornada(f, { codigos: { "9M4P1": LOJA }, anuncios: { "9M4P1": LOJA } });
  esperar(f, m, [{ pedido: 5001 }], (id) => json(200, { data: { id, observacoes: "(9M4P1)" } }));
  await rodar(f);
  assert.deepEqual(m.gravadas[0].v, { fonte: { blingOrderId: 5001 }, itens: null, visitante: null, codigoDeAnuncio: "9M4P1", detalhePendente: false });
  assert.deepEqual(m.buscas, []);
});

test("venda que já tem código (ligado à mão) não é reescrita pela observação do pedido", async () => {
  const f = criarBlingFalso();
  const m = jornada(f, { anuncios: { "9M4P1": LOJA } });
  esperar(f, m, [{ pedido: 5001, jaTinhaCodigo: true }], (id) => json(200, { data: { id, observacoes: "(9M4P1)" } }));
  await rodar(f);
  assert.deepEqual(m.gravadas[0].v, { fonte: { blingOrderId: 5001 }, itens: null, visitante: null, detalhePendente: false });
});
