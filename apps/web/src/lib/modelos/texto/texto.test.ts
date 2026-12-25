import assert from "node:assert/strict";
import { test } from "node:test";

import { avisosDaPublicacao } from "../avisos";
import { camposDoTeste } from "../teste-ab/campos";
import { camposDoModelo, conteudoSeguro, esquemaDoModelo, pendencias } from "../campos";
import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { faltaParaPublicar } from "../publicar";
import { modeloPronto } from "../registro";
import { renderPagina } from "../render";
import type { BlocoRico, Conteudo, Marca, ModoDaPagina } from "../tipos";

// Dados inventados (repo público).
const modelo = modeloPronto("texto")!.modelo;
const COMPLETA = lerMarca({ nome: "Loja Exemplo", cnpj: "11222333000181", endereco: "Rua Exemplo, 10, Centro" });
const SEM_DADOS = lerMarca({ nome: "Loja Exemplo" });
const CHEIO: Conteudo = { ...modelo.exemplo, contato: "contato@loja-exemplo.com.br", razao_social: "Loja Exemplo Ltda" };

function corpo(conteudo: Conteudo, marca: Marca = COMPLETA, modo: ModoDaPagina = "publica", publicadaEm?: string): string {
  const contexto = montarContexto({
    modelo, modo, conteudo, marca, lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
    ...(publicadaEm ? { datas: { publicadoEm: publicadaEm, atualizadoEm: publicadaEm } } : {}),
  });
  return modelo.corpo(contexto);
}

const faltas = (conteudo: Conteudo, marca: Marca, confirmadas: string[] = ["corpo"]) =>
  faltaParaPublicar({ modelo, conteudo, confirmadas, escondidas: [], marca, grupos: {}, chats: [], caminhos: ["/"] });

test("o modelo está no registro, sem sacola e sem script", () => {
  assert.equal(modelo.nome, "Página de texto");
  assert.equal(modelo.semSacola, true);
  assert.equal(modelo.script, null);
});

test("as marcas do título e do texto viram os dados da loja", () => {
  const html = corpo({ ...CHEIO, titulo: "Política da {loja}" }, COMPLETA, "publica", "2026-03-05T15:00:00Z");
  assert.match(html, /<h1>Política da Loja Exemplo<\/h1>/);
  assert.match(html, /Atualizada em 05\/03\/2026\./);
  assert.match(html, /Loja Exemplo Ltda, CNPJ 11\.222\.333\/0001-81\. Rua Exemplo, 10, Centro\./);
  assert.match(html, /contato@loja-exemplo\.com\.br/);
  assert.doesNotMatch(html, /\{(loja|razao|cnpj|endereco|contato|data)\}/);
});

test("o valor de uma marca não vira formatação nem HTML", () => {
  const html = corpo({ ...CHEIO, contato: "[x](https://loja-exemplo.com.br/x) **<b>**" });
  assert.doesNotMatch(html, /href="https:\/\/loja-exemplo\.com\.br\/x"|<b>\*|<strong>/);
  assert.match(html, /&lt;b&gt;/);
});

test("o e-mail de contato sai como link; telefone e contato dentro de um link da loja, não", () => {
  const com = (contato: string, texto: string) => corpo({ ...CHEIO, contato, corpo: [{ tipo: "paragrafo", texto }] });
  const EMAIL = "contato@loja-exemplo.com.br";
  assert.match(com(EMAIL, "Fale com {contato}."), /Fale com <a [^>]*href="mailto:contato@loja-exemplo\.com\.br"[^>]*>contato@loja-exemplo\.com\.br<\/a>\./);
  assert.match(com("(11) 90000-0001", "Fale com {contato}."), /<p>Fale com \(11\) 90000-0001\.<\/p>/);
  // A loja já fez o link: um dentro do outro quebraria os dois.
  assert.match(com(EMAIL, "[Escreva para {contato}](https://loja-exemplo.com.br/fale)"),
    /<p><a href="https:\/\/loja-exemplo\.com\.br\/fale"[^>]*>Escreva para contato@loja-exemplo\.com\.br<\/a><\/p>/);
});

test("sem o dado, a prévia mostra a marca e a página no ar não esconde a frase", () => {
  assert.match(corpo(modelo.exemplo, SEM_DADOS, "previa"), /CNPJ \{cnpj\}/);
  assert.match(corpo(modelo.exemplo, SEM_DADOS), /CNPJ \(não informado\)/);
});

test("texto que cita um dado vazio trava a publicação e diz o que falta", () => {
  const achadas = faltas(modelo.exemplo, SEM_DADOS);
  const avisos = achadas.map((f) => [f.campo.replace(/\.\d+$/, ".N"), f.aviso]);
  assert.deepEqual(avisos, [
    ["contato", "Preencha o contato: o texto usa {contato}."],
    ["corpo.N", "Preencha o CNPJ e o endereço em Dados da loja: o texto usa {cnpj} e {endereco}."],
    ["razao_social", "Preencha a razão social: o texto usa {razao}."],
  ]);
  assert.ok(achadas.every((f) => !f.confirmar), "não dá para publicar só marcando");
  assert.equal(new Set(achadas.map((f) => f.campo)).size, achadas.length, "um campo por falta");
  assert.deepEqual(faltas(CHEIO, COMPLETA), []);
  // Marca no título também conta.
  assert.deepEqual(faltas({ ...CHEIO, titulo: "Trocas {cnpj}" }, SEM_DADOS).filter((f) => f.campo === "titulo").length, 1);
});

test("o texto pede para confirmar que é o que a loja faz", () => {
  const [falta, ...resto] = faltas(CHEIO, COMPLETA, []);
  assert.deepEqual(resto, []);
  assert.equal(falta.campo, "corpo");
  assert.equal(falta.confirmar, "corpo");
  assert.equal(falta.confirmacao, "É isto mesmo que a minha loja faz");
  assert.equal(pendencias(modelo, CHEIO, ["corpo"]).length, 0);
});

test("o texto aceita só parágrafo, subtítulo, lista, tabela, citação e pergunta", () => {
  const blocos: BlocoRico[] = [
    { tipo: "paragrafo", texto: "a" }, { tipo: "subtitulo", texto: "b" }, { tipo: "lista", itens: ["c"] },
    { tipo: "tabela", cabecalho: ["d"], linhas: [["e"]] }, { tipo: "citacao", texto: "f" }, { tipo: "pergunta", pergunta: "g?", resposta: "h" },
  ];
  assert.ok(esquemaDoModelo(modelo).safeParse({ corpo: blocos }).success);
  const html = corpo({ titulo: "T", corpo: blocos });
  for (const esperado of ["<p>a</p>", "<h2>b</h2>", "<li>c</li>", "<th>d</th>", "<td>e</td>", "<blockquote>f", "<h3>g?</h3><p>h</p>"]) {
    assert.ok(html.includes(esperado), esperado);
  }
  const fora: BlocoRico[] = [{ tipo: "foto", foto: null }, { tipo: "produto", sku: "" }, { tipo: "chamada" }];
  for (const b of fora) assert.ok(!esquemaDoModelo(modelo).safeParse({ corpo: [b] }).success, b.tipo);
  assert.deepEqual(conteudoSeguro(modelo, { corpo: [...fora, blocos[0]] }).corpo, [blocos[0]]);
});

test("o rodapé tem razão social, CNPJ, endereço, o link escolhido e as políticas", () => {
  const marca = lerMarca({
    nome: "Loja Exemplo", cnpj: "11222333000181", endereco: "Rua Exemplo, 10",
    politicas: [{ nome: "Trocas", url: "/trocas" }],
  });
  const html = corpo({ ...CHEIO, rodape_texto: "Fale conosco", rodape_destino: { tipo: "url", url: "https://loja-exemplo.com.br/fale" } }, marca);
  const pe = html.slice(html.indexOf("<footer"));
  assert.match(pe, /<b>Loja Exemplo Ltda<\/b> · CNPJ 11\.222\.333\/0001-81/);
  assert.match(pe, /Rua Exemplo, 10/);
  assert.match(pe, /href="https:\/\/loja-exemplo\.com\.br\/fale"[^>]*>Fale conosco/);
  assert.match(pe, /href="\/s\/loja-exemplo\/trocas">Trocas/);
});

test("o topo leva ao Início, ou para onde a loja escolher; sem logo, o nome", () => {
  assert.match(corpo(CHEIO), /<header[^>]*>[\s\S]*href="\/s\/loja-exemplo"[^>]*>Loja Exemplo<\/a>[\s\S]*<\/header>/);
  assert.match(corpo({ ...CHEIO, topo_destino: { tipo: "pagina", caminho: "/trocas" } }), /<header[^>]*>[\s\S]*href="\/s\/loja-exemplo\/trocas"/);
});

test("depois de publicar, avisa quando nenhuma política leva à página", () => {
  const conteudo = conteudoSeguro(modelo, CHEIO);
  const dados = (politicas: string[]) => ({
    paginas: [], redirecionamentos: { "/antigo": "/texto" }, produtos: null, produtosDoLink: null, whatsapp: false,
    pagina: "/texto", politicas,
  });
  const de = (politicas: string[]) => avisosDaPublicacao({ modelo, conteudo, escondidas: [] }, dados(politicas));
  const [aviso] = de(["/trocas"]);
  assert.match(aviso.texto, /Dados da loja > Políticas.*\/texto/);
  assert.equal(aviso.link?.href, "/painel/pages/site/dados");
  for (const url of ["/texto", "/antigo", "https://loja-exemplo.com.br/texto"]) assert.deepEqual(de([url]), [], url);
});

test("o HTML passa sem style= e os campos são os do contrato", () => {
  assert.deepEqual(camposDoModelo(modelo).map((c) => c.id), [
    "topo_destino", "titulo", "atualizada", "contato", "corpo", "razao_social", "rodape_texto", "rodape_destino",
  ]);
  const contexto = montarContexto({ modelo, modo: "publica", conteudo: CHEIO, marca: COMPLETA, lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [] });
  const html = renderPagina(
    { modelo, contexto, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2U" },
  );
  assert.doesNotMatch(html, / style=|<script/);
});

test("página de texto não entra em teste A/B: a variação poderia citar um dado vazio", () => {
  assert.equal(camposDoTeste(modelo, []).ok, false);
});

test("o endereço sai numa linha só, no rodapé e na marca", () => {
  const marca = lerMarca({ nome: "Loja Exemplo", cnpj: "11222333000181", endereco: "Rua Exemplo, 10\nCentro\nCidade Exemplo" });
  const html = corpo(CHEIO, marca);
  assert.equal(html.match(/Rua Exemplo, 10, Centro, Cidade Exemplo/g)?.length, 2);
  assert.doesNotMatch(html, /10\s*\n/);
});

test("o rodapé não mostra a política que aponta para a própria página", () => {
  const marca = lerMarca({
    nome: "Loja Exemplo",
    politicas: [
      { nome: "Esta", url: "/texto" }, { nome: "Inteira", url: "https://loja-exemplo.com.br/texto" },
      { nome: "De fora", url: "https://outro.exemplo.com.br/texto" }, { nome: "Trocas", url: "/trocas" },
    ],
  });
  const contexto = montarContexto({
    modelo, modo: "publica", conteudo: CHEIO, marca, lugar: { uso: "principal", loja: "loja-exemplo" }, escondidas: [],
    caminho: "/texto", url: "https://loja-exemplo.com.br/texto",
  });
  const pe = modelo.corpo(contexto).split("<footer")[1]!;
  assert.doesNotMatch(pe, />Esta<|>Inteira</);
  assert.match(pe, />De fora<[\s\S]*>Trocas</);
});

test("o desenho: letra e cores do Grupo VIP, e o tom escuro tirado da cor da loja", () => {
  for (const parte of [
    'url("/fonts/bio/lexend/lexend-latin.woff2")', '--f:"Lexend","Segoe UI"', "-webkit-font-smoothing:antialiased",
    "--marca-principal:#2349D7", "--marca-destaque:#FBBB2D", "--marca-texto:#121F4F", "--noite:oklch(0.22 0.13 268)", "--pe:oklch(0.8 0.05 265)",
    "--noite:oklch(from var(--m) 0.22 calc(c*.591) calc(h + 2))", "header{height:77px", "display:inline-block",
  ]) assert.ok(modelo.css.includes(parte), parte);
  assert.doesNotMatch(modelo.css, /footer p\{margin:0\}/);
});
