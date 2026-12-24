import assert from "node:assert/strict";
import { test } from "node:test";

import { YampiErro } from "./cliente";
import {
  atualizarProdutosDaLoja, baixarEstoqueDaLoja, executarCronProdutos,
  type DepsDeProdutos, type EstadoDaAtualizacao, type LinhaDeProduto,
} from "./produtos";
import type { ConexaoYampi } from "./tipos";

const sku = (id: number, extra: object = {}) => ({ id, title: `Conjunto Exemplo ${id}`, price_sale: 100, quantity_managed: false, token: "ABC1234567", purchase_url: "https://pag.exemplo.com/r/ABC1234567", ...extra });
const produto = (id: number, name = "Conjunto Exemplo", skus = [sku(id * 10)]) => ({ id, name, skus: { data: skus } });
const pagina = (data: unknown[], total = 1) => ({ data, meta: { pagination: { total_pages: total } } });

type Fake = DepsDeProdutos & {
  produtos: Map<number, LinhaDeProduto & { active: boolean }>;
  estado: EstadoDaAtualizacao;
  travado: boolean;
  chamadas: number[];
  relogio: number;
};

function fake(paginas: (n: number) => unknown): Fake {
  const f = {
    produtos: new Map(),
    estado: { roundStartedAt: null, nextPage: 1, lidos: 0, gravados: 0, pulados: 0, estranhos: [], startedAt: null, lastError: null, eventsAfter: null, previousRoundAt: null, alias: null },
    travado: false,
    chamadas: [] as number[],
    relogio: Date.parse("2026-12-25T10:00:00Z"),
  } as unknown as Fake;
  Object.assign(f, {
    agora: () => (f.relogio += 1),
    conexao: async () => ({ tenantId: "loja-a" }) as ConexaoYampi,
    buscarPagina: async (_c: ConexaoYampi, n: number) => {
      f.chamadas.push(n);
      return paginas(n);
    },
    pegarTrava: async () => {
      if (f.travado) return null;
      f.travado = true;
      return { token: "t", estado: { ...f.estado } };
    },
    gravarAndamento: async (_t: string, _k: string, patch: Partial<EstadoDaAtualizacao>) => (Object.assign(f.estado, patch), true),
    soltarTrava: async () => void (f.travado = false),
    slugs: async () => new Map([...f.produtos.values()].map((p) => [p.product_id, p.slug])),
    gravar: async (_t: string, linhas: LinhaDeProduto[]) => {
      for (const l of linhas) f.produtos.set(l.sku_id, { ...l });
    },
    desativarNaoVistos: async (_t: string, antesDe: string) => {
      for (const p of f.produtos.values()) if (p.synced_at < antesDe) p.active = false;
    },
    avisosDePedido: async () => [],
    baixarEstoque: async () => {},
    andarCursorDosAvisos: async (_t: string, ate: string) => void (f.estado.eventsAfter = ate),
  } satisfies DepsDeProdutos);
  return f;
}
const rodar = (f: Fake, o?: Parameters<typeof atualizarProdutosDaLoja>[2]) => atualizarProdutosDaLoja("loja-a", f, o);
const ativos = (f: Fake) => [...f.produtos.values()].filter((p) => p.active).map((p) => p.sku_id).sort((a, b) => a - b);

test("lê todas as páginas, grava e conclui a rodada", async () => {
  const f = fake((n) => pagina([produto(n)], 3));
  const r = await rodar(f);
  assert.equal(r.resultado, "ok");
  assert.deepEqual(f.chamadas, [1, 2, 3]);
  assert.deepEqual(ativos(f), [10, 20, 30]);
  assert.equal(f.estado.roundStartedAt, null);
  assert.deepEqual([f.estado.lidos, f.estado.gravados, f.estado.pulados], [3, 3, 0]);
});

test("a linha gravada não leva showcase: a vitrine da loja sobrevive", async () => {
  const f = fake(() => pagina([produto(1)]));
  await rodar(f);
  assert.ok(!("showcase" in f.produtos.get(10)!));
});

test("teto por rodada: continua do cursor e SÓ apaga depois da leitura completa", async () => {
  let vivos = [1, 2, 3];
  const f = fake((n) => pagina([produto(vivos[n - 1])], vivos.length));
  await rodar(f);
  vivos = [1, 3];
  const primeira = await rodar(f, { maxPaginas: 1 });
  assert.equal(primeira.resultado, "parcial");
  assert.deepEqual(ativos(f), [10, 20, 30]);
  assert.equal(f.estado.nextPage, 2);
  const segunda = await rodar(f, { maxPaginas: 1 });
  assert.equal(segunda.resultado, "ok");
  // Sumiu de UMA leitura completa: ainda não apaga (a paginação pode ter deslizado).
  assert.deepEqual(ativos(f), [10, 20, 30]);
  await rodar(f);
  assert.deepEqual(ativos(f), [10, 30]);
});

test("paginação que desliza no meio da rodada não esconde produto vivo", async () => {
  let vivos = [1, 2, 3, 4];
  const f = fake((n) => pagina(vivos.slice((n - 1) * 2, n * 2).map((i) => produto(i)), 2));
  await rodar(f);
  await rodar(f, { maxPaginas: 1 });
  vivos = [2, 3, 4];
  await rodar(f);
  assert.deepEqual(ativos(f), [10, 20, 30, 40]);
});

test("catálogo que volta vazio não apaga nada e deixa o erro à vista", async () => {
  let vazio = false;
  const f = fake(() => pagina(vazio ? [] : [produto(1)]));
  await rodar(f);
  vazio = true;
  assert.equal((await rodar(f)).resultado, "erro");
  await rodar(f);
  assert.deepEqual(ativos(f), [10]);
  assert.ok(f.estado.lastError);
});

test("cursor velho recomeça da página 1", async () => {
  const f = fake((n) => pagina([produto(n)], 3));
  await rodar(f, { maxPaginas: 2 });
  f.relogio += 2 * 3_600_000;
  f.chamadas.length = 0;
  await rodar(f);
  assert.deepEqual(f.chamadas, [1, 2, 3]);
});

test("404 numa página adiante zera o cursor; 429 guarda", async () => {
  let status = 404;
  const f = fake((n) => {
    if (n > 1) throw new YampiErro(status, `Yampi: HTTP ${status}`);
    return pagina([produto(1)], 3);
  });
  await rodar(f);
  assert.deepEqual([f.estado.nextPage, f.estado.roundStartedAt], [1, null]);
  status = 429;
  await rodar(f);
  assert.equal(f.estado.nextPage, 2);
});

test("o carimbo da leitura é o de antes da chamada à Yampi", async () => {
  let respondeu = 0;
  const f = fake(() => {
    respondeu = f.relogio += 5_000;
    return pagina([produto(1)]);
  });
  await rodar(f);
  assert.ok(Date.parse(f.produtos.get(10)!.synced_at) < respondeu);
});

test("erro no meio: não apaga nada, guarda o cursor e a mensagem sem detalhe", async () => {
  let cai = false;
  const f = fake((n) => {
    if (cai && n === 2) throw new Error("segredo abc123 na mensagem");
    return pagina([produto(n)], 2);
  });
  await rodar(f);
  cai = true;
  const r = await rodar(f);
  assert.equal(r.resultado, "erro");
  assert.deepEqual(ativos(f), [10, 20]);
  assert.equal(f.estado.nextPage, 2);
  assert.doesNotMatch(String(f.estado.lastError), /abc123/);
  assert.equal(f.travado, false);
});

test("credencial vencida (401) não apaga produto", async () => {
  let vencida = false;
  const f = fake(() => {
    if (vencida) throw new YampiErro(401, "Yampi: HTTP 401 em /catalog/products");
    return pagina([produto(1)]);
  });
  await rodar(f);
  vencida = true;
  assert.equal((await rodar(f)).resultado, "erro");
  assert.deepEqual(ativos(f), [10]);
});

test("formato que não dá para ler nenhum produto não apaga a vitrine", async () => {
  let torto = false;
  const f = fake(() => pagina([torto ? produto(1, "Conjunto Exemplo", [sku(10, { price_sale: "1,00" })]) : produto(1)]));
  await rodar(f);
  torto = true;
  await rodar(f);
  await rodar(f);
  assert.deepEqual(ativos(f), [10]);
  assert.ok(f.estado.estranhos.includes("skus.price_sale"));
  assert.ok(f.estado.lastError);
});

test("duas atualizações ao mesmo tempo: a segunda não entra", async () => {
  const f = fake(() => pagina([produto(1)]));
  const [a, b] = await Promise.all([rodar(f), rodar(f)]);
  assert.deepEqual([a.resultado, b.resultado].sort(), ["ocupado", "ok"]);
  assert.deepEqual(f.chamadas, [1]);
});

test("perdeu a trava no meio: para sem apagar", async () => {
  const f = fake((n) => pagina([produto(n)], 3));
  f.gravarAndamento = async () => false;
  const r = await rodar(f);
  assert.equal(r.resultado, "ocupado");
  assert.deepEqual(f.chamadas, [1]);
});

test("sem conexão ativa não chama a Yampi", async () => {
  const f = fake(() => pagina([]));
  f.conexao = async () => null;
  assert.equal((await rodar(f)).resultado, "sem_conexao");
  assert.deepEqual(f.chamadas, []);
});

test("slug estável por loja: nome igual desempata pelo id, e renomear não muda o endereço", async () => {
  let nome = "Conjunto Exemplo";
  const f = fake(() => pagina([produto(1, nome), produto(2, "Conjunto Exemplo"), produto(3, "!!!")]));
  await rodar(f);
  assert.deepEqual([10, 20, 30].map((i) => f.produtos.get(i)!.slug), ["conjunto-exemplo", "conjunto-exemplo-2", "produto"]);
  nome = "Outro Nome";
  await rodar(f);
  assert.equal(f.produtos.get(10)!.slug, "conjunto-exemplo");
});

test("nome comprido: o endereço para na última palavra inteira, e o desempate ainda cabe no banco", async () => {
  const comprido = "Conjunto Exemplo Infantil com Bermuda que Muda de Cor 30 Peças - 2 a 10 anos";
  const f = fake(() => pagina([produto(1, "Conjunto Exemplo 2 a 10 anos Feminino - 30 Peças"), produto(2, comprido), produto(3, comprido), produto(4, "x".repeat(90))]));
  await rodar(f);
  const [curto, inteiro, repetido, semEspaco] = [10, 20, 30, 40].map((i) => f.produtos.get(i)!.slug);
  assert.equal(curto, "conjunto-exemplo-2-a-10-anos-feminino-30-pecas");
  assert.equal(inteiro, "conjunto-exemplo-infantil-com-bermuda-que-muda-de-cor-30");
  assert.equal(repetido, `${inteiro}-3`);
  assert.equal(semEspaco, "x".repeat(60));
});

test("SKU repetido na página entra uma vez só", async () => {
  const f = fake(() => pagina([produto(1, "A", [sku(10), sku(10)])]));
  const gravadas: number[] = [];
  f.gravar = async (_t, linhas) => void gravadas.push(linhas.length);
  await rodar(f);
  assert.deepEqual(gravadas, [1]);
});

const aviso = (receivedAt: string, ...itens: Array<[number, number]>) => ({
  receivedAt,
  itens: itens.map(([id, n]) => ({ sku_id: id, sku: { data: { quantity_managed: true, total_in_stock: n } } })),
});

test("baixa de estoque: uma gravação por SKU, com o aviso mais novo, e o cursor anda", async () => {
  const f = fake(() => pagina([]));
  const feitas: unknown[] = [];
  const desde: string[] = [];
  f.relogio = Date.parse("2026-12-25T09:30:00Z");
  f.avisosDePedido = async (_t, depoisDe) => (desde.push(depoisDe), [aviso("2026-12-25T09:00:00Z", [10, 3]), aviso("2026-12-25T09:05:00Z", [10, 2], [20, 0])]);
  f.baixarEstoque = async (tenant, skuId, estoque, antesDe) => void feitas.push([tenant, skuId, estoque, antesDe]);
  assert.equal(await baixarEstoqueDaLoja("loja-a", f, null), 2);
  assert.equal(f.estado.eventsAfter, "2026-12-25T09:05:00Z");
  assert.deepEqual(feitas, [["loja-a", 10, 2, "2026-12-25T09:05:00Z"], ["loja-a", 20, 0, "2026-12-25T09:05:00Z"]]);
  // Cursor parado há dias: os avisos velhos ficam com a leitura do catálogo.
  await baixarEstoqueDaLoja("loja-a", f, "2026-11-01T00:00:00Z");
  assert.ok(desde[1] >= "2026-12-25T08:30");
});

test("aviso gigante não vira milhares de gravações", async () => {
  const f = fake(() => pagina([]));
  let gravacoes = 0;
  f.avisosDePedido = async () => Array.from({ length: 10 }, (_, a) => aviso("2026-12-25T10:00:00Z", ...Array.from({ length: 1000 }, (_, i): [number, number] => [a * 1000 + i + 1, 1])));
  f.baixarEstoque = async () => void (gravacoes += 1);
  await baixarEstoqueDaLoja("loja-a", f, null);
  assert.equal(gravacoes, 500);
});

test("429 não é erro que espera uma hora: a rodada continua na volta seguinte", async () => {
  let limite = false;
  const f = fake((n) => {
    if (limite && n > 1) throw new YampiErro(429, "Yampi: HTTP 429 em /catalog/products");
    return pagina([produto(n)], 2);
  });
  limite = true;
  assert.equal((await rodar(f)).resultado, "parcial");
  assert.deepEqual([f.estado.nextPage, f.estado.lastError], [2, null]);
});

test("trocou a conta Yampi: os produtos da conta antiga saem na hora e o cursor recomeça", async () => {
  let alias = "loja-exemplo";
  const f = fake((n) => pagina([produto(alias === "loja-exemplo" ? n : n + 5)], 2));
  f.conexao = async () => ({ tenantId: "loja-a", alias }) as ConexaoYampi;
  await rodar(f);
  await rodar(f, { maxPaginas: 1 });
  alias = "outra-conta";
  f.chamadas.length = 0;
  await rodar(f);
  assert.deepEqual(f.chamadas, [1, 2]);
  assert.deepEqual(ativos(f), [60, 70]);
});

test("cron: só as lojas da lista; a atualização de hora em hora e o estoque a cada volta", async () => {
  const f = fake(() => pagina([produto(1)]));
  const hora = 3_600_000;
  const de = (ms: number) => new Date(f.relogio - ms).toISOString();
  const lojas = [
    { tenantId: "nunca", startedAt: null, roundStartedAt: null, lastError: null, eventsAfter: null },
    { tenantId: "recente", startedAt: de(10 * 60_000), roundStartedAt: null, lastError: null, eventsAfter: null },
    { tenantId: "velha", startedAt: de(hora), roundStartedAt: null, lastError: null, eventsAfter: null },
    { tenantId: "pela-metade", startedAt: de(5 * 60_000), roundStartedAt: de(5 * 60_000), lastError: null, eventsAfter: null },
    { tenantId: "com-erro", startedAt: de(5 * 60_000), roundStartedAt: de(5 * 60_000), lastError: "x", eventsAfter: null },
  ];
  const atualizadas: string[] = [];
  const estoque: string[] = [];
  f.conexao = async (t) => (atualizadas.push(t), null);
  f.avisosDePedido = async (t) => (estoque.push(t), []);
  const r = await executarCronProdutos(f, async () => lojas);
  assert.deepEqual(atualizadas, ["nunca", "velha", "pela-metade"]);
  assert.deepEqual(estoque, lojas.map((l) => l.tenantId));
  assert.equal(r.erros, 0);
});

test("cron: uma loja que falha não impede a outra", async () => {
  const f = fake(() => pagina([]));
  f.avisosDePedido = async (t) => {
    if (t === "a") throw new Error("banco");
    return [];
  };
  const loja = (tenantId: string) => ({ tenantId, startedAt: null, roundStartedAt: null, lastError: null, eventsAfter: null });
  const vistas: string[] = [];
  f.conexao = async (t) => (vistas.push(t), null);
  const r = await executarCronProdutos(f, async () => [loja("a"), loja("b")]);
  assert.equal(r.erros, 1);
  assert.deepEqual(vistas, ["a", "b"]);
});
