/** Produto esgotado que ainda vende: o botão da reposição e o carimbo do estoque, na Loja e no Produto. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { lerVitrine } from "@/lib/stores/store-products";
import { montarContexto } from "./contexto";
import { modeloLoja } from "./loja";
import { lerMarca } from "./marca";
import { modeloProduto } from "./produto";
import type { Conteudo, Modelo, ProdutoNaPagina } from "./tipos";

const NOVOS = [
  "botao_esgotado", "botao_esgotado_curto", "mensagem_esgotado", "status_esgotado", "nota_esgotado",
  "carimbo_um", "carimbo_ultimos", "carimbo_restam", "carimbo_prontos",
];
const ESCRITOS: Conteudo = {
  botao_esgotado: "Perguntar quando volta", botao_esgotado_curto: "Quando volta?", mensagem_esgotado: "Volta o {produto} ({codigo})?",
  status_esgotado: "Sem unidades agora", nota_esgotado: "A loja avisa da próxima leva de {produto}.",
  carimbo_um: "Sobrou {n}", carimbo_ultimos: "Últimas {n}", carimbo_restam: "Restam {n}", carimbo_prontos: "{n} guardadas",
  esgotado: "Acabou",
};
const VAZIOS: Conteudo = Object.fromEntries(NOVOS.map((n) => [n, ""]));

const sku = (id: string, estoque: number | null, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku: id, produto: "p1", nome: `Kit Teste ${id}`, slug: "kit-teste", preco: 100, precoPromocional: null,
  temEstoque: estoque === null || estoque > 0, estoque, fotos: [], categoria: null, vitrine: lerVitrine({}), ...o,
});

type Cenario = { produtos: ProdutoNaPagina[]; conteudo?: Conteudo; marca?: Record<string, unknown> };

function corpo(modelo: Modelo, { produtos, conteudo = ESCRITOS, marca = { whatsapp: "11900000001" } }: Cenario): string {
  const links = Object.fromEntries(produtos.map((p) => [p.sku, `https://pagar.exemplo.com.br/r/AAAAAAAAAA:1?sku=${p.sku}`]));
  return modelo.corpo(montarContexto({
    modelo, modo: "publica", conteudo: { ...modelo.exemplo, destaque_produtos: produtos.map((p) => p.sku), ...conteudo },
    marca: lerMarca({ nome: "Loja Exemplo", ...marca }), lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos,
    filho: modelo.filhos ? "kit-teste" : null, venda: { sacola: "girumo_sacola_x", links },
  }));
}
const loja = (o: Cenario) => corpo(modeloLoja, o);
const produto = (o: Cenario) => corpo(modeloProduto, o);
const parte = (html: string, nome: string) => new RegExp(`<(\\w+)[^>]*data-parte="${nome}"[^>]*>[\\s\\S]*?</\\1>`).exec(html)?.[0] ?? "";
/** A barra inteira: ela tem `div` dentro, e `parte` pararia no primeiro. */
const barra = (html: string) => /<div class="barra"[\s\S]*?(?=<div class="(?:player|lb|gv)"|<dialog|$)/.exec(html)?.[0] ?? "";
const carimbos = (html: string) => [...html.matchAll(/<p class="carimbo"(?: data-nivel="(\w+)")?>([^<]*)<\/p>/g)].map((m) => [m[2], m[1] ?? ""]);
const mensagens = (html: string) => [...html.matchAll(/href="https:\/\/wa\.me\/\d+\?text=([^"]*)"/g)].map((m) => decodeURIComponent(m[1]!));

const FAIXAS: [number | null, [string, string][]][] = [
  [0, [["Acabou", "zero"]]],
  [1, [["Sobrou 1", ""]]],
  [2, [["Últimas 2", ""]]],
  [5, [["Últimas 5", ""]]],
  [6, [["Restam 6", ""]]],
  [15, [["Restam 15", ""]]],
  [16, [["16 guardadas", "ok"]]],
  [40, [["40 guardadas", "ok"]]],
  [null, []],
];

test("carimbo: a faixa sai do estoque, nos dois modelos; sem número, nunca há carimbo", () => {
  for (const [estoque, esperado] of FAIXAS) {
    assert.deepEqual(carimbos(loja({ produtos: [sku("101", estoque)] })), esperado, `loja ${estoque}`);
    assert.deepEqual(carimbos(parte(produto({ produtos: [sku("101", estoque)] }), "capa")), esperado, `produto ${estoque}`);
  }
});

test("carimbo: faixa sem texto não tem carimbo, e o número só sai dentro de um carimbo escrito", () => {
  const semFaixa = { ...ESCRITOS, carimbo_prontos: "" };
  for (const desenhar of [loja, produto]) {
    const h = desenhar({ produtos: [sku("101", 4321)], conteudo: semFaixa });
    assert.deepEqual(carimbos(h), []);
    assert.doesNotMatch(h, /4321/);
  }
});

test("carimbo do zero só com o botão da reposição em uso", () => {
  for (const desenhar of [loja, produto]) {
    for (const o of [{ conteudo: { ...ESCRITOS, botao_esgotado: "" } }, { marca: {} }]) {
      const h = desenhar({ produtos: [sku("101", 0)], ...o });
      assert.deepEqual(carimbos(h), []);
      assert.match(h, /<p class="acabou">Acabou<\/p>/);
      assert.doesNotMatch(h, /Perguntar quando volta/);
    }
  }
});

test("Loja: o esgotado vira conversa, com o código na mensagem e sem sacola", () => {
  const h = loja({ produtos: [sku("101", 0)] });
  const cartao = /<li class="cartao">[\s\S]*?<\/li>/.exec(h)![0];
  assert.match(cartao, /<div class="par-compra"><a data-girumo-produto="101" class="btn zap"[\s\S]*?<span>Perguntar quando volta<\/span><\/a><\/div>/);
  assert.doesNotMatch(cartao, /data-sacola|class="add"|class="acabou"/);
  assert.match(cartao, /class="ver"/);
  assert.ok(mensagens(cartao).includes("Volta o Kit Teste 101 (101)?"));
});

const comVideo = (p: ProdutoNaPagina) => ({ ...p, vitrine: lerVitrine({ video: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }) });

test("Loja: o vídeo do cartão esgotado tem o mesmo botão", () => {
  const h = loja({ produtos: [comVideo(sku("101", 0))] });
  const janela = h.slice(h.indexOf('class="player" id="v-1"'));
  assert.match(janela, /Perguntar quando volta/);
});

test("Loja: cartão de vários tamanhos só carimba quando acabou tudo; na janela, o esgotado pergunta", () => {
  const um = loja({ produtos: [sku("301", 0), sku("302", 4)] });
  assert.deepEqual(carimbos(um), []);
  const janela = um.slice(um.indexOf('class="escolha"'));
  assert.match(janela, /data-girumo-produto="301" class="btn zap"/);
  assert.match(janela, /data-sacola-por="302"/);
  assert.doesNotMatch(janela, /data-sacola-por="301"/);

  const tudo = loja({ produtos: [sku("301", 0), sku("302", 0)] });
  assert.deepEqual(carimbos(tudo), [["Acabou", "zero"]]);
  assert.match(tudo, /data-girumo-produto="301" class="btn zap"/);
});

test("Produto esgotado: linha de cima, botão na capa, no fim, na barra e no vídeo, e a nota", () => {
  const h = produto({ produtos: [comVideo(sku("101", 0))] });
  const capa = parte(h, "capa");
  assert.match(capa, /<span>Sem unidades agora<\/span>/);
  assert.match(capa, /Perguntar quando volta/);
  assert.match(capa, /<p class="sob">A loja avisa da próxima leva de Kit Teste 101\.<\/p>/);
  assert.doesNotMatch(capa, /data-sacola|data-frete-sku|linha-brinde/);
  assert.match(parte(h, "fim"), /Perguntar quando volta/);
  assert.match(barra(h), /<span>Quando volta\?<\/span>/);
  assert.match(barra(h), /<small><span class="do-carimbo">Acabou<\/span><\/small>/);
  assert.match(h.slice(h.indexOf('id="v-kit"')), /<span>Quando volta\?<\/span>/);
  assert.ok(mensagens(capa).includes("Volta o Kit Teste 101 (101)?"));
  const curto = produto({ produtos: [sku("101", 0)], conteudo: { ...ESCRITOS, botao_esgotado_curto: "" } });
  assert.match(barra(curto), /<span>Perguntar quando volta<\/span>/);
});

test("Produto esgotado sem os textos novos: a linha de cima some, sem barra e sem botão no fim", () => {
  const h = produto({ produtos: [sku("101", 0)], conteudo: VAZIOS });
  assert.doesNotMatch(parte(h, "capa"), /class="status"/);
  assert.equal(barra(h), "");
  assert.doesNotMatch(parte(h, "fim"), /btn|acabou/);
});

test("Produto com dois tamanhos: o esgotado se escolhe e pergunta; o outro segue vendendo", () => {
  const produtos = [sku("v-p", 0), sku("v-m", 4)];
  const h = produto({ produtos });
  const capa = parte(h, "capa");
  assert.match(capa, /<label class="fora"><input type="radio" name="variacao" value="v-p"[^>]*>/);
  assert.doesNotMatch(capa, /disabled/);
  assert.match(capa, /<g-v data-v="v-p" hidden><a data-girumo-produto="v-p" class="btn zap"/);
  assert.match(capa, /<g-v data-v="v-m">[\s\S]*?data-sacola-direto/);
  assert.match(capa, /<g-v data-v="v-p" hidden><p class="status"><i aria-hidden="true"><\/i><span>Sem unidades agora/);
  assert.deepEqual(carimbos(capa), [["Acabou", "zero"], ["Últimas 4", ""]]);
  assert.match(barra(h), /<small><span class="do-carimbo">Últimas 4<\/span><\/small>/);
  // Sem o botão da reposição, o tamanho esgotado continua sem poder ser escolhido.
  assert.match(produto({ produtos, conteudo: VAZIOS }), /value="v-p"[^>]*disabled/);
});

test("Produto: tudo esgotado com vários tamanhos deixa escolher de qual perguntar", () => {
  const capa = parte(produto({ produtos: [sku("v-p", 0), sku("v-m", 0)] }), "capa");
  assert.match(capa, /type="radio"[^>]*value="v-m"/);
  assert.match(capa, /data-girumo-produto="v-m" class="btn zap"/);
});

test("barra com carimbo: o brinde continua depois, na mesma linha", () => {
  const modelo = modeloProduto;
  const produtos = [sku("101", 4)];
  const h = modelo.corpo(montarContexto({
    modelo, modo: "publica", conteudo: { ...modelo.exemplo, ...ESCRITOS }, marca: lerMarca({ nome: "Loja Exemplo" }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos, filho: "kit-teste",
    venda: { sacola: "girumo_sacola_x", links: { "101": "https://pagar.exemplo.com.br/r/AAAAAAAAAA:1" } },
    brinde: { sku: "900", nome: "Sacola de pano", foto: null, minimo: null },
  }));
  assert.match(barra(h), /<small><span class="do-carimbo">Últimas 4 ·<\/span> <span class="com-brinde">com brinde<\/span><\/small>/);
});

test("o exemplo dos dois modelos traz os campos novos escritos", () => {
  for (const [modelo, campos] of [[modeloLoja, ["botao_esgotado", "mensagem_esgotado", "carimbo_um", "carimbo_ultimos", "carimbo_restam", "carimbo_prontos"]], [modeloProduto, NOVOS]] as const) {
    for (const nome of campos) assert.ok(modelo.exemplo[nome], `${modelo.id}: ${nome}`);
  }
});

test("com os campos novos vazios ou ausentes, a página de quem tem estoque é a mesma, sem carimbo", () => {
  const produtos = [sku("101", 3), sku("v-p", 0, { produto: "p2", slug: "outro" }), sku("v-m", 40, { produto: "p2", slug: "outro" })];
  for (const modelo of [modeloLoja, modeloProduto]) {
    const semOsNovos = Object.fromEntries(Object.entries(modelo.exemplo).filter(([k]) => !NOVOS.includes(k)));
    const vazio = corpo(modelo, { produtos, conteudo: VAZIOS });
    assert.equal(corpo({ ...modelo, exemplo: semOsNovos }, { produtos, conteudo: {} }), vazio);
    // O estoque não muda nada em quem não escreveu carimbo.
    assert.equal(corpo(modelo, { produtos: produtos.map((p) => ({ ...p, estoque: undefined })), conteudo: VAZIOS }), vazio);
    assert.doesNotMatch(vazio, /class="carimbo"/);
  }
});

test("Produto: o tamanho esgotado mostra os números dele; sem eles, a conta da revenda some naquele tamanho", () => {
  const produtos = [sku("v-p", 0, { preco: 60 }), sku("v-m", 4)];
  const linha = (id: string, o: Record<string, string> = {}) => ({ produto: [id], ...o }) as Record<string, string | string[]>;
  const conta = { pecas: "10", revenda: "60" };
  const semPecas = produto({ produtos, conteudo: { ...ESCRITOS, extras: [linha("v-m", conta), linha("v-p")] } });
  assert.match(semPecas, /<g-v data-v="v-m"><section[^>]*data-parte="conta"/);
  assert.doesNotMatch(semPecas, /<g-v data-v="v-p" hidden><section/);
  const comPecas = produto({ produtos, conteudo: { ...ESCRITOS, conta_titulo: "Vendendo a {revenda}", extras: [linha("v-m", conta), linha("v-p", { pecas: "10", revenda: "100" })] } });
  const secao = comPecas.slice(comPecas.indexOf('data-parte="conta"'));
  assert.match(secao, /<h2>Vendendo a <g-v data-v="v-p" hidden>R\$\u00a0100<\/g-v><g-v data-v="v-m">R\$\u00a060<\/g-v><\/h2>/);
});
