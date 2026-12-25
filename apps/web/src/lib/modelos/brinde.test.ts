import assert from "node:assert/strict";
import { test } from "node:test";

import { lerVitrine } from "@/lib/stores/store-products";

import { pendencias } from "./campos";
import { montarContexto } from "./contexto";
import { modeloInicio } from "./inicio";
import { modeloLoja } from "./loja";
import { lerMarca } from "./marca";
import { modeloProduto } from "./produto";
import { renderPagina } from "./render";
import { problemasDoHtml, problemasDoModelo } from "./teste/conferir";
import type { BrindeNaPagina, Conteudo, ModoDaPagina, Modelo, ProdutoNaPagina } from "./tipos";

const marca = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" });
const produto = (sku: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: sku, nome: `Peça ${sku}`, slug: `peca-${sku}`, preco: 100, precoPromocional: null, temEstoque: true,
  fotos: [{ url: `https://loja-exemplo.com.br/${sku}.jpg`, alt: "" }], categoria: null, vitrine: lerVitrine({}), ...o,
});
const BRINDE: BrindeNaPagina = { sku: "900", nome: "Meia Exemplo", minimo: 150, foto: "https://loja-exemplo.com.br/meia.jpg" };
const SEM_MINIMO: BrindeNaPagina = { ...BRINDE, minimo: null };

type Entrada = {
  conteudo?: Conteudo; brinde?: BrindeNaPagina | null; produtos?: ProdutoNaPagina[]; modo?: ModoDaPagina; semLink?: boolean;
  escondidas?: string[]; filho?: string | null;
};

function html(modelo: Modelo, e: Entrada = {}): string {
  const produtos = e.produtos ?? [produto("101"), produto("102")];
  const links = e.semLink ? {} : Object.fromEntries(produtos.map((p) => [p.sku, `https://pagar.loja-exemplo.com.br/r/${p.sku}`]));
  const skus = produtos.map((p) => p.sku);
  const base: Conteudo = {
    ...modelo.exemplo,
    ...(modelo === modeloLoja ? { destaque_produtos: skus, prateleiras: [{ titulo: "Acessórios", menu: "Acessórios", produtos: skus }] } : {}),
    ...(modelo === modeloInicio ? { vendidos_produtos: skus } : {}),
    ...e.conteudo,
  };
  const c = montarContexto({
    modelo, modo: e.modo ?? "publica", conteudo: base, marca, lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: e.escondidas ?? [],
    produtos, venda: e.modo === "previa" ? null : { sacola: "girumo_sacola_x", links }, brinde: e.brinde ?? null, filho: e.filho ?? null,
  });
  return renderPagina(
    { modelo, contexto: c, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: c.modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
}
/** O corpo sem `<style>` e sem `<script>`. */
const corpo = (modelo: Modelo, e: Entrada = {}) => html(modelo, e).split("<body>")[1]!.replace(/<script\b[\s\S]*?<\/script>/g, "");
const limpo = (h: string) => h.replace(/&nbsp;|\u00a0/g, " ");
const bilhete = (h: string) => /<div class="bilhete[^"]*" data-parte="brinde">[\s\S]*?<\/div>/.exec(h)?.[0] ?? "";
const atributo = (h: string) =>
  JSON.parse(h.match(/data-brinde="([^"]*)"/)![1]!.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&#39;", "'").replaceAll("&amp;", "&")) as Record<string, unknown>;

const TEXTOS_DO_BRINDE: Conteudo = {
  brinde_selo: "Presente acima de {minimo}", brinde_nome: "Um par de meias",
  sacola_brinde_falta: "Só {falta}", sacola_brinde_ganhou: "É seu: {brinde}", sacola_brinde_curto: "Meia", sacola_brinde_mais: "e leva o presente",
};

test("os três modelos continuam certos no cadastro", () => {
  for (const m of [modeloLoja, modeloInicio, modeloProduto]) assert.deepEqual(problemasDoModelo(m), [], m.id);
});

test("sem brinde nada de novo aparece, mesmo com os textos do brinde escritos", () => {
  for (const m of [modeloLoja, modeloInicio, modeloProduto]) {
    for (const modo of ["publica", "previa"] as const) {
      const vazio = corpo(m, { modo });
      assert.equal(corpo(m, { modo, conteudo: TEXTOS_DO_BRINDE }), vazio, `${m.id} ${modo}`);
      assert.doesNotMatch(vazio, /bilhete|gs-meta|data-brinde|linha-brinde|faixa-brinde|com-brinde/, `${m.id} ${modo}`);
    }
  }
});

test("loja: o bilhete fica entre as bolhas e a primeira prateleira, com mínimo, nome e foto do brinde", () => {
  const h = limpo(corpo(modeloLoja, { brinde: BRINDE }));
  const t = bilhete(h);
  assert.match(t, /<small>Brinde nas compras a partir de R\$ 150<\/small><b>Meia Exemplo<\/b>/);
  assert.match(t, /<img[^>]*meia\.jpg/);
  assert.ok(h.indexOf('data-parte="bolhas"') < h.indexOf('data-parte="brinde"'));
  assert.ok(h.indexOf('data-parte="brinde"') < h.indexOf('id="p-1"'));
  assert.match(bilhete(corpo(modeloLoja, { brinde: BRINDE, modo: "previa" })), /Meia Exemplo/);
  assert.deepEqual(problemasDoHtml(html(modeloLoja, { brinde: BRINDE })), []);
});

test("loja: os textos da loja valem; sem mínimo, todo pedido leva", () => {
  const meus = limpo(bilhete(corpo(modeloLoja, { brinde: BRINDE, conteudo: { brinde_selo: "Acima de {minimo} vai {brinde}", brinde_nome: "Um par de meias" } })));
  assert.match(meus, /<small>Acima de R\$ 150 vai Um par de meias<\/small><b>Um par de meias<\/b>/);
  assert.match(bilhete(corpo(modeloLoja, { brinde: SEM_MINIMO })), /<small>Todo pedido leva<\/small>/);
  assert.match(bilhete(corpo(modeloLoja, { brinde: SEM_MINIMO, conteudo: { brinde_selo: "A partir de {minimo}" } })), /<small>Todo pedido leva<\/small>/);
});

test("loja: escondido, sem pagamento ou sem foto", () => {
  assert.equal(bilhete(corpo(modeloLoja, { brinde: BRINDE, escondidas: ["brinde"] })), "");
  assert.equal(bilhete(corpo(modeloLoja, { brinde: BRINDE, semLink: true })), "");
  const sem = bilhete(corpo(modeloLoja, { brinde: { ...BRINDE, foto: null } }));
  assert.match(sem, /Meia Exemplo/);
  assert.doesNotMatch(sem, /<img/);
});

test("o nome do brinde vem de fora e sai sempre escapado", () => {
  const ruim = `"><img src=x onerror=1>{minimo}`;
  for (const m of [modeloLoja, modeloInicio, modeloProduto]) {
    const h = html(m, { brinde: { ...BRINDE, nome: ruim, foto: "javascript:alert(1)" } });
    assert.deepEqual(problemasDoHtml(h), [], m.id);
    assert.doesNotMatch(h, /<img src=x/, m.id);
  }
});

test("sacola: a meta do brinde nas três páginas, antes dos itens, com os textos de sempre ou os da loja", () => {
  for (const m of [modeloLoja, modeloInicio, modeloProduto]) {
    const h = corpo(m, { brinde: BRINDE });
    assert.match(h, /<dialog class="gs gs-c"/, m.id);
    assert.ok(h.indexOf('class="gs-meta"') > 0 && h.indexOf('class="gs-meta"') < h.indexOf("data-sacola-itens"), m.id);
    const d = atributo(h);
    assert.equal(d.minimo, 150);
    assert.equal(d.curto, "Meia Exemplo");
    assert.equal(d.falta, "Faltam {falta} para ganhar {brinde}");
    assert.equal(d.ganhou, "Você ganhou {brinde}!");
    assert.equal((d.nomes as Record<string, string>)["101"], "Peça 101");
    const meus = atributo(corpo(m, { brinde: BRINDE, conteudo: TEXTOS_DO_BRINDE }));
    assert.deepEqual([meus.falta, meus.ganhou, meus.curto, meus.mais], ["Só {falta}", "É seu: {brinde}", "Meia", "e leva o presente"]);
  }
  const semMinimo = corpo(modeloLoja, { brinde: SEM_MINIMO });
  assert.equal(atributo(semMinimo).ganhou, "Todo pedido leva {brinde}");
  assert.doesNotMatch(semMinimo, /gs-barra/);
});

test("produto: a linha embaixo do botão, a faixa depois do começo e \"com brinde\" na barra", () => {
  const h = limpo(corpo(modeloProduto, { brinde: BRINDE, produtos: [produto("101", { preco: 200 })] }));
  assert.match(h, /class="linha-brinde">[\s\S]*?Compras a partir de R\$ 150 levam <b>Meia Exemplo<\/b>/);
  assert.ok(h.indexOf('data-sacola-direto') < h.indexOf('class="sob"'));
  assert.ok(h.indexOf('class="sob"') < h.indexOf("linha-brinde"), "o aviso do pagamento vem antes do brinde");
  assert.match(h, /class="faixa-brinde">[\s\S]*?<img[^>]*meia\.jpg/);
  assert.ok(h.indexOf('data-parte="capa"') < h.indexOf("faixa-brinde") && h.indexOf("faixa-brinde") < h.indexOf('data-parte="fim"'));
  assert.match(h, /class="com-brinde">com brinde</);
  assert.match(limpo(corpo(modeloProduto, { brinde: SEM_MINIMO })), /Todo pedido leva <b>Meia Exemplo<\/b>/);
});

test("produto: a barra não promete brinde a quem não chega no mínimo com um só", () => {
  const h = limpo(corpo(modeloProduto, { brinde: BRINDE, produtos: [produto("101", { preco: 90 })] }));
  assert.match(h, /class="com-brinde">brinde a partir de R\$ 150</);
});

test("produto: sem estoque ou sem pagamento não há linha, faixa nem \"com brinde\"", () => {
  for (const e of [{ produtos: [produto("101", { temEstoque: false })] }, { semLink: true }]) {
    assert.doesNotMatch(corpo(modeloProduto, { brinde: BRINDE, ...e }), /linha-brinde|faixa-brinde|com-brinde/);
  }
});

test("o que a loja afirma sobre o brinde pede confirmação", () => {
  const faltas = pendencias(modeloLoja, { ...modeloLoja.exemplo, ...TEXTOS_DO_BRINDE }, []).filter((p) => p.motivo === "promessa").map((p) => p.campo);
  for (const campo of ["brinde_selo", "brinde_nome", "sacola_brinde_falta", "sacola_brinde_ganhou", "sacola_brinde_mais"]) assert.ok(faltas.includes(campo), campo);
  assert.ok(!faltas.includes("sacola_brinde_curto"));
});

test("com a cor da loja, o aviso e o desenho do brinde no produto continuam legíveis", () => {
  for (const cor of ["cor-p", "cor-d"]) {
    for (const alvo of [".linha-brinde svg", ".barra .pr .com-brinde"]) {
      assert.match(modeloProduto.css, new RegExp(`\\.${cor} ${alvo.replaceAll(".", "\\.")}[^{}]*\\{color:var\\(--claro\\)\\}`), `${cor} ${alvo}`);
    }
  }
});

test("a foto do brinde aparece inteira: só a largura é fixa", () => {
  assert.match(modeloLoja.css, /\.bilhete img\{width:30px;height:auto;border-radius:4px\}/);
  assert.match(modeloProduto.css, /\.faixa-brinde img\{height:auto\}/);
  assert.doesNotMatch(modeloProduto.css.match(/\.faixa-brinde img[^}]*\}[^}]*\}/)![0], /object-fit/);
  const campo = modeloLoja.partes.find((p) => p.id === "brinde")!.campos.find((f) => f.id === "brinde_foto")!;
  assert.ok(campo.tipo === "foto" && campo.semCorte);
  assert.equal(campo.tipo === "foto" && campo.minimo[0], 120);
  for (const m of [modeloLoja, modeloProduto]) {
    const h = corpo(m, { brinde: BRINDE });
    assert.doesNotMatch(h.match(/<img[^>]*meia\.jpg[^>]*>/)![0], / height=/, m.id);
  }
});

test("a foto da biblioteca da loja (endereço relativo) aparece no bilhete e na faixa", () => {
  const brinde = { ...BRINDE, foto: "/api/p/media/11111111-2222-4333-8444-555555555555" };
  const src = /<img[^>]*src="\/_next\/image\?url=%2Fapi%2Fp%2Fmedia%2F11111111-/;
  assert.match(bilhete(corpo(modeloLoja, { brinde })), src);
  assert.match(/<div class="faixa-brinde">[\s\S]*?<\/div>/.exec(corpo(modeloProduto, { brinde }))![0], src);
});

test("só o campo de CEP do Produto pede \"Seu CEP\"", () => {
  assert.match(corpo(modeloProduto), /data-frete-campo="Seu CEP"/);
  for (const m of [modeloLoja, modeloInicio]) assert.doesNotMatch(corpo(m), /data-frete-campo/, m.id);
});
