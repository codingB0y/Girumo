import assert from "node:assert/strict";
import { test } from "node:test";

import type { ItemDoCarrinho } from "@/lib/stores/store-products";
import { YampiErro } from "@/lib/yampi/api";
import type { PedidoDeFrete } from "@/lib/yampi/frete";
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
  const memoria = criarMemoria();
  const deps: DepsDoFrete = {
    comBanco: () => true,
    lojaDoEndereco: async (e) => ({ "loja-a": A, "loja-b": B })[e] ?? null,
    donoDoHost: async (h) => (h === "links.loja-a.com.br" ? A : null),
    ajustes: async (t) => ({ endereco: t === A ? "loja-a" : "loja-b", marca: {}, rastreio: { pixel: null, ga4: null } }),
    pagina: async (_t, c) => ({ id: "p", modelo: c === "/vip" ? "grupo-vip" : "loja", publicada: { conteudo: {}, escondidas: [], versaoDoModelo: 1 }, busca: {}, grupos: {} }),
    mapa: async () => ({ paginas: { "/loja": "no_ar", "/vip": "no_ar" }, redirecionamentos: {} }),
    modelo: (id) => (id === "grupo-vip" ? { modelo: modeloGrupoVip } : { modelo: modeloDeTeste }),
    limitar: async (id) => { tetos.push(id); return false; },
    // O corpo nunca escolhe a loja da leitura.
    itens: async (t, skus) => { lidas.push(`${t}:${skus.join()}`); return TABELA[t].filter((i) => skus.includes(i.sku)); },
    conexao: async (t) => ({ tenantId: t, alias: `alias-${t}`, status: "ativa" }) as ConexaoYampi,
    pedidoDeReferencia: async () => PEDIDO,
    cotar: async (_c, p) => { cotacoes.push(p); return [OPCAO]; },
    memoria,
    agora: () => relogio,
    ...o,
  };
  return { deps, cotacoes, lidas, tetos, memoria, passar: (ms: number) => { relogio += ms; } };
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

test("cota com o preço, a quantidade em estoque e o pedido da tabela; sem cache no navegador", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const m = mundo();
  const res = await receberFrete(pedido({ itens: [{ sku: "101", quantidade: 9 }] }), m.deps);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual([res.status, await res.json()], [200, { opcoes: [OPCAO] }]);
  assert.deepEqual(m.cotacoes, [{ pedidoId: PEDIDO, cep: CEP, itens: [{ sku: "101", quantidade: 5, preco: 49.9 }] }]);
  assert.deepEqual(m.lidas, [`${A}:101`]);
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
  assert.ok((maximos.find(([id]) => id === `frete-chamada:${A}`)?.[1] ?? 99) <= 10);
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
    { cep: "0100100" }, { cep: "01001-000" }, { cep: "010010000" }, { cep: 1001000 }, { cep: undefined }, { itens: [] },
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

test("recusa pausa a loja por 30 minutos; 429 pausa todas pelo tempo pedido; demora e 500 não pausam", async (t) => {
  t.mock.method(console, "log", () => undefined);
  let erro: Error = new YampiErro(422, "x");
  let n = 0;
  const m = mundo({ cotar: async () => { n++; throw erro; }, itens: async (_t, skus) => skus.map((s) => item(s)) });
  const ceps = ["01001000", "20040002", "30110000", "40010000", "50010000", "60010000", "70010000"];
  let i = 0;
  const vez = async (loja = "loja-a") => assert.deepEqual(await pedir(m, { cep: ceps[i++ % ceps.length], pagina: `https://${HOST}/s/${loja}/loja` }), VAZIO);
  for (const status of [0, 500, 502]) {
    erro = new YampiErro(status, "x");
    await vez();
  }
  assert.equal(n, 3);
  for (const status of [401, 404, 422]) {
    erro = new YampiErro(status, "x");
    m.passar(31 * 60_000);
    const antes: number = n;
    await vez();
    await vez();
    assert.equal(n, antes + 1, String(status));
    await vez("loja-b");
    assert.equal(n, antes + 2, "a pausa é só da loja recusada");
  }
  m.passar(31 * 60_000);
  erro = new YampiErro(429, "x", 120_000);
  const antes: number = n;
  await vez();
  await vez("loja-b");
  assert.equal(n, antes + 1);
  m.passar(121_000);
  await vez("loja-b");
  assert.equal(n, antes + 2);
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
    { cotar: async () => { throw new YampiErro(429, `CEP ${CEP}`); } },
    { cotar: async () => { throw new YampiErro(0, `CEP ${CEP}`); } },
    { cotar: async () => { throw new Error(`CEP ${CEP} pedido ${PEDIDO}`); } },
    { itens: async () => { throw new Error(`linha ${CEP} ${PEDIDO}`); } },
  ];
  for (const caso of casos) {
    const m = mundo(caso);
    const res = await receberFrete(pedido(), m.deps);
    respostas.push(await res.text());
    vistos.push(...m.tetos, ...m.memoria.cache.keys(), ...m.memoria.pausas.keys());
  }
  const tudo = JSON.stringify([linhas, respostas, vistos]);
  assert.equal(tudo.includes(CEP), false);
  assert.equal(tudo.includes(String(PEDIDO)), false);
  const deFrete = linhas.filter((l) => l.startsWith("[frete] loja="));
  assert.deepEqual(deFrete.map((l) => l.replace(/ms=\d+$/, "ms=T")), [
    `[frete] loja=${A} resultado=ok opcoes=1 ms=T`,
    `[frete] loja=${A} resultado=sem_opcao opcoes=0 ms=T`,
    `[frete] loja=${A} resultado=recusou_422 opcoes=0 ms=T`,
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
