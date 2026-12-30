import assert from "node:assert/strict";
import { test } from "node:test";

import type { ItemDoCarrinho } from "@/lib/stores/store-products";
import { YampiErro } from "@/lib/yampi/api";
import { NAO_ENTENDIDA, type PedidoDeFrete } from "@/lib/yampi/frete";
import type { ConexaoYampi } from "@/lib/yampi/tipos";

import { modeloGrupoVip } from "../grupo-vip";
import { modeloDeTeste } from "../teste/modelo-de-teste";
import { criarMemoria, receberFrete, type DepsDoFrete } from "./rota";

const A = "tenant-a";
const B = "tenant-b";
const HOST = "www.girumo.com.br";
const PAGINA_A = `https://${HOST}/s/loja-a/loja`;
const CEP = "01001000";
const PEDIDO = 760000001;
const OPCAO = { nome: "PAC", preco: 23.5, prazo: "7 dias" };

const item = (sku: string, o: Partial<ItemDoCarrinho> = {}): ItemDoCarrinho => ({
  sku, nome: `Produto ${sku}`, foto: null, preco: 59.9, precoPromocional: null, estoque: 5,
  checkoutHost: "pagar.loja-exemplo.com.br", checkoutToken: `TOKEN00${sku}`,
  peso: null, altura: null, largura: null, comprimento: null, ...o,
});
const TABELA: Record<string, ItemDoCarrinho[]> = {
  [A]: [
    item("101", { precoPromocional: 49.9 }), item("102"), item("103", { estoque: 0 }),
    item("104", { checkoutHost: "outro.loja-exemplo.com.br" }), item("105", { checkoutToken: null }),
  ],
  [B]: [item("202")],
};

function mundo(o: Partial<DepsDoFrete> = {}) {
  let relogio = 1_000_000;
  const cotacoes: PedidoDeFrete[] = [];
  const lidas: string[] = [];
  const tetos: string[] = [];
  /** O que ficou para depois da resposta, e o que cada tarefa gravou ao correr. */
  const depois: Array<() => Promise<unknown>> = [];
  const motivos: Array<[tenant: string, pedido: number, motivo: string | null]> = [];
  const memoria = criarMemoria();
  const deps: DepsDoFrete = {
    comBanco: () => true,
    lojaDoEndereco: async (e) => ({ "loja-a": A, "loja-b": B })[e] ?? null,
    donoDoHost: async (h) => (h === "links.loja-a.com.br" ? A : null),
    ajustes: async (t) => ({ endereco: t === A ? "loja-a" : "loja-b", marca: {}, rastreio: { pixel: null, ga4: null } }),
    pagina: async (_t, c) => ({ id: "p", modelo: c === "/vip" ? "grupo-vip" : "loja", publicada: { conteudo: {}, escondidas: [], versaoDoModelo: 1 }, busca: {}, grupos: {} }),
    mapa: async () => ({ paginas: { "/loja": "no_ar", "/vip": "no_ar" }, redirecionamentos: {}, modelos: {} }),
    modelo: (id) => (id === "grupo-vip" ? { modelo: modeloGrupoVip } : { modelo: modeloDeTeste }),
    limitar: async (id) => { tetos.push(id); return false; },
    // O corpo nunca escolhe a loja da leitura.
    itens: async (t, skus) => { lidas.push(`${t}:${skus.join()}`); return TABELA[t].filter((i) => skus.includes(i.sku)); },
    conexao: async (t) => ({ tenantId: t, alias: `alias-${t}`, status: "ativa", userTokenSelado: "v1.um" }) as ConexaoYampi,
    pedidoDeReferencia: async () => PEDIDO,
    cotar: async (_c, p) => { cotacoes.push(p); return [OPCAO]; },
    guardarMotivo: async (...m) => { motivos.push(m); },
    depois: (tarefa) => { depois.push(tarefa); },
    memoria,
    agora: () => relogio,
    ...o,
  };
  const correrDepois = async () => { for (const tarefa of depois.splice(0)) await tarefa(); };
  return { deps, cotacoes, lidas, tetos, memoria, motivos, depois, correrDepois, passar: (ms: number) => { relogio += ms; } };
}

function pedido(corpo: object = {}, o: { host?: string; headers?: Record<string, string>; cru?: string } = {}): Request {
  const host = o.host ?? HOST;
  const inteiro = { pagina: PAGINA_A, cep: CEP, itens: [{ sku: "101", quantidade: 2 }], ...corpo };
  return new Request(`https://${host}/api/p/site/frete`, {
    method: "POST",
    headers: { host, origin: `https://${host}`, "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...o.headers },
    body: o.cru ?? JSON.stringify(inteiro),
  });
}

async function pedir(m: ReturnType<typeof mundo>, corpo: object = {}) {
  const res = await receberFrete(pedido(corpo), m.deps);
  return [res.status, await res.json()] as const;
}
const VAZIO = [200, { opcoes: [] }] as const;

test("cota com o preço, a quantidade e o pedido da tabela; sem cache no navegador", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const m = mundo();
  const res = await receberFrete(pedido({ itens: [{ sku: "101", quantidade: 5 }] }), m.deps);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual([res.status, await res.json()], [200, { opcoes: [OPCAO] }]);
  assert.deepEqual(m.cotacoes, [{ pedidoId: PEDIDO, cep: CEP, itens: [{ sku: "101", quantidade: 5, preco: 49.9 }] }]);
  assert.deepEqual(m.lidas, [`${A}:101`]);
});

test("estoque menor que o pedido: lista vazia, a gaveta reenvia a sacola acertada", async () => {
  const m = mundo();
  assert.deepEqual(await pedir(m, { itens: [{ sku: "101", quantidade: 9 }] }), VAZIO);
  assert.equal(m.cotacoes.length, 0);
});

test("sem pedido de teste, sem conexão ou sem poder vender tudo: lista vazia, sem chamar a Yampi", async () => {
  for (const o of [{ pedidoDeReferencia: async () => null }, { conexao: async () => null }] as Partial<DepsDoFrete>[]) {
    const m = mundo(o);
    assert.deepEqual(await pedir(m), VAZIO);
    assert.equal(m.cotacoes.length, 0);
  }
  const m = mundo();
  for (const itens of [["202"], ["999"], ["103"], ["105"], ["101", "104"], ["101", "103"], ["101", "202"]]) {
    assert.deepEqual(await pedir(m, { itens: itens.map((sku) => ({ sku, quantidade: 1 })) }), VAZIO, itens.join());
  }
  assert.equal(m.cotacoes.length, 0);
  assert.ok(m.lidas.every((l) => l.startsWith(`${A}:`)));
});

test("outra loja no mesmo host usa a conexão e o pedido dela, e o cache não atravessa", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const de: string[] = [];
  const m = mundo({
    pedidoDeReferencia: async (tenant) => { de.push(tenant); return PEDIDO; },
    itens: async (_t, skus) => skus.map((s) => item(s)),
  });
  await pedir(m);
  await pedir(m, { pagina: `https://${HOST}/s/loja-b/loja` });
  assert.deepEqual(de, [A, B]);
  assert.equal(m.cotacoes.length, 2);
  assert.equal((await receberFrete(pedido({ pagina: "https://links.outra.com.br/s/loja" }, { host: "links.outra.com.br" }), m.deps)).status, 404);
});

test("mesmo CEP e mesmos itens, em qualquer ordem: uma chamada em 30 minutos", async (t) => {
  const log = t.mock.method(console, "log", () => undefined);
  const m = mundo();
  const um = { sku: "101", quantidade: 1 };
  const dois = { sku: "102", quantidade: 2 };
  await pedir(m, { itens: [um, dois] });
  m.passar(29 * 60_000);
  assert.deepEqual(await pedir(m, { itens: [dois, um] }), [200, { opcoes: [OPCAO] }]);
  assert.equal(m.cotacoes.length, 1);
  assert.equal(log.mock.callCount(), 1);
  await pedir(m, { itens: [um, dois], cep: "20040002" });
  await pedir(m, { itens: [um] });
  m.passar(2 * 60_000);
  await pedir(m, { itens: [um, dois] });
  assert.equal(m.cotacoes.length, 4);
});

test("o cache tem tamanho máximo", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const m = mundo();
  for (let i = 0; i < 1100; i++) await pedir(m, { cep: String(10_000_000 + i) });
  assert.ok(m.memoria.cache.size <= 1000);
});

test("tetos das chamadas de verdade (IP, loja, todas) só contam quando não há cache; estourou, lista vazia", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const m = mundo();
  await pedir(m);
  const deChamada = m.tetos.filter((id) => id.startsWith("frete-chamada"));
  assert.equal(deChamada.length, 3);
  await pedir(m);
  assert.equal(m.tetos.filter((id) => id.startsWith("frete-chamada")).length, 3);
  for (const qual of deChamada) {
    const n = mundo({ limitar: async (id) => id === qual });
    assert.deepEqual(await pedir(n), VAZIO, qual);
    assert.equal(n.cotacoes.length, 0);
    assert.equal(n.memoria.cache.size, 0);
  }
  const maximos: Array<[string, number, number | undefined]> = [];
  await pedir(mundo({ limitar: async (id, max, _janela, o) => { maximos.push([id, max, o?.maxSeFalhar]); return false; } }));
  const todas = maximos.find(([id]) => id === "frete-chamada:todas");
  assert.ok(todas && todas[1] <= 20 && (todas[2] ?? 99) <= 5);
  assert.ok((maximos.find(([id]) => id.startsWith("frete-chamada-ip:"))?.[1] ?? 99) <= 6);
  assert.ok((maximos.find(([id]) => id === `frete-chamada:${A}`)?.[1] ?? 99) <= 6);
});

test("teto de pedidos: 429 antes de ler a tabela", async () => {
  for (const qual of ["frete-ip-geral:", `frete-ip:${A}:`, `frete:${A}`]) {
    const m = mundo({ limitar: async (id) => id.startsWith(qual) });
    assert.equal((await receberFrete(pedido(), m.deps)).status, 429, qual);
    assert.deepEqual([m.lidas, m.cotacoes], [[], []]);
  }
});

test("corpo com preço, peso ou medida, CEP torto, itens demais ou grande: recusado antes de qualquer leitura", async () => {
  const m = mundo();
  for (const corpo of [
    { itens: [{ sku: "101", quantidade: 1, preco: 0.01 }] }, { itens: [{ sku: "101", quantidade: 1, peso: 1 }] },
    { itens: [{ sku: "101", quantidade: 1, altura: 1 }] }, { total: 1 }, { tenant: B }, { pedido: 1 },
    { cep: "0100100" }, { cep: "00000000" }, { cep: "00999999" }, { cep: "01001-000" }, { cep: "010010000" }, { cep: 1001000 }, { cep: undefined }, { itens: [] },
    { itens: [{ sku: "101", quantidade: 1 }, { sku: "101", quantidade: 1 }] },
  ]) assert.equal((await receberFrete(pedido(corpo), m.deps)).status, 400, JSON.stringify(corpo));
  assert.equal((await receberFrete(pedido({}, { cru: "{" }), m.deps)).status, 400);
  assert.equal((await receberFrete(pedido({}, { cru: `"${"x".repeat(5000)}"` }), m.deps)).status, 413);
  assert.equal((await receberFrete(pedido({}, { headers: { origin: "https://outro.com" } }), m.deps)).status, 403);
  assert.deepEqual([m.lidas, m.tetos, m.cotacoes], [[], [], []]);
});

test("página que não vende ou não existe: 404", async () => {
  const m = mundo();
  for (const pagina of [`https://${HOST}/s/loja-a/vip`, `https://${HOST}/s/loja-a/nada`, ""]) {
    assert.deepEqual(await pedir(m, { pagina }), [404, { error: "pagina" }]);
  }
  assert.equal(m.cotacoes.length, 0);
});

const CEPS = ["01001000", "20040002", "30110000", "40010000", "50010000", "60010000", "70010000", "80010000", "90010000"];

/** Um mundo em que a Yampi responde o que `erro` mandar (null = cota). */
function recusando(o: Partial<DepsDoFrete> = {}) {
  const estado = { erro: null as Error | null, chamadas: 0 };
  const m = mundo({
    cotar: async () => { estado.chamadas++; if (estado.erro) throw estado.erro; return [OPCAO]; },
    itens: async (_t, skus) => skus.map((s) => item(s)),
    ...o,
  });
  let i = 0;
  const vez = async (loja = "loja-a", cep = CEPS[i++ % CEPS.length]) =>
    (await pedir(m, { cep, pagina: `https://${HOST}/s/${loja}/loja` }))[1].opcoes.length as number;
  return { ...m, estado, vez };
}

test("401 e 403 pausam a loja na hora, por 30 minutos; outra loja segue", async (t) => {
  t.mock.method(console, "log", () => undefined);
  for (const status of [401, 403]) {
    const m = recusando();
    m.estado.erro = new YampiErro(status, "x");
    await m.vez();
    await m.vez();
    assert.equal(m.estado.chamadas, 1, String(status));
    m.passar(29 * 60_000);
    await m.vez();
    assert.equal(m.estado.chamadas, 1);
    await m.vez("loja-b");
    assert.equal(m.estado.chamadas, 2, "a pausa é só da loja recusada");
    m.passar(2 * 60_000);
    await m.vez();
    assert.equal(m.estado.chamadas, 3);
  }
});

test("um CEP recusado não desliga a loja: só ele fica guardado; três diferentes seguidos pausam 5 minutos", async (t) => {
  t.mock.method(console, "log", () => undefined);
  for (const status of [400, 404, 422, NAO_ENTENDIDA]) {
    const m = recusando();
    m.estado.erro = new YampiErro(status, "x");
    for (let i = 0; i < 4; i++) await m.vez("loja-a", "99999999");
    assert.equal(m.estado.chamadas, 1, `${status}: a mesma consulta recusada não se repete`);
    m.estado.erro = null;
    assert.equal(await m.vez("loja-a", "01001000"), 1, "os outros CEPs seguem");
    // O acerto zera a conta: duas recusas, um acerto, duas recusas não pausam.
    m.estado.erro = new YampiErro(status, "x");
    await m.vez("loja-a", "11000000");
    await m.vez("loja-a", "12000000");
    m.estado.erro = null;
    assert.equal(await m.vez("loja-a", "13000000"), 1);
    m.estado.erro = new YampiErro(status, "x");
    await m.vez("loja-a", "14000000");
    await m.vez("loja-a", "15000000");
    await m.vez("loja-a", "16000000");
    const antes: number = m.estado.chamadas;
    m.estado.erro = null;
    assert.equal(await m.vez("loja-a", "17000000"), 0, "três seguidas pausam");
    assert.equal(m.estado.chamadas, antes);
    m.passar(5 * 60_000 + 1);
    assert.equal(await m.vez("loja-a", "17000000"), 1);
  }
});

test("outro pedido de teste ou reconectar a Yampi levanta a pausa", async (t) => {
  t.mock.method(console, "log", () => undefined);
  let pedidoDeTeste = PEDIDO;
  let token = "v1.um";
  const m = recusando({
    pedidoDeReferencia: async () => pedidoDeTeste,
    conexao: async (t) => ({ tenantId: t, alias: "a", status: "ativa", userTokenSelado: token }) as ConexaoYampi,
  });
  m.estado.erro = new YampiErro(401, "x");
  await m.vez();
  m.estado.erro = null;
  assert.equal(await m.vez(), 0);
  pedidoDeTeste = PEDIDO + 1;
  assert.equal(await m.vez(), 1);
  m.estado.erro = new YampiErro(401, "x");
  await m.vez();
  m.estado.erro = null;
  assert.equal(await m.vez(), 0);
  token = "v1.dois";
  assert.equal(await m.vez(), 1);
});

test("429 pausa todas pelo tempo pedido; demora e 500 não pausam", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const m = recusando();
  for (const status of [0, 500, 502]) {
    m.estado.erro = new YampiErro(status, "x");
    await m.vez();
  }
  assert.equal(m.estado.chamadas, 3);
  m.estado.erro = new YampiErro(429, "x", 120_000);
  await m.vez();
  await m.vez("loja-b");
  assert.equal(m.estado.chamadas, 4);
  m.passar(121_000);
  await m.vez("loja-b");
  assert.equal(m.estado.chamadas, 5);
});

test("por que a consulta não saiu fica guardado com a loja e o pedido dela; a que sai apaga", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const m = recusando();
  const casos: Array<[erro: Error | null, motivo: string | null]> = [
    [new YampiErro(422, "x", null, "Pedido cancelado. [ABCD-1234]"), "HTTP 422: Pedido cancelado. [ABCD-1234]"],
    [new YampiErro(404, "x"), "HTTP 404"],
    [null, null],
    [new YampiErro(NAO_ENTENDIDA, "x", null, "[{service:string}]"), "HTTP 200: [{service:string}]"],
    [new YampiErro(0, "x"), "sem resposta"],
    [new YampiErro(500, "x"), "HTTP 500"],
  ];
  for (const [erro, motivo] of casos) {
    m.estado.erro = erro;
    await m.vez();
    assert.deepEqual(m.motivos, [], "quem pediu o frete não espera a gravação");
    await m.correrDepois();
    assert.deepEqual(m.motivos.splice(0), [[A, PEDIDO, motivo]]);
  }
  m.estado.erro = null;
  await m.vez("loja-b");
  await m.correrDepois();
  assert.deepEqual(m.motivos.splice(0), [[B, PEDIDO, null]]);
});

test("frete que a Yampi aceita e não oferece também apaga o motivo", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const m = mundo({ cotar: async () => [] });
  await pedir(m);
  await m.correrDepois();
  assert.deepEqual(m.motivos, [[A, PEDIDO, null]]);
});

test("o motivo só muda com uma consulta de verdade, e o 401 e a falha daqui não são dela", async (t) => {
  t.mock.method(console, "log", () => undefined);
  for (const erro of [new YampiErro(401, "x"), new Error("x")]) {
    const m = recusando();
    m.estado.erro = erro;
    await m.vez();
    assert.equal(m.estado.chamadas, 1);
    assert.equal(m.depois.length, 0);
  }
  const m = mundo();
  await pedir(m);
  await pedir(m);
  assert.equal(m.depois.length, 1, "a resposta guardada não grava de novo");
  const cheio = mundo({ limitar: async (id) => id.startsWith("frete-chamada") });
  await pedir(cheio);
  assert.equal(cheio.depois.length, 0);
});

test("gravar o motivo falhou, na hora ou depois: a resposta é a mesma, e a linha não diz o que era", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const linhas: string[] = [];
  t.mock.method(console, "warn", (...a: unknown[]) => { linhas.push(a.map(String).join(" ")); });
  const doBanco = mundo({ guardarMotivo: async () => { throw new Error(`linha ${CEP}`); } });
  assert.deepEqual(await pedir(doBanco), [200, { opcoes: [OPCAO] }]);
  await doBanco.correrDepois();
  const semDepois = mundo({ depois: () => { throw new Error("fora de um pedido"); } });
  assert.deepEqual(await pedir(semDepois), [200, { opcoes: [OPCAO] }]);
  assert.deepEqual(linhas, [`[frete] loja=${A} não guardou o motivo`, `[frete] loja=${A} não guardou o motivo`]);
});

test("teto da loja ou de todas: uma linha por minuto, sem CEP; o de IP não escreve", async (t) => {
  const linhas: string[] = [];
  t.mock.method(console, "log", (...a: unknown[]) => { linhas.push(a.join(" ")); });
  for (const qual of [`frete-chamada:${A}`, "frete-chamada:todas"]) {
    linhas.length = 0;
    const m = recusando({ limitar: async (id) => id === qual });
    await m.vez();
    await m.vez();
    assert.deepEqual(linhas, [`[frete] loja=${A} resultado=teto opcoes=0 ms=0`], qual);
    m.passar(61_000);
    await m.vez();
    assert.equal(linhas.length, 2);
  }
  linhas.length = 0;
  await recusando({ limitar: async (id) => id.startsWith("frete-chamada-ip:") }).vez();
  assert.deepEqual(linhas, []);
});

test("uma linha de log por consulta de verdade; CEP e pedido só vão à Yampi", async (t) => {
  const linhas: string[] = [];
  for (const nivel of ["log", "warn", "error"] as const) t.mock.method(console, nivel, (...a: unknown[]) => { linhas.push(a.map(String).join(" ")); });
  const vistos: string[] = [];
  const respostas: string[] = [];
  const casos: Array<Partial<DepsDoFrete>> = [
    {},
    { cotar: async () => [] },
    { cotar: async () => { throw new YampiErro(422, `CEP ${CEP} pedido ${PEDIDO}`); } },
    { cotar: async () => { throw new YampiErro(NAO_ENTENDIDA, `CEP ${CEP}`); } },
    { cotar: async () => { throw new YampiErro(429, `CEP ${CEP}`); } },
    { cotar: async () => { throw new YampiErro(0, `CEP ${CEP}`); } },
    { cotar: async () => { throw new Error(`CEP ${CEP} pedido ${PEDIDO}`); } },
    { itens: async () => { throw new Error(`linha ${CEP} ${PEDIDO}`); } },
  ];
  for (const caso of casos) {
    const m = mundo(caso);
    const res = await receberFrete(pedido(), m.deps);
    respostas.push(await res.text());
    await m.correrDepois();
    vistos.push(...m.tetos, ...m.memoria.cache.keys(), ...m.memoria.pausas.keys(), ...m.motivos.map(([, , motivo]) => String(motivo)));
  }
  const tudo = JSON.stringify([linhas, respostas, vistos]);
  assert.equal(tudo.includes(CEP), false);
  assert.equal(tudo.includes(String(PEDIDO)), false);
  const deFrete = linhas.filter((l) => l.startsWith("[frete] loja="));
  assert.deepEqual(deFrete.map((l) => l.replace(/ms=\d+$/, "ms=T")), [
    `[frete] loja=${A} resultado=ok opcoes=1 ms=T`,
    `[frete] loja=${A} resultado=sem_opcao opcoes=0 ms=T`,
    `[frete] loja=${A} resultado=recusou_422 opcoes=0 ms=T`,
    `[frete] loja=${A} resultado=outro_formato opcoes=0 ms=T`,
    `[frete] loja=${A} resultado=limite opcoes=0 ms=T`,
    `[frete] loja=${A} resultado=demora opcoes=0 ms=T`,
    `[frete] loja=${A} resultado=erro opcoes=0 ms=T`,
  ]);
  assert.ok(/^(\{"opcoes":\[\]\}|\{"error":"indisponivel"\})$/.test(respostas.at(-1) ?? ""));
});

test("no domínio de links a rota responde e a loja é a dona do host", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const host = "links.loja-a.com.br";
  const m = mundo();
  const res = await receberFrete(pedido({ pagina: `https://${host}/s/loja` }, { host }), m.deps);
  assert.deepEqual([res.status, await res.json()], [200, { opcoes: [OPCAO] }]);
  assert.deepEqual(m.lidas, [`${A}:101`]);
});

const RETIRADA = { nome: "Retirar na loja", prazo: "Pronto em 1 dia útil" };
const NA_SAIDA = { nome: RETIRADA.nome, preco: 0, prazo: RETIRADA.prazo, retirada: true };
const comRetirada = (o: Partial<DepsDoFrete> = {}, retirada: object = RETIRADA) =>
  mundo({ ajustes: async (t) => ({ endereco: t === A ? "loja-a" : "loja-b", marca: { retirada }, rastreio: { pixel: null, ga4: null } }), ...o });

test("loja sem retirada: a resposta é a de sempre, byte a byte", async (t) => {
  t.mock.method(console, "log", () => undefined);
  for (const retirada of [null, {}, { nome: "", prazo: "amanhã" }]) {
    const m = comRetirada({}, retirada as object);
    assert.equal(await (await receberFrete(pedido(), m.deps)).text(), '{"opcoes":[{"nome":"PAC","preco":23.5,"prazo":"7 dias"}]}');
    const sem = comRetirada({ conexao: async () => null }, retirada as object);
    assert.equal(await (await receberFrete(pedido(), sem.deps)).text(), '{"opcoes":[]}');
    assert.deepEqual(sem.lidas, []);
  }
});

test("retirada: entra no fim, com preço zero, e não fica no que se guarda", async (t) => {
  t.mock.method(console, "log", () => undefined);
  let retirada: object = RETIRADA;
  const m = mundo({ ajustes: async () => ({ endereco: "loja-a", marca: { retirada }, rastreio: { pixel: null, ga4: null } }) });
  assert.deepEqual(await pedir(m), [200, { opcoes: [OPCAO, NA_SAIDA] }]);
  retirada = { nome: "Balcão", prazo: "" };
  assert.deepEqual(await pedir(m), [200, { opcoes: [OPCAO, { nome: "Balcão", preco: 0, prazo: null, retirada: true }] }]);
  assert.equal(m.cotacoes.length, 1);
});

test("retirada: vale mesmo sem cotação", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const so = [200, { opcoes: [NA_SAIDA] }] as const;
  const semCotacao: Partial<DepsDoFrete>[] = [
    { conexao: async () => null },
    { pedidoDeReferencia: async () => null },
    { cotar: async () => [] },
    { cotar: async () => { throw new YampiErro(422, "x"); } },
    { limitar: async (id) => id.startsWith("frete-chamada") },
  ];
  for (const o of semCotacao) assert.deepEqual(await pedir(comRetirada(o)), so);
  const pausada = comRetirada({ cotar: async () => { throw new YampiErro(429, "x"); } });
  await pedir(pausada);
  assert.deepEqual(await pedir(pausada, { cep: "20040002" }), so);
});

test("retirada: não entra quando os itens não dão para comprar nem com dois pagamentos", async () => {
  for (const itens of [["999"], ["103"], ["105"], ["101", "104"], ["101", "103"]]) {
    assert.deepEqual(await pedir(comRetirada(), { itens: itens.map((sku) => ({ sku, quantidade: 1 })) }), VAZIO, itens.join());
  }
});

test("retirada que a própria Yampi devolve: uma só, com o texto da loja; sem ele, a da Yampi, marcada e no fim", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const dela = { nome: "RETIRADA NA LOJA", preco: 0, prazo: "1 dia" };
  const paga = { nome: "Retire na agência", preco: 5, prazo: null };
  const m = comRetirada({ cotar: async () => [dela, OPCAO, paga] });
  assert.deepEqual(await pedir(m), [200, { opcoes: [OPCAO, paga, NA_SAIDA] }]);
  const sem = mundo({ cotar: async () => [dela, OPCAO] });
  assert.deepEqual(await pedir(sem), [200, { opcoes: [OPCAO, { ...dela, retirada: true }] }]);
});
