import assert from "node:assert/strict";
import { test } from "node:test";

import { camposDoModelo, fotosDoConteudo, pendencias } from "../campos";
import { lerMarca } from "../marca";
import { faltaParaPublicar } from "../publicar";
import { BLOCO } from "../rico/blocos";
import { modeloDeTeste as VAZIO } from "../teste/modelo-de-teste";
import type { Conteudo } from "../tipos";

import {
  continuarLendo, dataDoCampo, datasDoArtigo, diaPorExtenso, diaDoCalendario, minutosDoArtigo, palavrasDoArtigo, relacionadosDoArtigo, resumirArtigos, slugDoTitulo, type ArtigoLido,
} from "./artigos";
import { modeloArtigo } from "./artigo";
import { PARTES_DO_ARTIGO } from "./campos-artigo";

const lido = (caminho: string, o: { data?: string; publicadoEm?: string; publicadaEm?: string; minutos?: number } = {}): ArtigoLido => ({
  caminho,
  campos: {
    titulo: caminho, texto: "Resumo curto", categoria: "Dicas", autor: "",
    capa: { midia: "abc", alt: "capa" }, data: o.data ?? null,
  },
  publicadaEm: o.publicadaEm ?? "2026-10-01T10:00:00.000Z",
  busca: { ...(o.publicadoEm ? { publicado_em: o.publicadoEm } : {}), ...(o.minutos ? { minutos: o.minutos } : {}) },
});

test("a data escrita na página manda; sem ela, o primeiro dia no ar; sem ele, o da versão", () => {
  assert.equal(dataDoCampo("31/10/2026"), "2026-10-31T12:00:00-03:00");
  assert.equal(dataDoCampo("1/2/2026"), "2026-02-01T12:00:00-03:00");
  for (const ruim of ["31/02/2026", "2026-10-31", "1/2/26", "", "ontem"]) assert.equal(dataDoCampo(ruim), null, ruim);
  const publicadaEm = "2026-11-20T10:00:00.000Z";
  assert.equal(datasDoArtigo({ data: "31/10/2026", primeira: "2026-11-01T00:00:00Z", publicadaEm })?.publicadoEm, "2026-10-31T12:00:00-03:00");
  assert.equal(datasDoArtigo({ data: "", primeira: "2026-11-01T00:00:00Z", publicadaEm })?.publicadoEm, "2026-11-01T00:00:00Z");
  assert.deepEqual(datasDoArtigo({ data: "", primeira: null, publicadaEm }), { publicadoEm: publicadaEm, atualizadoEm: publicadaEm });
  // A atualização nunca vem antes da publicação.
  assert.equal(datasDoArtigo({ data: "19/11/2026", primeira: null, publicadaEm })?.atualizadoEm, publicadaEm);
  // Meio-dia que ainda não chegou na hora de publicar: nenhuma data sai no futuro.
  assert.deepEqual(datasDoArtigo({ data: "20/11/2026", primeira: null, publicadaEm }), { publicadoEm: publicadaEm, atualizadoEm: publicadaEm });
  assert.equal(datasDoArtigo({ data: "", primeira: null, publicadaEm: null }), null);
});

test("artigo que veio de outro site: ir ao ar aqui não é mudança; publicar de novo é", () => {
  const primeira = "2026-11-20T10:00:00.000Z";
  const datas = (publicadaEm: string, o: { data?: string; atualizado?: string } = {}) =>
    datasDoArtigo({ data: o.data ?? "29/10/2026", atualizado: o.atualizado, primeira, publicadaEm });
  const veioEm = "2026-10-29T12:00:00-03:00";
  // O `publicado_em` é do servidor e a data da versão, do banco: segundos de diferença.
  assert.deepEqual(datas("2026-11-20T10:00:02.500Z"), { publicadoEm: veioEm, atualizadoEm: veioEm });
  assert.deepEqual(datas("2026-11-25T09:00:00.000Z"), { publicadoEm: veioEm, atualizadoEm: "2026-11-25T09:00:00.000Z" });
  assert.deepEqual(datas("2026-11-20T10:00:02.500Z", { data: "" }), { publicadoEm: primeira, atualizadoEm: primeira });
});

test("a data da última mudança, escrita na página: vale a mais nova, e nunca uma do futuro", () => {
  const primeira = "2026-11-20T10:00:00.000Z";
  const estreia = "2026-11-20T10:00:02.000Z";
  const mudou = (atualizado: string, publicadaEm = estreia) =>
    datasDoArtigo({ data: "29/10/2026", atualizado, primeira, publicadaEm })?.atualizadoEm;
  assert.equal(mudou("12/11/2026"), "2026-11-12T12:00:00-03:00");
  assert.equal(mudou("12/11/2026", "2026-11-25T09:00:00.000Z"), "2026-11-25T09:00:00.000Z");
  for (const ruim of ["", "ontem", "01/01/2026", "21/11/2026"]) assert.equal(mudou(ruim), "2026-10-29T12:00:00-03:00", ruim);
});

test("o dia é o de São Paulo", () => {
  assert.equal(diaPorExtenso("2026-11-01T01:00:00Z"), "31 de outubro de 2026");
  assert.equal(diaDoCalendario("2026-11-01T01:00:00Z"), "2026-10-31");
});

test("mais novo primeiro: dia da publicação, depois o instante do primeiro dia no ar, depois o endereço", () => {
  const lista = resumirArtigos([
    lido("/blog/c", { data: "02/10/2026", publicadoEm: "2026-10-05T10:00:00Z" }),
    lido("/blog/b", { data: "02/10/2026", publicadoEm: "2026-10-05T10:00:00Z" }),
    lido("/blog/a", { data: "02/10/2026", publicadoEm: "2026-10-06T10:00:00Z" }),
    lido("/blog/d", { publicadoEm: "2026-10-09T10:00:00Z" }),
  ]);
  assert.deepEqual(lista.map((a) => a.caminho), ["/blog/d", "/blog/a", "/blog/b", "/blog/c"]);
});

test("o resumo leva título, texto, capa e os minutos gravados; conteúdo estragado não derruba a lista", () => {
  const [a, b] = resumirArtigos([
    lido("/blog/longo", { minutos: 3 }),
    { caminho: "/blog/estragado", campos: { titulo: 3 }, publicadaEm: "2026-01-01T00:00:00Z", busca: { minutos: "muitos" } },
  ]);
  assert.deepEqual(
    { titulo: a.titulo, texto: a.texto, categoria: a.categoria, minutos: a.minutos, capa: a.capa },
    { titulo: "/blog/longo", texto: "Resumo curto", categoria: "Dicas", minutos: 3, capa: { midia: "abc", alt: "capa" } },
  );
  assert.deepEqual([b.titulo, b.minutos], ["", 1]);
});

test("o resumo leva a imagem do link do artigo: a escolhida, ou a capa", () => {
  const imagem = (busca: Record<string, unknown>, campos: Record<string, unknown> = {}) => {
    const a = lido("/blog/x");
    return resumirArtigos([{ ...a, campos: { ...a.campos, ...campos }, busca }])[0]?.imagemDoLink;
  };
  assert.equal(imagem({ imagem: " do-link " }), "do-link");
  for (const vazia of [{}, { imagem: "" }, { imagem: null }, { imagem: 3 }]) assert.equal(imagem(vazia), "abc");
  assert.equal(imagem({}, { capa: { exemplo: "capa.webp" } }), undefined);
  assert.equal(imagem({}, { capa: null }), undefined);
});

test("o resumo leva a última mudança como a página do artigo a mostra: a escrita vale na estreia, e publicar de novo vence", () => {
  const publicadoEm = "2026-11-20T10:00:00.000Z";
  const mudou = (publicadaEm: string, atualizado: string) => {
    const a = lido("/blog/x", { data: "29/10/2026", publicadoEm, publicadaEm });
    return resumirArtigos([{ ...a, campos: { ...a.campos, atualizado } }])[0]?.atualizadoEm;
  };
  assert.equal(mudou("2026-11-20T10:00:02.000Z", ""), "2026-10-29T12:00:00-03:00");
  assert.equal(mudou("2026-11-20T10:00:02.000Z", "12/11/2026"), "2026-11-12T12:00:00-03:00");
  assert.equal(mudou("2026-11-25T09:00:00.000Z", "12/11/2026"), "2026-11-25T09:00:00.000Z");
});

test("os minutos contam o texto, sem as perguntas do fim e sem o resumo", () => {
  const longo = (n: number) => Array.from({ length: n }, () => "palavra").join(" ");
  const conteudo = {
    corpo: [{ tipo: "paragrafo", texto: longo(299) }, { tipo: "pergunta", pergunta: longo(20), resposta: longo(200) }],
    topicos: [{ texto: longo(300) }],
  };
  assert.equal(palavrasDoArtigo(conteudo as Conteudo), 299);
  assert.equal(minutosDoArtigo(conteudo as Conteudo), 1);
});

test("os minutos contam o convite do meio como a página mostra, e não o título das perguntas", () => {
  const corpo = [
    { tipo: "subtitulo", texto: "Um título" }, { tipo: "paragrafo", texto: "uma duas" }, { tipo: "chamada" },
    { tipo: "subtitulo", texto: "Perguntas do fim" }, { tipo: "paragrafo", texto: " " }, { tipo: "pergunta", pergunta: "E o prazo?", resposta: "Cinco dias" },
  ];
  const conta = (o: Record<string, unknown>) => palavrasDoArtigo({ corpo, ...o } as Conteudo);
  const convite = { chamada_titulo: "Quer ajuda?", chamada_texto: "Mande o tamanho", chamada_botao: "Conversar", chamada_botao2: "Ver tudo" };
  assert.equal(conta({}), 4);
  assert.equal(conta({ ...convite, chamada_destino2: { tipo: "pagina", caminho: "/catalogo" } }), 4 + 8);
  // Sem destino o segundo botão não sai; sem título, some o convite inteiro.
  assert.equal(conta(convite), 4 + 6);
  assert.equal(conta({ ...convite, chamada_titulo: " " }), 4);
  // Subtítulo no meio do texto, depois das perguntas ou no fim continua contando.
  assert.equal(palavrasDoArtigo({ corpo: [...corpo, { tipo: "subtitulo", texto: "Mais um título" }] } as Conteudo), 4 + 3);
});

test("continue lendo: até três, nunca o artigo aberto", () => {
  const lista = resumirArtigos(["/blog/a", "/blog/b", "/blog/c", "/blog/d", "/blog/e"].map((c) => lido(c)));
  const outros = continuarLendo(lista, "/blog/b").map((a) => a.caminho);
  assert.equal(outros.length, 3);
  assert.ok(!outros.includes("/blog/b"));
});

test("continue lendo do artigo: primeiro os do mesmo assunto, depois os mais novos de outros", () => {
  const assuntos = ["Vendas", "Estoque", "Vendas", " ESTOQUE ", "Vendas", "estóque", ""];
  // `resumirArtigos` devolve do mais novo para o mais velho: aqui, a ordem dos nomes.
  const lista = assuntos.map((categoria, i) => ({ ...resumirArtigos([lido(`/blog/${i}`)])[0]!, categoria }));
  const de = (caminho: string, categoria: string) => relacionadosDoArtigo(lista, caminho, categoria).map((a) => a.caminho);
  assert.deepEqual(de("/blog/1", "Estoque"), ["/blog/3", "/blog/5", "/blog/0"]);
  assert.deepEqual(de("/blog/3", " estoqué "), ["/blog/1", "/blog/5", "/blog/0"]);
  // Mais de três do mesmo assunto: os três mais novos dele.
  assert.deepEqual(de("/blog/6", "vendas"), ["/blog/0", "/blog/2", "/blog/4"]);
  // Sem assunto, ou sem irmão: os mais novos.
  for (const assunto of ["", "   ", "Frete"]) assert.deepEqual(de("/blog/1", assunto), ["/blog/0", "/blog/2", "/blog/3"], assunto);
});

test("slug do título: sem acento, aspas, emoji nem tag; cabe no endereço", () => {
  assert.equal(slugDoTitulo("Como “precificar” a peça? 🎉 </script>"), "como-precificar-a-peca-script");
  assert.equal(slugDoTitulo("🎉🎉"), "");
  assert.ok(`/blog/${slugDoTitulo("palavra ".repeat(40))}-10`.length <= 120);
  assert.ok(!slugDoTitulo("palavra ".repeat(40)).endsWith("-"));
});

test("o cartão de produto aceita foto própria e uma frase, e a foto é conferida como as outras", () => {
  const bloco = { tipo: "produto", sku: "101", pecas: "30", foto: { midia: "abc", alt: "" }, texto: "Para começar." } as const;
  assert.ok(BLOCO.safeParse(bloco).success);
  assert.deepEqual(fotosDoConteudo(camposDoModelo({ partes: PARTES_DO_ARTIGO }), { corpo: [bloco] }), [{ campo: "corpo.0.foto", midia: "abc" }]);
  const exemplo = { titulo: "T", texto: "R", corpo: [{ ...bloco, foto: { exemplo: "peca.svg" } }] };
  assert.deepEqual(
    pendencias({ ...VAZIO, partes: PARTES_DO_ARTIGO }, exemplo, []).map((p) => [p.campo, p.motivo]),
    [["corpo.0", "exemplo"]],
  );
});

test("data que não é data, ou dia que ainda não veio, trava publicar com a instrução", () => {
  const falta = (data: string) =>
    faltaParaPublicar({
      modelo: modeloArtigo, conteudo: { titulo: "T", texto: "R", corpo: [{ tipo: "paragrafo", texto: "x" }], data },
      confirmadas: [], escondidas: [], marca: lerMarca({}), grupos: {}, chats: [], caminhos: [],
    }).filter((f) => f.campo === "data");
  assert.deepEqual(falta(""), []);
  assert.deepEqual(falta("1/2/2026"), []);
  const hoje = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date());
  assert.deepEqual(falta(hoje), []);
  for (const ruim of ["ontem", "31/02/2026", "01/01/2999"]) {
    const [f] = falta(ruim);
    assert.equal(f?.motivo, "invalido", ruim);
    assert.match(f.aviso!, /dd\/mm\/aaaa|já passou/, ruim);
  }
});
