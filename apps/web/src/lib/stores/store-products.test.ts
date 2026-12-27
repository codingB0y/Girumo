import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import type { LinhaDeProduto } from "@/lib/yampi/produtos";

import {
  gravarProdutos, listarItensDoCarrinho, listarParecidos, listarProdutosDaPagina, listarProdutosDoPainel,
  lerProdutoPorSlug, lerProdutosParaAVersao, lerVitrine, listarCatalogo, listarProdutosParaABusca, salvarVitrine, situacaoDosSlugs,
} from "./store-products";
import { pegarTravaDosProdutos, gravarAndamentoDosProdutos } from "./store-product-sync";

/** O cliente real do Supabase contra um PostgREST de mentira (molde de yampi-conexoes.test.ts). */
type Pedido = { metodo: string; url: URL; corpo: unknown };
const pedidos: Pedido[] = [];
let respostas: unknown[] = [];

const postgrest = createServer((req, res) => {
  let bruto = "";
  req.on("data", (p: Buffer) => { bruto += p.toString("utf8"); });
  req.on("end", () => {
    pedidos.push({ metodo: req.method ?? "", url: new URL(req.url ?? "/", "http://x"), corpo: bruto ? JSON.parse(bruto) : null });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(respostas.shift() ?? []));
  });
});
before(async () => {
  await new Promise<void>((ok) => postgrest.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => { postgrest.close(); });
const preparar = (...lista: unknown[]) => { pedidos.length = 0; respostas = lista; };

const CUSTO = 41.37;
const linha = (extra: object = {}) => ({
  sku_id: 101, product_id: 11, name: "Conjunto Exemplo - P", slug: "conjunto-exemplo", category: "Conjuntos",
  price: "100.00", promo_price: null, cost: CUSTO, stock: 2, images: [{ url: "https://images.yampi.me/a.jpg", alt: "Conjunto" }],
  checkout_host: "pag.exemplo.com", checkout_token: "ABC1234567", active: true, showcase: {}, synced_at: "2026-12-25T10:00:00Z",
  weight: "0.300", height: null, width: null, length: null, ...extra,
});

/** Toda leitura que vai ao navegador: filtra a loja e nunca pede o custo ao banco. */
function semCusto(resultado: unknown) {
  for (const p of pedidos) {
    assert.equal(p.url.searchParams.get("tenant_id"), "eq.loja-a", "sem filtro de loja");
    assert.doesNotMatch(p.url.searchParams.get("select") ?? "", /cost|\*/);
  }
  assert.doesNotMatch(JSON.stringify(resultado), /41\.37|cost|custo/i);
}

test("leitura por SKUs: ProdutoNaPagina, na ordem pedida, sem custo mesmo se o banco devolvesse", async () => {
  preparar([linha(), linha({ sku_id: 102, stock: null, showcase: { selo: "novo" } })]);
  const r = await listarProdutosDaPagina("loja-a", ["102", "101", "999", "abc"]);
  semCusto(r);
  assert.deepEqual(r.map((p) => p.sku), ["102", "101"]);
  assert.deepEqual(r[1], {
    sku: "101", produto: "11", nome: "Conjunto Exemplo - P", slug: "conjunto-exemplo", preco: 100, precoPromocional: null,
    temEstoque: true, estoque: 2, fotos: [{ url: "https://images.yampi.me/a.jpg", alt: "Conjunto" }], categoria: "Conjuntos",
    vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [], descricaoDasFotos: {}, tituloNaBusca: null },
  });
  assert.equal(pedidos[0].url.searchParams.get("sku_id"), "in.(102,101,999)");
});

test("escondido ou fora do catálogo não sai na leitura por SKU", async () => {
  preparar([linha({ showcase: { visivel: false } }), linha({ sku_id: 102, active: false })]);
  assert.deepEqual(await listarProdutosDaPagina("loja-a", ["101", "102"]), []);
});

test("parecidos: a categoria exata, à venda, sem o próprio, com teto e sem custo; na ordem da vitrine", async () => {
  preparar([
    linha({ sku_id: 1, name: "B" }), linha({ sku_id: 2, name: "A" }), linha({ sku_id: 3, showcase: { ordem: 1 } }),
    linha({ sku_id: 4, showcase: { visivel: false } }),
  ]);
  const r = await listarParecidos("loja-a", "Conjuntos, Kits", "conjunto-exemplo");
  semCusto(r);
  assert.deepEqual(r.map((p) => p.sku), ["3", "2", "1"]);
  assert.equal(pedidos.length, 1, "uma leitura só, sem paginar o catálogo");
  const q = pedidos[0].url.searchParams;
  assert.deepEqual(
    ["tenant_id", "active", "category", "slug", "or", "order", "limit"].map((k) => q.get(k)),
    ["eq.loja-a", "eq.true", "eq.Conjuntos, Kits", "neq.conjunto-exemplo", "(stock.is.null,stock.gt.0)", "sku_id.asc", "300"],
  );
});

test("produto pelo slug: as variações; o que saiu do catálogo vem sem estoque; escondido é null", async () => {
  preparar([linha(), linha({ sku_id: 102, active: false })]);
  const vivo = await lerProdutoPorSlug("loja-a", "conjunto-exemplo");
  semCusto(vivo);
  assert.deepEqual([vivo!.saiuDoCatalogo, vivo!.skus.map((s) => s.sku)], [false, ["101"]]);
  assert.equal(pedidos[0].url.searchParams.get("slug"), "eq.conjunto-exemplo");
  preparar([linha({ active: false })]);
  const fora = await lerProdutoPorSlug("loja-a", "conjunto-exemplo");
  assert.deepEqual([fora!.saiuDoCatalogo, fora!.skus[0].temEstoque], [true, false]);
  preparar([linha({ showcase: { visivel: false } })]);
  assert.equal(await lerProdutoPorSlug("loja-a", "conjunto-exemplo"), null);
  preparar([]);
  assert.equal(await lerProdutoPorSlug("loja-a", "../x"), null);
});

test("vitrine torta no banco: só o campo ruim cai no padrão, e o escondido continua escondido", async () => {
  const padrao = lerVitrine({});
  assert.deepEqual(
    lerVitrine({ visivel: false, ordem: 3, nome: "Lua", selo: "x".repeat(41), fotos: ["a b"], campoDeOutraVersao: 1 }),
    { ...padrao, visivel: false, ordem: 3, nome: "Lua" },
  );
  for (const descricaoDasFotos of [{ "a b": "x" }, { a: "x".repeat(501) }, { a: 1 }, ["x"]]) {
    assert.deepEqual(lerVitrine({ nome: "Lua", descricaoDasFotos }), { ...padrao, nome: "Lua" });
  }
  assert.deepEqual([lerVitrine("x"), lerVitrine([]), lerVitrine(null)], [padrao, padrao, padrao]);
  preparar([linha({ showcase: { visivel: false, campoDeOutraVersao: 1 } })]);
  assert.equal(await lerProdutoPorSlug("loja-a", "conjunto-exemplo"), null);
});

test("itens do carrinho: preço, estoque, link e medidas da tabela, sem custo", async () => {
  preparar([linha(), linha({ sku_id: 102, active: false })]);
  const r = await listarItensDoCarrinho("loja-a", ["101", "102"]);
  semCusto(r);
  assert.deepEqual(r, [{
    sku: "101", nome: "Conjunto Exemplo - P", foto: "https://images.yampi.me/a.jpg", preco: 100, precoPromocional: null, estoque: 2, checkoutHost: "pag.exemplo.com", checkoutToken: "ABC1234567",
    peso: 0.3, altura: null, largura: null, comprimento: null,
  }]);
});

test("painel: o custo só é pedido ao banco, e devolvido, para quem pode ver", async () => {
  preparar([linha()]);
  const sem = await listarProdutosDoPainel("loja-a", { verCusto: false });
  semCusto(sem);
  assert.ok(!("custo" in sem[0]));
  preparar([linha()]);
  const com = await listarProdutosDoPainel("loja-a", { verCusto: true });
  assert.equal(com[0].custo, CUSTO);
  assert.match(pedidos[0].url.searchParams.get("select")!, /cost/);
});

test("vitrine: grava só a coluna showcase, da loja e do SKU", async () => {
  preparar([{ sku_id: 101 }]);
  const vitrine = lerVitrine({ selo: "novo" });
  assert.equal(await salvarVitrine("loja-a", "101", vitrine), true);
  assert.equal(pedidos[0].metodo, "PATCH");
  assert.deepEqual(pedidos[0].corpo, { showcase: vitrine });
  assert.deepEqual([pedidos[0].url.searchParams.get("tenant_id"), pedidos[0].url.searchParams.get("sku_id")], ["eq.loja-a", "eq.101"]);
  preparar([]);
  assert.equal(await salvarVitrine("loja-a", "101", vitrine), false);
  assert.equal(await salvarVitrine("loja-a", "1 or 1", vitrine), false);
});

/** A linha que a atualização grava: a do banco, sem a vitrine. */
function lida(sku_id: number, product_id = 11): LinhaDeProduto {
  const { showcase, ...resto } = linha({ sku_id, product_id });
  void showcase;
  return { ...resto, tenant_id: "loja-a", price: 100, weight: 0.3 };
}
const irmao = (sku_id: number, showcase: object, extra: object = {}) => ({ sku_id, product_id: 11, active: true, showcase, ...extra });
/** SKU → a vitrine que foi no corpo; `undefined` = a coluna não foi. */
const gravadas = () =>
  new Map(pedidos.filter((p) => p.metodo === "POST").flatMap((p) => (p.corpo as { sku_id: number; showcase?: unknown }[]).map((l) => [l.sku_id, l.showcase])));

test("atualização: tamanho novo nasce com a vitrine dos irmãos; o que já existe não tem a dele tocada", async () => {
  const arrumada = lerVitrine({ resumo: "Malha macia", selo: "Novo", ordem: 20, visivel: false, noKit: ["1 blusa"] });
  preparar([irmao(101, arrumada)]);
  await gravarProdutos("loja-a", [lida(101), lida(102), lida(201, 12)]);
  const leitura = pedidos[0].url.searchParams;
  assert.deepEqual([leitura.get("tenant_id"), leitura.get("product_id")], ["eq.loja-a", "in.(11,12)"]);
  assert.deepEqual(gravadas(), new Map<number, unknown>([[101, undefined], [201, undefined], [102, arrumada]]));
  for (const p of pedidos.slice(1)) assert.equal(p.url.searchParams.get("on_conflict"), "tenant_id,sku_id");
});

test("atualização: só some o tamanho novo se todos os irmãos à venda estão escondidos", async () => {
  const visivel = async (...irmaos: object[]) => {
    preparar(irmaos);
    await gravarProdutos("loja-a", [lida(109)]);
    return (gravadas().get(109) as { visivel: boolean } | undefined)?.visivel ?? "padrão";
  };
  assert.equal(await visivel(irmao(101, { visivel: false }), irmao(102, { visivel: false })), false);
  assert.equal(await visivel(irmao(101, { visivel: false }), irmao(102, {})), "padrão");
  assert.equal(await visivel(irmao(101, { visivel: false }), irmao(102, {}, { active: false })), false);
  assert.equal(await visivel(irmao(101, { visivel: false }, { active: false })), false);
});

test("atualização: os textos vêm do irmão preenchido e a ordem de quem tem", async () => {
  preparar([irmao(101, {}), irmao(102, { selo: "Novo" }), irmao(103, { ordem: 30 })]);
  await gravarProdutos("loja-a", [lida(109)]);
  assert.deepEqual(gravadas().get(109), lerVitrine({ selo: "Novo", ordem: 30 }));
});

test("atualização: produto novo, ou irmãos sem nada escrito, uma gravação só e sem a coluna", async () => {
  for (const irmaos of [[], [irmao(101, {})]]) {
    preparar(irmaos);
    await gravarProdutos("loja-a", [lida(101), lida(102)]);
    assert.deepEqual(pedidos.map((p) => p.metodo), ["GET", "POST"]);
    assert.deepEqual(gravadas(), new Map([[101, undefined], [102, undefined]]));
  }
});

test("trava: um UPDATE condicional na própria loja; sem linha de volta, está ocupada", async () => {
  preparar([], []);
  assert.equal(await pegarTravaDosProdutos("loja-a", 120_000, Date.parse("2026-12-25T10:00:00Z")), null);
  const update = pedidos[1];
  assert.equal(update.metodo, "PATCH");
  assert.equal(update.url.searchParams.get("tenant_id"), "eq.loja-a");
  assert.deepEqual(update.url.searchParams.getAll("or"), [
    "(locked_until.is.null,locked_until.lt.2026-12-25T10:00:00.000Z)",
    "(started_at.is.null,started_at.lt.2026-12-25T09:58:00.000Z)",
  ]);
});

test("andamento só com a trava na mão", async () => {
  preparar([]);
  assert.equal(await gravarAndamentoDosProdutos("loja-a", "tok", { nextPage: 2 }), false);
  assert.equal(pedidos[0].url.searchParams.get("lock_token"), "eq.tok");
  assert.deepEqual(pedidos[0].corpo, { next_page: 2 });
});

test("catálogo inteiro: só os visíveis à venda, e o slug de toda categoria que já existiu, sem custo", async () => {
  preparar([
    linha({ sku_id: 1 }), linha({ sku_id: 2, category: "Bebê", active: false }), linha({ sku_id: 3, category: "Meninos/Meninas", showcase: { visivel: false } }),
    linha({ sku_id: 4, category: null, active: false }),
  ]);
  const r = await listarCatalogo("loja-a");
  semCusto(r);
  assert.deepEqual(r.produtos.map((p) => p.sku), ["1"]);
  assert.deepEqual(r.categorias.sort(), ["bebe", "conjuntos", "meninos-meninas", "outros"]);
  assert.equal(pedidos[0].url.searchParams.get("active"), null);
});

test("para a versão das páginas: todos, com o link de pagamento, sempre na mesma ordem; o estoque só até onde aparece", async () => {
  preparar([linha({ stock: 40 }), linha({ sku_id: 102, stock: 16 }), linha({ sku_id: 103, stock: 15 }), linha({ sku_id: 104, stock: 0, active: false }), linha({ sku_id: 105, stock: null })]);
  const r = (await lerProdutosParaAVersao("loja-a")) as { stock: number | null }[];
  assert.deepEqual(r.map((p) => p.stock), [16, 16, 15, 0, null]);
  const { searchParams: q } = pedidos[0].url;
  assert.deepEqual([q.get("tenant_id"), q.get("order"), q.get("active")], ["eq.loja-a", "sku_id.asc", null]);
  const colunas = q.get("select")!.split(",");
  for (const c of ["price", "promo_price", "images", "showcase", "checkout_host", "checkout_token"]) assert.ok(colunas.includes(c), c);
  // O custo é segredo, e a hora da leitura muda a cada uma sem nada ter mudado.
  for (const c of ["cost", "synced_at", "*"]) assert.ok(!colunas.includes(c), c);
});

test("para o sitemap: um por produto à venda, com a leitura mais recente, só da loja", async () => {
  preparar([
    linha({ sku_id: 1, synced_at: "2026-12-20T10:00:00Z" }), linha({ sku_id: 2, synced_at: "2026-12-22T10:00:00Z" }),
    linha({ sku_id: 3, product_id: 12, slug: "esgotado", stock: 0 }),
    linha({ sku_id: 4, product_id: 13, slug: "escondido", showcase: { visivel: false } }),
    linha({ sku_id: 5, product_id: 14, slug: "outro", stock: null }),
  ]);
  const r = await listarProdutosParaABusca("loja-a");
  semCusto(r);
  assert.deepEqual(r, [{ slug: "conjunto-exemplo", atualizadoEm: "2026-12-22T10:00:00Z" }, { slug: "outro", atualizadoEm: "2026-12-25T10:00:00Z" }]);
  assert.equal(pedidos[0].url.searchParams.get("active"), "eq.true");
  assert.equal(pedidos[0].url.searchParams.get("order"), "sku_id.asc");
});

test("situação por slug, para os avisos de botão: só da loja, e slug torto nem vai ao banco", async () => {
  preparar([linha({ active: false }), linha({ sku_id: 102, showcase: { visivel: false } })]);
  const r = await situacaoDosSlugs("loja-a", ["conjunto-exemplo", "Torto!", "conjunto-exemplo"]);
  semCusto(r);
  assert.deepEqual(r.get("conjunto-exemplo"), { nome: "Conjunto Exemplo - P", aparece: false, noCatalogo: true });
  assert.equal(pedidos[0].url.searchParams.get("slug"), "in.(conjunto-exemplo)");
  preparar();
  assert.equal((await situacaoDosSlugs("loja-a", [])).size, 0);
  assert.equal(pedidos.length, 0);
});

const FOTO = "dGVuYW50L2ZvdG8uanBn";

test("fotos próprias entram no lugar das da Yampi na página; a tela Produtos recebe as da Yampi", async () => {
  preparar([linha({ showcase: { fotos: [FOTO] } })]);
  assert.deepEqual((await listarProdutosDaPagina("loja-a", ["101"]))[0].fotos, [{ url: `/api/p/media/${FOTO}`, alt: "" }]);
  preparar([linha({ showcase: { fotos: [FOTO] } })]);
  assert.equal((await listarProdutosDoPainel("loja-a", { verCusto: false }))[0].fotos[0].url, "https://images.yampi.me/a.jpg");
});

test("a descrição da foto vai no `alt`, só na foto dela; em branco não é guardada", async () => {
  const OUTRA = "dGVuYW50L291dHJhLmpwZw";
  const showcase = { fotos: [OUTRA, FOTO], descricaoDasFotos: { [FOTO]: "  Vestido azul, de frente ", [OUTRA]: " " } };
  preparar([linha({ showcase })]);
  assert.deepEqual((await listarProdutosDaPagina("loja-a", ["101"]))[0].fotos.map((f) => f.alt), ["", "Vestido azul, de frente"]);
  assert.deepEqual(lerVitrine(showcase).descricaoDasFotos, { [FOTO]: "Vestido azul, de frente" });
});

test("sacola: nome próprio com a variação ao lado só quando o produto tem mais de uma; foto própria", async () => {
  const showcase = { nome: "Lua", fotos: [FOTO] };
  const irmaos = [{ sku_id: 101, product_id: 11, name: "Conjunto Exemplo - P" }, { sku_id: 102, product_id: 11, name: "Conjunto Exemplo - M" }];
  preparar([linha({ showcase })], irmaos);
  const [item] = await listarItensDoCarrinho("loja-a", ["101"]);
  assert.equal(item.nome, "Lua · P");
  assert.equal(item.foto, `/api/p/media/${FOTO}`);
  semCusto(item);
  preparar([linha({ showcase })], irmaos.slice(0, 1));
  assert.equal((await listarItensDoCarrinho("loja-a", ["101"]))[0].nome, "Lua");
  // Sem nome próprio não há leitura a mais.
  preparar([linha()]);
  assert.equal((await listarItensDoCarrinho("loja-a", ["101"]))[0].nome, "Conjunto Exemplo - P");
  assert.equal(pedidos.length, 1);
});

test("atualização: tamanho novo herda o nome próprio e as fotos dos irmãos", async () => {
  preparar([irmao(101, { nome: "Lua", fotos: [FOTO] })]);
  await gravarProdutos("loja-a", [lida(102)]);
  assert.deepEqual(gravadas().get(102), lerVitrine({ nome: "Lua", fotos: [FOTO] }));
});

test("produto pelo endereço: foto própria de uma variação vale para as outras", async () => {
  preparar([linha({ showcase: { fotos: [FOTO] } }), linha({ sku_id: 102 })]);
  const achado = await lerProdutoPorSlug("loja-a", "conjunto-exemplo");
  assert.deepEqual(achado!.skus.map((s) => s.fotos[0].url), [`/api/p/media/${FOTO}`, `/api/p/media/${FOTO}`]);
});
