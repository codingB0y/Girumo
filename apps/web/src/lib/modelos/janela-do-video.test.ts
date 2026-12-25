import assert from "node:assert/strict";
import { test } from "node:test";

import { esquemaDoModelo } from "./campos";
import { modeloCatalogo } from "./catalogo";
import { montarContexto } from "./contexto";
import { modeloLoja } from "./loja";
import { lerMarca } from "./marca";
import { modeloOferta } from "./oferta";
import { modeloProduto } from "./produto";
import type { Conteudo, Modelo, ProdutoNaPagina } from "./tipos";

const ARQUIVO = "https://loja-exemplo.com.br/video.mp4";
const FOTO = { midia: "f1", alt: "Capa" };

const sku = (id: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku: id, produto: "p1", nome: "Kit Teste", slug: "kit-teste", preco: 300, precoPromocional: null, temEstoque: true,
  fotos: [{ url: "https://loja-exemplo.com.br/1.jpg", alt: "Foto" }], categoria: null,
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: ARQUIVO, nome: null, fotos: [] }, ...o,
});

function corpo(modelo: Modelo, conteudo: object, o: { marca?: object; escondidas?: string[]; produtos?: ProdutoNaPagina[] } = {}): string {
  const produtos = o.produtos ?? [sku("a")];
  return modelo.corpo(montarContexto({
    modelo, modo: "publica", conteudo: { ...modelo.exemplo, ...conteudo } as Conteudo,
    marca: lerMarca(o.marca ?? { nome: "Loja Exemplo", whatsapp: "11900000001" }), lugar: { uso: "girumo", loja: "loja-a" },
    escondidas: o.escondidas ?? [], produtos, filho: modelo.filhos === "produto" ? "kit-teste" : null,
    venda: { sacola: "girumo_sacola_aaaaaaaa", links: Object.fromEntries(produtos.map((p) => [p.sku, `https://pagar.exemplo.com.br/r/${p.sku}:1`])) },
  }));
}
/** A janela inteira, pelo id. */
const janela = (html: string, id: string): string => html.slice(html.indexOf(`<div class="player" id="${id}"`)).split('<div class="player" id=')[1] ?? "";

test("Loja: o vídeo dela e o dos recados terminam no nome da loja; o do produto, no botão do produto", () => {
  const videos = { loja_video: ARQUIVO, loja_capa: FOTO, prova_video: ARQUIVO, prova_capa: FOTO, loja_video_rodape: "Centro <SP>" };
  const h = corpo(modeloLoja, { ...videos, destaque_produtos: ["a"] });
  for (const id of ["v-loja", "v-prova"]) {
    assert.match(janela(h, id), /<\/video><div class="pbar"><div class="pr"><b>Loja Exemplo<\/b><small>Centro &lt;SP&gt;<\/small><\/div><\/div><\/div>/);
  }
  assert.match(janela(h, "v-1"), /<b>Kit Teste<\/b>[\s\S]*data-sacola-direto/);
  assert.match(janela(corpo(modeloLoja, { ...videos, loja_video_rodape: "" }), "v-loja"), /<b>Loja Exemplo<\/b><\/div><\/div><\/div>/);
  assert.doesNotMatch(janela(corpo(modeloLoja, videos, { marca: {} }), "v-loja"), /pbar/);
});

test("Produto: os três vídeos terminam no produto da página, com o botão de comprar", () => {
  const h = corpo(modeloProduto, { loja_video: ARQUIVO, loja_capa: FOTO, cliente_video: ARQUIVO, cliente_capa: FOTO });
  const pe = /<\/video>(<div class="pbar">.*?<\/a><\/div>)/;
  const doKit = pe.exec(janela(h, "v-kit"))?.[1];
  assert.match(doKit ?? "", /<b>Kit Teste<\/b>[\s\S]*data-sacola-direto/);
  for (const id of ["v-loja", "v-cliente"]) assert.equal(pe.exec(janela(h, id))?.[1], doKit, id);
  // O campo do rodapé da Loja não tem o que fazer aqui.
  assert.ok(!modeloProduto.partes.flatMap((p) => p.campos).some((f) => f.id === "loja_video_rodape"));
});

const OFERTA = {
  kits: [{ produtos: ["a"], nome: "Um", foto: FOTO, video: ARQUIVO }, { produtos: ["b"], nome: "Dois" }],
  loja_video: ARQUIVO, loja_capa: FOTO, cliente_video: ARQUIVO, cliente_capa: FOTO, cliente_capa_mini: FOTO,
};
const DOIS = [sku("a"), sku("b", { produto: "p2", slug: "outro" })];

test("Oferta: o vídeo da loja tem título, linha e o botão que leva às opções", () => {
  const h = corpo(modeloOferta, { ...OFERTA, loja_video_titulo: "Por onde entrar", loja_video_texto: "Rua & praça", loja_video_botao: "Ver tudo" }, { produtos: DOIS });
  const j = janela(h, "v-loja");
  assert.match(j, /<b class="nome" id="v-loja-t">Por onde entrar<\/b><span class="pr">Rua &amp; praça<\/span>/);
  assert.match(j, /<button class="btn" type="button" popovertarget="v-loja" popovertargetaction="hide" data-rolar="kits">Ver tudo<\/button>/);
  assert.match(h, /id="kits"/);
  const semNada = janela(corpo(modeloOferta, OFERTA, { produtos: DOIS }), "v-loja");
  assert.match(semNada, />Como chegar na loja<\/b><span class="pr"><\/span>/);
  assert.doesNotMatch(semNada, /data-rolar/);
  // Sem nenhuma opção na página não há para onde ir.
  assert.doesNotMatch(janela(corpo(modeloOferta, { ...OFERTA, loja_video_botao: "Ver tudo" }, { produtos: [] }), "v-loja"), /data-rolar/);
});

test("Oferta: o botão do vídeo tem nome próprio, ou o da ficha", () => {
  const comprar = (o: object) => /<a [^>]*data-sacola-direto[^>]*>[\s\S]*?<\/a>/.exec(janela(corpo(modeloOferta, { ...OFERTA, botao: "Levar por {preco}", ...o }, { produtos: DOIS }), "v-1"))?.[0] ?? "";
  assert.match(comprar({ video_botao: "Levar este" }), /<span>Levar este<\/span>/);
  assert.match(comprar({}), /<span>Levar por R\$/);
});

test("Oferta: a capa pequena do topo é um link para o vídeo que já está na página", () => {
  const h = corpo(modeloOferta, OFERTA, { produtos: DOIS });
  assert.match(h, /<a class="mp-play" href="#video" data-ver-video aria-label="Ver o vídeo de um cliente"><img /);
  assert.match(h, /<div class="video" id="video"><video poster="[^"]+" src=/);
  assert.doesNotMatch(h, /v-cliente/);
  assert.doesNotMatch(corpo(modeloOferta, OFERTA, { produtos: DOIS, escondidas: ["prova"] }), /mp-play|id="video"/);
});

test("nenhuma janela fechada pede a capa: ela entra no toque", () => {
  const paginas = [
    corpo(modeloLoja, { loja_video: ARQUIVO, loja_capa: FOTO, prova_video: ARQUIVO, prova_capa: FOTO, destaque_produtos: ["a"] }),
    corpo(modeloProduto, { loja_video: ARQUIVO, loja_capa: FOTO, cliente_video: ARQUIVO, cliente_capa: FOTO }),
    corpo(modeloOferta, OFERTA, { produtos: DOIS }).replace(/<div class="video" id="video">[\s\S]*?<\/video>/, ""),
  ];
  for (const h of paginas) {
    assert.match(h, /class="player"/);
    assert.doesNotMatch(h, /poster=/);
  }
  for (const m of [modeloLoja, modeloProduto, modeloOferta]) assert.match(m.script ?? "", /v\.poster = capa\.currentSrc/);
});

test("Catálogo: o menu do celular usa o nome próprio; o do computador, o curto", () => {
  const h = corpo(modeloCatalogo, { menu: [
    { texto: "Loja", texto_gaveta: "Comprar pela internet", link: { tipo: "url", url: "https://exemplo.com.br/loja" } },
    { texto: "Grupo", link: { tipo: "url", url: "https://exemplo.com.br/grupo" } },
  ] });
  const parte = (classe: string) => new RegExp(`<nav class="${classe}"[\\s\\S]*?</nav>`).exec(h)?.[0] ?? "";
  assert.match(parte("cab-gaveta"), />Comprar pela internet <i[\s\S]*>Grupo</);
  assert.match(parte("cab-links"), />Loja<\/a><a[^>]*>Grupo</);
  assert.equal(esquemaDoModelo(modeloCatalogo).safeParse({ menu: [{ texto: "Loja", texto_gaveta: "x".repeat(41) }] }).success, false);
});
