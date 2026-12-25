import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "./contexto";
import { lerMarca, logoSobre } from "./marca";
import { buscaPadrao } from "./publicar";
import { MODELOS_PRONTOS } from "./registro";
import { renderNaoEncontrada, renderPagina } from "./render";
import { MODELOS, type IdDoModelo, type Marca, type ProdutoNaPagina } from "./tipos";

// Dados fictícios (repo público).
const NORMAL = "logonormal1";
const CLARO = "logoclaro1";
const ESCURA = "#102040";
const CLARA = "#FFE066";

const PRODUTO: ProdutoNaPagina = {
  sku: "101", produto: "101", nome: "Peça", slug: "peca", preco: 100, precoPromocional: null, temEstoque: true,
  fotos: [{ url: "https://fotos.exemplo.com.br/1.jpg", alt: "" }], categoria: null,
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
};

const loja = (logos: Partial<Marca>, principal = ""): Marca =>
  lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001", cores: { principal }, ...logos });
const AMBOS = { logo: NORMAL, logoClaro: CLARO };

function contexto(id: IdDoModelo, marca: Marca, conteudo: Record<string, unknown> = {}) {
  const modelo = MODELOS_PRONTOS[id]!.modelo;
  return montarContexto({
    modelo, modo: "publica", conteudo: { ...modelo.exemplo, ...conteudo }, marca, lugar: { uso: "girumo", loja: "loja-exemplo" },
    escondidas: [], produtos: [PRODUTO], filho: "peca",
    ...(modelo.moldura ? { moldura: { conteudo: modelo.moldura.exemplo, escondidas: [] } } : {}),
  });
}
/** Quais logos o corpo da página mostra. */
function noCorpo(id: IdDoModelo, marca: Marca): string[] {
  const corpo = MODELOS_PRONTOS[id]!.modelo.corpo(contexto(id, marca));
  return [NORMAL, CLARO].filter((logo) => corpo.includes(logo));
}

/** Cabeçalho pintado com a cor principal: segue a cor do texto sobre ela. */
const NA_COR_PRINCIPAL: readonly IdDoModelo[] = ["loja", "produto", "inicio", "catalogo"];
/** Cabeçalho escuro com qualquer cor de marca. */
const SEMPRE_ESCURO: readonly IdDoModelo[] = ["atendimento"];

test("cada modelo × logos da loja × cor principal mostra o logo certo", () => {
  for (const id of MODELOS) {
    for (const [cor, principalEscura] of [["", true], [ESCURA, true], [CLARA, false]] as const) {
      const noEscuro = SEMPRE_ESCURO.includes(id) || (NA_COR_PRINCIPAL.includes(id) && principalEscura);
      const caso = `${id} ${cor || "cor do modelo"}`;
      assert.deepEqual(noCorpo(id, loja(AMBOS, cor)), [noEscuro ? CLARO : NORMAL], `${caso}: os dois`);
      assert.deepEqual(noCorpo(id, loja({ logo: NORMAL }, cor)), [NORMAL], `${caso}: só o normal`);
      assert.deepEqual(noCorpo(id, loja({}, cor)), [], `${caso}: nenhum`);
    }
  }
});

test("só com o logo claro, ele aparece no fundo escuro e o fundo claro fica com o nome", () => {
  assert.equal(logoSobre(loja({ logoClaro: CLARO }), "escuro"), CLARO);
  assert.equal(logoSobre(loja({ logoClaro: CLARO }), "claro"), null);
});

test("atendimento: o logo_claro da página vale mais que o da loja", () => {
  const modelo = MODELOS_PRONTOS.atendimento!.modelo;
  const corpo = modelo.corpo(contexto("atendimento", loja(AMBOS), { logo_claro: { midia: "logodapagina", alt: "" } }));
  assert.ok(corpo.includes("logodapagina"));
  assert.ok(!corpo.includes(CLARO) && !corpo.includes(NORMAL));
});

test("com o ícone da loja, ele toma o lugar do logo só no ícone da aba", () => {
  const marca = loja({ ...AMBOS, icone: "iconedaloja" });
  const html = renderPagina(
    { modelo: MODELOS_PRONTOS.loja!.modelo, contexto: contexto("loja", marca), busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2U" },
  );
  assert.match(html, /<link rel="icon" href="\/_next\/image\?url=%2Fapi%2Fp%2Fmedia%2Ficonedaloja&amp;w=384&amp;q=75"><style/);
  assert.equal(html.split("iconedaloja").length, 2);
  assert.match(renderNaoEncontrada({ marca, inicio: null, nonce: "bm9uY2U" }), /rel="icon" href="[^"]*iconedaloja/);
});

test("sem ícone próprio, ícone, dado da busca, imagem de compartilhar e 404 usam sempre o logo normal", () => {
  for (const id of MODELOS) {
    const modelo = MODELOS_PRONTOS[id]!.modelo;
    const c = contexto(id, loja(AMBOS, ESCURA));
    const busca = buscaPadrao({ modelo, conteudo: {}, marca: c.marca, escondidas: [] });
    const html = renderPagina({ modelo, contexto: c, busca: { ...busca, indexar: true, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } }, { modo: "publica", nonce: "bm9uY2U" });
    const fora = html.replace(/<body>[\s\S]*?(?=<script type="application\/ld\+json"|<\/body>)/, "");
    assert.ok(fora.includes(`rel="icon" href="/_next/image?url=%2Fapi%2Fp%2Fmedia%2F${NORMAL}`), id);
    assert.ok(!fora.includes(CLARO), id);
    assert.ok(!(busca.imagem ?? "").includes(CLARO), id);
  }
  const naoAchou = renderNaoEncontrada({ marca: loja(AMBOS, ESCURA), inicio: null, nonce: "bm9uY2U" });
  assert.ok(naoAchou.includes(NORMAL) && !naoAchou.includes(CLARO));
});

/** O `<img>` do logo como a `main` escrevia: quem não preencheu o campo novo não vê diferença. */
function otimizada(largura: string, resto: string): string {
  const url = (w: number) => `/_next/image?url=%2Fapi%2Fp%2Fmedia%2F${NORMAL}&amp;w=${w}&amp;q=75`;
  const srcset = [384, 640, 828, 1200, 1920].map((w) => `${url(w)} ${w}w`).join(", ");
  return `<img src="${url(384)}" srcset="${srcset}" sizes="${largura}"${resto} alt="Loja Exemplo" decoding="async">`;
}
const SIMPLES = `/_next/image?url=%2Fapi%2Fp%2Fmedia%2F${NORMAL}&amp;w=384&amp;q=75`;
const DO_TOPO = otimizada("90px", ' width="68" height="30"');
const DO_BLOG = otimizada("96px", ' width="364" height="166"');
const COMO_ERA: Record<IdDoModelo, string> = {
  loja: DO_TOPO, produto: DO_TOPO, inicio: DO_TOPO, catalogo: DO_TOPO, blog: DO_BLOG, artigo: DO_BLOG,
  oferta: otimizada("96px", ""),
  texto: `<img src="${SIMPLES}" alt="Loja Exemplo">`,
  "grupo-vip": `<img src="${SIMPLES}" width="364" height="166" alt="">`,
  quiz: `<img class="marca" src="${SIMPLES}" alt="Loja Exemplo">`,
  atendimento: `<img class="logo" src="/api/p/media/${NORMAL}" width="135" height="60" alt="Loja Exemplo" decoding="async">`,
};

test("sem o logo claro, o HTML do logo é o mesmo de antes e o campo vazio não muda a página", () => {
  for (const id of MODELOS) {
    const corpo = (logos: Partial<Marca>) => MODELOS_PRONTOS[id]!.modelo.corpo(contexto(id, loja(logos)));
    assert.ok(corpo({ logo: NORMAL }).includes(COMO_ERA[id]), id);
    assert.equal(corpo({ logo: NORMAL, logoClaro: null }), corpo({ logo: NORMAL }), id);
    assert.equal(corpo({ logo: NORMAL, logoClaro: "" }), corpo({ logo: NORMAL }), id);
  }
});
