import assert from "node:assert/strict";
import { test } from "node:test";

import { CSS_DO_PRODUTO } from "./catalogo/css-do-produto";
import { montarContexto } from "./contexto";
import { comCoresProntas } from "./cor-pronta";
import { lerMarca, variaveisDaMarca } from "./marca";
import { modeloOferta } from "./oferta";
import { MODELOS_PRONTOS } from "./registro";
import { renderPagina } from "./render";
import type { Modelo } from "./tipos";

/** O que sobra de `color` numa regra solta, com as variáveis pedidas na raiz. */
const cor = (valor: string, raiz = ""): string => /p\{color:(.*)\}$/.exec(comCoresProntas(`:root{${raiz}}p{color:${valor}}`))![1]!;

/** Os valores vieram do Chromium, arredondados: a página não pode mudar de cor em quem já via certo. */
test("a conta dá a cor que o navegador dava", () => {
  const TABELA: [string, string][] = [
    ["color-mix(in srgb,#286AA6 55%,transparent)", "rgb(40 106 166/.55)"],
    ["color-mix(in srgb,transparent,#286AA6 55%)", "rgb(40 106 166/.55)"],
    ["color-mix(in srgb,#286AA6,#FFFFFF)", "#94b5d3"],
    ["color-mix(in srgb,#286AA6 30%,#FFF 20%)", "rgb(126 166 202/.5)"],
    ["color-mix(in srgb,rgb(8 22 40 / .8) 40%,#D7A85A)", "rgb(143 117 73/.92)"],
    ["color-mix(in srgb,rgba(8, 22, 40, 80%) 40%,#D7A85AFF)", "rgb(143 117 73/.92)"],
    ["color-mix(in srgb,#0008,#f00c 25%)", "rgb(85 0 0/.6)"],
    ["color-mix(in srgb,color-mix(in srgb,#142A44 34%,rgb(0 0 0)) 55%,transparent)", "rgb(7 14 23/.55)"],
    ["oklch(from #173F68 .512 .12 calc(h - 2))", "#256aa8"],
    ["oklch(from #173F68 calc(l + .15) calc(c*.8) h)", "#4a698c"],
    ["oklch(from #E98B2B l c h / .4)", "rgb(233 139 43/.4)"],
    ["oklch(from #777777 .6 .1 h)", "#b1667e"],
    ["oklch(from #2349D7 .8 .12 262)", "#93beff"],
    ["oklch(from #2349D7 1.2 .1 h)", "#dfffff"],
    ["oklch(from rgb(40 106 166/.5) l c h)", "rgb(40 106 166/.5)"],
    ["rgb(from #286AA6 calc(r - 20) g calc(b*.5) / .5)", "rgb(20 106 83/.5)"],
  ];
  for (const [conta, esperado] of TABELA) assert.equal(cor(conta), esperado, conta);
});

test("a conta no meio de um valor sai só ela, e o resto da regra fica como estava", () => {
  assert.equal(
    comCoresProntas(':root{--m:#000}a::after{content:"} /";box-shadow:0 1px 0 color-mix(in srgb,var(--m) 10%,transparent),0 0 9px rgb(1 2 3 / .4)}/* fora */b{background:linear-gradient(color-mix(in srgb,var(--m),#fff) 10%,red)}'),
    ':root{--m:#000}a::after{content:"} /";box-shadow:0 1px 0 rgb(0 0 0/.1),0 0 9px rgb(1 2 3 / .4)}b{background:linear-gradient(#808080 10%,red)}',
  );
});

test("a variável entra na conta com a cor que tem na página", () => {
  const meio = "color-mix(in srgb,var(--a) 50%,#000)";
  assert.equal(cor(meio, "--a:#fff"), "#808080");
  assert.equal(cor(meio, "--a:var(--b);--b:#fff"), "#808080", "uma chama a outra");
  assert.equal(cor(meio, "--a:#f00;--a:#fff"), "#808080", "a última definição");
  assert.equal(cor(meio, "--a:color-mix(in srgb,#fff,#000)"), "#404040", "o valor também é uma conta");
  for (const [raiz, porque] of [["", "não existe"], ["--a:var(--b);--b:var(--a)", "roda em círculo"], ["--a:currentColor", "depende do elemento"], ["--a:red", "cor pelo nome"]] as const) {
    assert.equal(cor(meio, raiz), meio, porque);
  }
});

test("a variável que muda no meio da página fica para o navegador; a que diz a mesma cor, não", () => {
  const css = (local: string) => `:root{--a:#fff}.escuro{--a:${local}}p{color:color-mix(in srgb,var(--a) 50%,#000)}`;
  assert.ok(comCoresProntas(css("#000")).endsWith("p{color:color-mix(in srgb,var(--a) 50%,#000)}"));
  assert.ok(comCoresProntas(css("rgb(255 255 255)")).endsWith("p{color:#808080}"));
  const media = ":root{--a:#fff}@media (min-width:760px){:root{--a:#000}}p{color:color-mix(in srgb,var(--a) 50%,#000)}";
  assert.equal(comCoresProntas(media), media);
  // Na oferta a raiz divide a regra com o `.pg`, que abraça a página de quem escolheu cores.
  assert.equal(comCoresProntas(":root,.pg{--a:#fff}p{color:color-mix(in srgb,var(--a) 50%,#000)}"), ":root,.pg{--a:#fff}p{color:#808080}");
  // Uma chave dentro de aspas não abre bloco nenhum.
  assert.equal(comCoresProntas('i::before{content:"{"}:root{--a:#fff}p{color:color-mix(in srgb,var(--a) 50%,#000)}'), 'i::before{content:"{"}:root{--a:#fff}p{color:#808080}');
});

test("com a conta feita, o bloco da cor relativa vale em qualquer navegador", () => {
  const bloco = "@supports (color:oklch(from red l c h)){:root{--a:oklch(from var(--m) l c h)}@media (min-width:9px){a{top:0}}}";
  assert.equal(comCoresProntas(`:root{--m:#286AA6;--a:#111}${bloco}p{color:var(--a)}`), ":root{--m:#286AA6;--a:#111}:root{--a:#286aa6}@media (min-width:9px){a{top:0}}p{color:var(--a)}");
  // Sem ler a cor de partida, tirar a proteção apagaria a cor de reserva.
  assert.equal(comCoresProntas(`:root{--a:#111}${bloco}p{color:var(--a)}`), `:root{--a:#111}${bloco}p{color:var(--a)}`);
});

test("o modelo desenhado em oklch continua em oklch, com o tom que o hexadecimal não alcança", () => {
  const css = ":root{--m:#2349D7;--claro:oklch(.7 .1 262);--fundo:#eee}@supports (color:oklch(from red l c h)){:root{--claro:oklch(from var(--m) .8 .12 262);--veu:oklch(from var(--m) .5 .1 262 / .25);--fundo:oklch(from var(--m) .8 .12 262)}}";
  assert.equal(comCoresProntas(css), ":root{--m:#2349D7;--claro:oklch(.7 .1 262);--fundo:#eee}:root{--claro:oklch(.8 .12 262);--veu:rgb(67 98 156/.25);--fundo:#93beff}");
});

test("o que a conta não sabe fazer sai como entrou", () => {
  for (const valor of [
    "color-mix(in srgb,currentColor 35%,transparent)", "color-mix(in oklab,#fff,#000)", "color-mix(in srgb,#fff 120%,#000)", "color-mix(in srgb,#fff 120%,#000 80%)", "color-mix(in srgb,#fff 0%,#000 0%)",
    "color-mix(in srgb,var(--a,#fff),#000)", "color-mix(in srgb,#fff,#000,#111)", "color-mix(in srgb,#12345,#000)", "color-mix(in srgb,rgb(1 2),#000)",
    "oklch(from #fff l c)", "oklch(from #fff l c calc(h / 2))", "oklch(from #fff l c x)", "rgb(from #fff l g b)", "color-mix(in srgb,#fff,#000",
  ]) assert.equal(cor(valor), valor, valor);
});

const MARCAS = { "a do modelo": {}, escura: { principal: "#5B2A86", destaque: "#F2C14E", fundo: "#FFF8F0", texto: "#2B1B3D" }, clara: { principal: "#FFD9E8", destaque: "#8BE0C8", fundo: "#FFFFFF", texto: "#222222" } };

function css(modelo: Modelo, cores: object, modo: "publica" | "previa" = "publica"): string {
  const contexto = montarContexto({ modelo, modo, conteudo: modelo.exemplo, marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001", cores }), lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [] });
  const html = renderPagina({ modelo, contexto, busca: { titulo: "t", descricao: "d", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } }, { modo, nonce: null });
  return /<style>([\s\S]*?)<\/style>/.exec(html)![1]!;
}

// O navegador antigo que não faz a conta descarta a declaração inteira: a única que pode sobrar é a cor da borda tracejada
// do esgotado, que sem ela sai na cor do texto.
test("página nenhuma manda conta de cor para o celular", () => {
  for (const [marca, cores] of Object.entries(MARCAS)) {
    for (const [id, pronto] of Object.entries(MODELOS_PRONTOS)) {
      const sobra = css(pronto!.modelo, cores).replaceAll("border-color:color-mix(in srgb,currentColor 35%,transparent)", "");
      assert.doesNotMatch(sobra, /color-mix\(|\(from /, `${id}, marca ${marca}`);
    }
    const catalogo = MODELOS_PRONTOS.catalogo!.modelo.css + CSS_DO_PRODUTO;
    const daMarca = variaveisDaMarca(lerMarca({ nome: "x", cores }), catalogo);
    assert.doesNotMatch(comCoresProntas(catalogo + daMarca), /color-mix\(|\(from /, `página do produto no catálogo, marca ${marca}`);
  }
});

test("a cor da loja chega à conta, na página e na prévia do editor", () => {
  for (const modo of ["publica", "previa"] as const) {
    const daLoja = css(modeloOferta, MARCAS.escura, modo);
    assert.match(daLoja, /\.cor-p\{--noite:#241136;/, "40% da cor principal com preto");
    assert.match(daLoja, /\.cor-d\.cor-f\{--mostarda-claro:#fef3e1\}/, "a cor de destaque clareada, sobre o fundo da loja");
  }
});
