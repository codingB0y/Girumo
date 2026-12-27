/** Quantas pessoas viram o produto: a loja sai do endereço, o piso esconde o movimento pequeno e falha vira zero. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { lerVitrine } from "@/lib/stores/store-products";
import type { ProdutoNaPagina } from "../tipos";
import { criarMemoriaDosVistos, verQuemViu, type DepsDosVistos } from "./rota";

const LOJA = "5a7e0000-0000-4000-8000-000000000001";
const sku = (id: string, nome: string): ProdutoNaPagina => ({
  sku: id, produto: "p1", nome, slug: "kit", preco: 10, precoPromocional: null, temEstoque: true, fotos: [], categoria: null, vitrine: lerVitrine({}),
});

type Fakes = Partial<{
  ligada: boolean; modelo: string; conteudo: Record<string, string>; lido: { skus: ProdutoNaPagina[]; saiuDoCatalogo: boolean } | null; numeros: { agora: number; hoje: number };
  limite: (chave: string) => boolean; falha: boolean;
}>;

function deps(f: Fakes = {}) {
  const chamadas: { loja: string; chaves: readonly string[] }[] = [];
  const chavesDeLimite: string[] = [];
  let relogio = 1_000_000;
  const d = {
    comBanco: () => true,
    lojaDoEndereco: async (e: string) => (e === "loja-a" ? LOJA : null),
    donoDoHost: async () => null,
    ajustes: async () => ({ endereco: "loja-a", marca: {} }),
    mapa: async () => ({ paginas: { "/produto": "no_ar" }, redirecionamentos: {} }),
    pagina: async () => ({ modelo: f.modelo ?? "produto", publicada: { conteudo: f.conteudo ?? { status_agora: "{n} agora", status_hoje: "{n} hoje" } } }),
    modelo: (id: string) => ({ modelo: { id, filhos: "produto" } }),
    limitar: async (chave: string) => (chavesDeLimite.push(chave), f.limite?.(chave) ?? false),
    ligada: async () => f.ligada ?? true,
    produtoPorSlug: async (_t: string, slug: string) =>
      f.lido !== undefined ? f.lido : slug === "kit" ? { skus: [sku("101", "Kit Exemplo P"), sku("102", "Kit Exemplo M")], saiuDoCatalogo: false } : null,
    contar: async (loja: string, chaves: readonly string[]) => {
      chamadas.push({ loja, chaves });
      if (f.falha) throw new Error("banco fora");
      return f.numeros ?? { agora: 5, hoje: 12 };
    },
    memoria: criarMemoriaDosVistos(),
    agora: () => relogio,
  } as unknown as DepsDosVistos;
  return { d, chamadas, chavesDeLimite, passar: (ms: number) => (relogio += ms) };
}

const pedir = (d: DepsDosVistos, pagina = "https://www.girumo.com.br/s/loja-a/produto/kit", cabecalhos: Record<string, string> = {}) =>
  verQuemViu(new Request(`https://www.girumo.com.br/api/p/site/vistos?pagina=${encodeURIComponent(pagina)}`, {
    headers: { host: "www.girumo.com.br", ...cabecalhos },
  }), d);
const ZEROS = { agora: 0, hoje: 0 };

test("conta pelo SKU e pelo nome que a etiqueta grava, na loja do endereço", async () => {
  const { d, chamadas } = deps();
  const r = await pedir(d);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { agora: 5, hoje: 12 });
  assert.equal(r.headers.get("cache-control"), "private, max-age=60");
  // Com mais de um tamanho a página não tem um SKU só: a etiqueta grava o nome do dado estruturado.
  assert.deepEqual(chamadas, [{ loja: LOJA, chaves: ["101", "102", "Kit Exemplo"] }]);
});

test("abaixo do piso sai como zero: 3 na meia hora, 10 no dia", async () => {
  for (const [numeros, esperado] of [
    [{ agora: 2, hoje: 9 }, ZEROS],
    [{ agora: 3, hoje: 9 }, { agora: 3, hoje: 0 }],
    [{ agora: 2, hoje: 10 }, { agora: 0, hoje: 10 }],
  ] as const) {
    assert.deepEqual(await (await pedir(deps({ numeros }).d)).json(), esperado);
  }
});

test("só sai o número da frase que a loja escreveu, e a mudança vale na hora", async () => {
  const conteudo: Record<string, string> = { status_hoje: "{n} hoje" };
  const { d } = deps({ conteudo });
  assert.deepEqual(await (await pedir(d)).json(), { agora: 0, hoje: 12 });
  conteudo.status_agora = "{n} agora";
  delete conteudo.status_hoje;
  assert.deepEqual(await (await pedir(d)).json(), { agora: 5, hoje: 0 });
});

test("guarda 60 s por produto, sem novo pedido ao banco", async () => {
  const { d, chamadas, passar } = deps();
  await pedir(d);
  passar(59_000);
  await pedir(d);
  assert.equal(chamadas.length, 1);
  passar(2_000);
  await pedir(d);
  assert.equal(chamadas.length, 2);
});

test("qualquer recusa ou falha responde zeros, sem contar", async () => {
  const casos: [string, Fakes, string?, Record<string, string>?][] = [
    ["jornada desligada", { ligada: false }],
    ["outro modelo naquele endereço", { modelo: "loja" }],
    ["a loja não escreveu nenhuma das frases", { conteudo: { status_agora: "", status_hoje: "  " } }],
    ["produto escondido ou inexistente", { lido: null }],
    ["produto fora do catálogo", { lido: { skus: [sku("101", "Kit")], saiuDoCatalogo: true } }],
    ["limite por IP", { limite: (c) => c.startsWith("vistos-ip") }],
    ["limite da loja", { limite: (c) => c.startsWith("vistos:") }],
    ["página de cima, sem produto", {}, "https://www.girumo.com.br/s/loja-a/produto"],
    ["loja inexistente", {}, "https://www.girumo.com.br/s/loja-b/produto/kit"],
    ["outro host no parâmetro", {}, "https://outro.example/s/loja-a/produto/kit"],
    ["pedido de outro site", {}, undefined, { "sec-fetch-site": "cross-site" }],
  ];
  for (const [nome, fakes, pagina, cabecalhos] of casos) {
    const { d, chamadas } = deps(fakes);
    const r = await pedir(d, pagina, cabecalhos);
    assert.equal(r.status, 200, nome);
    assert.deepEqual(await r.json(), ZEROS, nome);
    assert.match(r.headers.get("cache-control")!, /^(no-store|private, max-age=60)$/, nome);
    assert.equal(chamadas.length, 0, nome);
  }
  const quebrado = deps({ falha: true });
  assert.deepEqual(await (await pedir(quebrado.d)).json(), ZEROS);
});

test("o limite da loja só é gasto quando vai ao banco", async () => {
  const { d, chavesDeLimite } = deps();
  await pedir(d);
  await pedir(d);
  assert.equal(chavesDeLimite.filter((c) => c === `vistos:${LOJA}`).length, 1);
});

test("o limite por IP é de cada endereço, sem a porta", async () => {
  const { d, chavesDeLimite } = deps();
  for (const host of ["loja-a.com.br", "loja-a.com.br:8443", "outra.com.br"]) await pedir(d, undefined, { host });
  const [um, comPorta, outro] = chavesDeLimite;
  assert.match(um, /^vistos-ip:loja-a\.com\.br:/);
  assert.equal(comPorta, um);
  assert.notEqual(outro, um);
});

test("no endereço mantido conta o produto que ele abre", async () => {
  const { d, chamadas } = deps();
  d.mapa = async () => ({ paginas: { "/produto": "no_ar" }, redirecionamentos: {}, modelos: { "/produto": "produto" }, mantidos: { "/comprar/kit-exemplo": "/produto/kit" } });
  assert.deepEqual(await (await pedir(d, "https://www.girumo.com.br/s/loja-a/comprar/kit-exemplo")).json(), { agora: 5, hoje: 12 });
  assert.deepEqual(chamadas[0].chaves, ["101", "102", "Kit Exemplo"]);
  assert.deepEqual(await (await pedir(d, "https://www.girumo.com.br/s/loja-a/comprar/outro")).json(), ZEROS);
});
