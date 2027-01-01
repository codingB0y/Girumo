import assert from "node:assert/strict";
import { test } from "node:test";

import { feedDoBlog } from "./blog/feed";
import { mesDeAgora, montarContexto, type EntradaDoContexto } from "./contexto";
import { lerMarca } from "./marca";
import { MODELOS_PRONTOS } from "./registro";
import { lerBusca } from "./rota-publica";
import type { ArtigoNaLista, ProdutoNaPagina } from "./tipos";

const PRODUTO: ProdutoNaPagina = {
  sku: "101", produto: "p1", nome: "Conjunto", slug: "conjunto", preco: 100, precoPromocional: null, temEstoque: true, fotos: [], categoria: "Conjuntos",
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
};

test("o mês é o de Brasília, inclusive nas três primeiras horas UTC do dia 1º", () => {
  assert.equal(mesDeAgora(new Date("2027-01-01T02:59:00Z")), "dezembro de 2026");
  assert.equal(mesDeAgora(new Date("2027-01-01T03:00:00Z")), "janeiro de 2027");
});

for (const [id, campo] of [["loja", "nota_preco"], ["inicio", "nota_preco"], ["catalogo", "nota"]] as const) {
  test(`${id}: {mes} na observação dos preços vira o mês de hoje; sem a marca, o texto não muda`, () => {
    const { modelo } = MODELOS_PRONTOS[id]!;
    const desenhar = (texto: string) => modelo.corpo(montarContexto({
      modelo, modo: "publica", conteudo: { ...modelo.exemplo, [campo]: texto }, marca: lerMarca({ nome: "Loja Exemplo" }),
      lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos: [PRODUTO],
    }));
    assert.ok(desenhar("Preços de {mes}. Podem mudar.").includes(`Preços de ${mesDeAgora()}. Podem mudar.`));
    assert.match(desenhar("Preços de hoje."), /Preços de hoje\./);
  });
}

const marca = lerMarca({ nome: "Loja Exemplo", whatsapp: "11999990000" });
const artigo = MODELOS_PRONTOS.artigo!.modelo;
const blog = MODELOS_PRONTOS.blog!.modelo;
const noBlog = (o: Pick<EntradaDoContexto, "modelo" | "conteudo"> & Partial<EntradaDoContexto>) => montarContexto({
  modo: "publica", marca, lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], url: "https://loja-exemplo.test/blog/a",
  moldura: { conteudo: blog.exemplo, escondidas: [] }, ...o,
});
const em = (onde: string, mes = mesDeAgora()) => `${onde} de ${mes}`;
const SEM_MARCA = /\{mes\}|%7Bmes%7D/i;

test("artigo: {mes} vira o mês em cada texto da página, no que a busca lê e na mensagem do WhatsApp", () => {
  const aqui = (onde: string) => em(onde, "{mes}");
  const c = noBlog({
    modelo: artigo,
    conteudo: {
      titulo: aqui("Título"), texto: aqui("Resumo"), sub: aqui("Abertura"), resumo_titulo: aqui("Pontos"), topicos: [{ texto: aqui("Ponto") }],
      corpo: [
        { tipo: "paragrafo", texto: `**${aqui("Parágrafo")}** e [fale](whatsapp:${encodeURIComponent(aqui("Mensagem"))})` },
        { tipo: "subtitulo", texto: aqui("Subtítulo") },
        { tipo: "lista", itens: [aqui("Item")] },
        { tipo: "tabela", cabecalho: [aqui("Coluna"), "B"], linhas: [[aqui("Célula"), "b"]] },
        { tipo: "caixa", estilo: "nota", titulo: aqui("Caixa"), itens: [aqui("Linha")] },
        { tipo: "foto", foto: { midia: "foto_1", alt: aqui("Descrição") }, legenda: aqui("Legenda") },
        { tipo: "pergunta", pergunta: aqui("Pergunta"), resposta: aqui("Resposta") },
        { tipo: "chamada" },
      ],
      chamada_titulo: aqui("Chamada"), chamada_texto: aqui("Convite"), chamada_botao: aqui("Botão"), nota: aqui("Nota"),
    },
  });
  const html = artigo.corpo(c);
  const busca = JSON.stringify(artigo.dadosDaBusca!(c));
  for (const onde of [
    "Título", "Abertura", "Pontos", "Ponto", "Parágrafo", "Subtítulo", "Item", "Coluna", "Célula", "Caixa", "Linha", "Descrição", "Legenda", "Pergunta", "Resposta",
    "Chamada", "Convite", "Botão", "Nota",
  ]) assert.ok(html.includes(em(onde)), onde);
  assert.ok(html.includes(encodeURIComponent(em("Mensagem"))), "mensagem do link");
  for (const onde of ["Título", "Resumo", "Pergunta", "Resposta"]) assert.ok(busca.includes(em(onde)), `busca: ${onde}`);
  assert.doesNotMatch(html + busca, SEM_MARCA);
});

test("o artigo na lista do blog e no feed, e o título e a descrição da página na busca, dizem o mês", () => {
  const naLista: ArtigoNaLista = {
    caminho: "/blog/a", titulo: em("Título", "{mes}"), texto: em("Resumo", "{mes}"), categoria: em("Assunto", "{mes}"), autor: "", capa: null,
    publicadoEm: "2026-10-31T12:00:00-03:00", minutos: 1,
  };
  const lista = blog.corpo(noBlog({ modelo: blog, conteudo: blog.exemplo, artigos: [naLista] }));
  for (const onde of ["Título", "Resumo", "Assunto"]) assert.ok(lista.includes(em(onde)), `lista: ${onde}`);
  const feed = feedDoBlog({ site: "https://loja-exemplo.test", blog: "/blog", titulo: "Blog", descricao: "", marca, artigos: [naLista], publicadaEm: null });
  assert.ok(feed.includes(`<title>${em("Título")}</title>`) && feed.includes(`<summary>${em("Resumo")}</summary>`));

  const daBusca = (escrita: Record<string, unknown>) =>
    lerBusca(escrita, artigo, { titulo: naLista.titulo, texto: naLista.texto }, marca, [], "https://loja-exemplo.test/blog/a");
  assert.deepEqual([daBusca({}).titulo, daBusca({}).descricao], [em("Título"), em("Resumo")], "sem nada escrito, os do artigo");
  const escrita = daBusca({ titulo: em("Busca", "{mes}"), descricao: em("Descrição", "{mes}") });
  assert.deepEqual([escrita.titulo, escrita.descricao], [em("Busca"), em("Descrição")]);
  assert.doesNotMatch(lista + feed, SEM_MARCA);
});
