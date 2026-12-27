import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { fotosDoConteudo, camposDoModelo, pendencias } from "../campos";
import { montarContexto, type EntradaDoContexto } from "../contexto";
import { lerMarca } from "../marca";
import { modeloInicio } from "../inicio";
import { blocos } from "../partes";
import { buscaPadrao } from "../publicar";
import type { ArtigoNaLista, BlocoRico, Modelo } from "../tipos";
import { modeloArtigo } from "./artigo";
import { blocosDoArtigo, destinoNoTexto } from "./blocos";
import { contarPalavras } from "../rico/blocos";
import { EXEMPLO_DO_ARTIGO } from "./exemplo";
import { modeloBlog } from "./lista";
import { autor } from "./moldura";

const marca = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" });

function contexto(o: Partial<EntradaDoContexto> = {}) {
  return montarContexto({
    modelo: modeloArtigo, modo: "publica", conteudo: EXEMPLO_DO_ARTIGO, marca, lugar: { uso: "principal", loja: "loja-exemplo" },
    escondidas: [], caminho: "/blog/atual", moldura: { conteudo: modeloBlog.exemplo, escondidas: [] },
    ...o,
  });
}

/** O texto do exemplo e a caixa de quem escreve, como saem. O tema e o cabeçalho ficam de fora de propósito. */
const marcaDoTexto = (modo: "publica" | "previa") => {
  const c = contexto({ modo });
  const html = blocosDoArtigo(c, c.conteudo.corpo as BlocoRico[]).html + autor(c.moldura);
  return createHash("sha256").update(html).digest("hex");
};

test("o artigo de exemplo sai byte a byte como antes", () => {
  assert.equal(marcaDoTexto("publica"), "4e9dfc8e5d45893610427ae9c66b0201eb43bdfd199e7391ae1d1a49cd22cde4");
  assert.equal(marcaDoTexto("previa"), "a05622622f0e1b4e9b1a20f70c4c2f280a154aeb5e3b135e7658e5e98a024d74");
});

const p = (texto: string): BlocoRico => ({ tipo: "paragrafo", texto });
const desenharBlocos = (lista: BlocoRico[], o: Partial<EntradaDoContexto> = {}) => blocosDoArtigo(contexto(o), lista).html;

test("link para o WhatsApp da loja: o número vem de Dados da loja", () => {
  assert.equal(
    desenharBlocos([p("[Fale](whatsapp:Ol%C3%A1%20%28oi%29) e [já](whatsapp:)")]),
    '<p><a href="https://wa.me/5511900000001?text=Ol%C3%A1%20(oi)" rel="noopener">Fale</a> e <a href="https://wa.me/5511900000001" rel="noopener">já</a></p>',
  );
  // Codificação quebrada vira link sem mensagem; sem número na loja, só o texto.
  assert.equal(destinoNoTexto(contexto(), "whatsapp:%E0%A4"), "https://wa.me/5511900000001");
  assert.equal(desenharBlocos([p("[Fale](whatsapp:oi)")], { marca: lerMarca({ nome: "Loja Exemplo" }) }), "<p>Fale</p>");
  // O formato antigo segue como estava.
  assert.match(desenharBlocos([p("[x](whatsapp://send?phone=5511900000001)")]), /href="whatsapp:\/\/send\?phone=5511900000001"/);
});

test("fora do artigo o destino do WhatsApp da loja nunca vira href", () => {
  assert.equal(blocos({ t: [p("[Fale](whatsapp:oi)")] }, "t"), "<p>Fale</p>");
  const conteudo = Object.fromEntries(
    Object.entries(modeloInicio.exemplo).map(([id, v]) => [id, typeof v === "string" ? `${v} [Fale](whatsapp:oi)` : v]),
  );
  const c = contexto({ modelo: modeloInicio, conteudo, moldura: null, caminho: "/" });
  const html = modeloInicio.corpo(c);
  assert.match(html, / Fale</, "o texto com marcas perde o link e fica");
  assert.doesNotMatch(html, /href="whatsapp:/);
});

const foto = (o: Partial<Extract<BlocoRico, { tipo: "foto" }>> = {}): BlocoRico => ({ tipo: "foto", foto: { midia: "abc", alt: 'Tabela "de" medidas' }, ...o });

test("foto que abre maior: a imagem vira link para o arquivo, com nome", () => {
  const html = desenharBlocos([foto({ ampliar: true, legenda: "Medidas" })]);
  const href = /<a href="([^"]+)" target="_blank" rel="noopener" aria-label="Abrir a foto maior: Tabela &quot;de&quot; medidas"><img [^>]+><\/a><figcaption>/.exec(html)![1];
  assert.equal(href, "/api/p/media/abc");
  assert.doesNotMatch(desenharBlocos([foto()]), /<a /);
  assert.match(desenharBlocos([foto({ ampliar: true, foto: { midia: "abc", alt: "" } })]), /aria-label="Abrir a foto maior"/);
  const meias = desenharBlocos([foto({ ampliar: true, meia: true }), foto({ meia: true })]);
  assert.match(meias, /<div class="duas"><figure class="rv"><a href=/);
});

test("foto que abre maior, na prévia: o lugar do toque sem endereço", () => {
  const html = desenharBlocos([foto({ ampliar: true })], { modo: "previa" });
  assert.match(html, /<a aria-label="Abrir a foto maior: [^"]+"><img /);
  assert.doesNotMatch(html, /href=/);
});

const FOTO_DO_AUTOR = { midia: "rosto-do-artigo", alt: "Autora de Exemplo" };
const DO_BLOG = { ...modeloBlog.exemplo, autor_foto: { midia: "rosto-do-blog", alt: "Equipe" }, autor_link_texto: "Sobre a loja", autor_link: { tipo: "url", url: "https://loja-exemplo.com.br/sobre" } };
function pagina(extra: Record<string, unknown>, blog: Record<string, unknown> = DO_BLOG) {
  const c = contexto({ conteudo: { titulo: "Meu artigo", corpo: [p("x")], ...extra }, moldura: { conteudo: blog, escondidas: [] } });
  const html = modeloArtigo.corpo(c);
  return { caixa: /<aside class="autor rv"[^>]*>[\s\S]*?<\/aside>/.exec(html)?.[0] ?? "", linha: /<span class="autor-mini">[\s\S]*?<\/span>/.exec(html)![0], c };
}

test("sem nada próprio, a caixa é a do blog, mesmo com outro nome no artigo", () => {
  for (const extra of [{}, { autor: "Autora de Exemplo" }, { autor_texto: "  " }]) {
    const { caixa, c, linha } = pagina(extra);
    assert.equal(caixa, autor(c.moldura).replace(/ data-parte="[^"]*"/, ""));
    assert.match(linha, /rosto-do-blog/);
  }
});

test("autor próprio com outro nome: nada do blog além do rótulo", () => {
  const { caixa, linha } = pagina({ autor: "Autora de Exemplo", autor_texto: "Costuro há anos.\n<b>", autor_foto: FOTO_DO_AUTOR });
  assert.match(caixa, /^<aside class="autor rv" data-parte="fim"><img [^>]*rosto-do-artigo[^>]*><div><small>Autoria<\/small><b>Autora de Exemplo<\/b><p>Costuro há anos.<br>&lt;b&gt;<\/p><\/div><\/aside>$/);
  assert.match(linha, /rosto-do-artigo/);
  assert.doesNotMatch(linha, /rosto-do-blog/);

  const soRotulo = pagina({ autor: "Autora de Exemplo", autor_rotulo: "Convidada" });
  assert.equal(soRotulo.caixa, '<aside class="autor rv" data-parte="fim"><div><small>Convidada</small><b>Autora de Exemplo</b></div></aside>');
  assert.doesNotMatch(soRotulo.linha, /<img/);
});

test("autor próprio com o mesmo nome do blog: o que faltar vem do blog", () => {
  for (const autorDoArtigo of ["", "Equipe da {loja}"]) {
    const { caixa, linha } = pagina({ autor: autorDoArtigo, autor_rotulo: "Revisão" });
    assert.match(caixa, /rosto-do-blog[\s\S]*<small>Revisão<\/small><b>Equipe da Loja Exemplo<\/b><p>Escrevemos [^<]+<\/p><p><a href=[^>]+>Sobre a loja →<\/a><\/p>/);
    assert.match(linha, /rosto-do-blog/);
  }
  const comTexto = pagina({ autor_texto: "Texto deste artigo." });
  assert.match(comTexto.caixa, /rosto-do-blog[\s\S]*<p>Texto deste artigo.<\/p>/);
  assert.doesNotMatch(comTexto.caixa, /Sobre a loja/);
});

test("a caixa própria aparece sem o blog ter autor; sem nome em lugar nenhum, o da loja", () => {
  assert.equal(pagina({ autor_texto: "Só daqui." }, {}).caixa, '<aside class="autor rv" data-parte="fim"><div><b>Loja Exemplo</b><p>Só daqui.</p></div></aside>');
});

test("foto do autor do artigo: conferida como mídia da loja e cobra descrição", () => {
  const conteudo = { ...EXEMPLO_DO_ARTIGO, autor_foto: { midia: "rosto-do-artigo", alt: "" } };
  assert.ok(fotosDoConteudo(camposDoModelo(modeloArtigo), conteudo).some((f) => f.campo === "autor_foto" && f.midia === "rosto-do-artigo"));
  assert.deepEqual(pendencias(modeloArtigo, conteudo, []).filter((x) => x.campo === "autor_foto").map((x) => [x.parte, x.motivo]), [["fim", "sem_descricao"]]);
});

test("o rosto de quem escreveu não vira a imagem da busca do artigo", () => {
  assert.equal(buscaPadrao({ modelo: modeloArtigo, conteudo: { titulo: "x", autor_foto: FOTO_DO_AUTOR }, marca, escondidas: [] }).imagem, null);
});

test("o link da lista mostra a imagem do artigo mais novo; sem artigo, a primeira foto da página; nenhum outro modelo segue os artigos", () => {
  const [novo, velho] = ["novo", "velho"].map((n) => ({
    caminho: `/blog/${n}`, titulo: n, texto: "", categoria: "", autor: "", capa: null, imagemDoLink: `img-${n}`, publicadoEm: "2026-11-01T12:00:00Z", minutos: 1,
  }));
  const imagem = (modelo: Modelo, artigos?: readonly ArtigoNaLista[]) =>
    buscaPadrao({ modelo, conteudo: { titulo: "x", autor_foto: FOTO_DO_AUTOR }, marca, escondidas: [], artigos }).imagem;
  assert.equal(imagem(modeloBlog, [novo, velho]), "img-novo");
  assert.equal(imagem(modeloBlog, [{ ...novo, imagemDoLink: undefined }, velho]), FOTO_DO_AUTOR.midia);
  assert.equal(imagem(modeloBlog, []), FOTO_DO_AUTOR.midia);
  assert.equal(imagem(modeloBlog), FOTO_DO_AUTOR.midia);
  assert.equal(imagem(modeloArtigo, [novo, velho]), null);
});

test("caixa em destaque: a nota com o fundo da marca", () => {
  assert.equal(
    desenharBlocos([{ tipo: "caixa", estilo: "azul", titulo: "Atenção", itens: ["linha"] }]),
    '<aside class="nota azul rv"><b class="t">Atenção</b><p>linha</p></aside>',
  );
});

test("quantidade no cartão: toma o lugar do resumo do produto, escapada", () => {
  const produtos = [{
    sku: "a", produto: "a", nome: "Pacote de Exemplo", slug: "a", preco: 20, precoPromocional: null, temEstoque: true, fotos: [], categoria: null,
    vitrine: { resumo: "Sortido", selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
  }];
  const cartao = (quantidade?: string) => desenharBlocos([{ tipo: "produto", sku: "a", ...(quantidade ? { quantidade } : {}) }], { produtos });
  assert.match(cartao("10 peças <b>"), /<p class="kit-site-qtd">10 peças &lt;b&gt;<\/p>/);
  assert.doesNotMatch(cartao("10 peças"), /Sortido/);
  for (const sem of [cartao(), cartao("  ")]) assert.match(sem, /<p class="kit-site-qtd">Sortido<\/p>/);
  assert.equal(contarPalavras([{ tipo: "produto", sku: "a", quantidade: "10 peças" }]), 2);
});

test("caixa de autor sem foto: o texto ocupa a largura toda", () => {
  assert.ok(modeloArtigo.css.includes(".autor>div:only-child{grid-column:1/-1}"));
});
