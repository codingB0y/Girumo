import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { modeloArtigo } from "@/lib/modelos/blog/artigo";
import { camposDoModelo } from "@/lib/modelos/campos";
import { modeloQuiz } from "@/lib/modelos/quiz";
import { modeloDeTeste } from "@/lib/modelos/teste/modelo-de-teste";
import type { Campo, Conteudo } from "@/lib/modelos/tipos";

import { PainelDoLink } from "./area-marcada";
import { CamposDaParte } from "./campos";
import { itensDoBloco } from "./campo-rico";
import { dadosDosAvisos, lerRespostaDosProdutos, type Formulario, produtosDaPrevia, type ProdutoDoEditor } from "./formulario";

const CAMPANHA = "11111111-1111-4111-8111-111111111111";
const PRODUTO = (sku: string, nome: string, over: Partial<ProdutoDoEditor> = {}) =>
  ({
    sku, nome, slug: nome.toLowerCase().replaceAll(" ", "-"), preco: 100, precoPromocional: null, temEstoque: true, categoria: null,
    fotos: [], vitrine: { visivel: true, nome: null, fotos: [] }, ...over,
  }) as ProdutoDoEditor;

const FORM: Formulario = {
  conteudo: {},
  produtosFalharam: false,
  recarregarProdutos: () => {},
  modeloId: "grupo-vip",
  campanhas: [{ id: CAMPANHA, nome: "Grupo de Natal", slug: "natal" }],
  chats: [{ id: "chat_publico_1", nome: "Chat da loja" }],
  paginas: [{ caminho: "/contato", nome: "Contato", modelo: "oferta", situacao: "no_ar" }],
  produtos: [PRODUTO("sku-1", "Conjunto azul"), PRODUTO("sku-2", "Vestido"), PRODUTO("sku-3", "Oculto", { ativo: false })],
  erros: new Map(),
  avisos: { paginas: [], redirecionamentos: {}, produtos: null, produtosDoLink: null, whatsapp: true },
  aplicar: () => {},
};

function html(campos: readonly Campo[], conteudo: Conteudo, over: Partial<Formulario> = {}): string {
  return renderToStaticMarkup(createElement(CamposDaParte, { campos, conteudo, form: { ...FORM, ...over } }));
}
const todos = camposDoModelo(modeloDeTeste);
const um = (id: string) => todos.filter((c) => c.id === id);

test("desenha todos os campos do modelo, com o nome de cada um", () => {
  const h = html(todos, modeloDeTeste.exemplo);
  for (const c of todos) assert.ok(h.includes(c.nome), c.nome);
});

test("texto: {loja} cru, contador ligado ao campo, dica uma vez, opcional e promessa", () => {
  const h = html(um("titulo"), { titulo: "Moda na {loja}" });
  assert.match(h, /<textarea[^>]*id="campo-titulo"[^>]*>Moda na \{loja\}<\/textarea>/);
  assert.match(h, /maxLength="80"/i);
  assert.match(h, /aria-describedby="campo-titulo-contador"/);
  assert.match(h, /id="campo-titulo-contador"[^>]*>14 de 80</);
  assert.equal(h.match(/\{loja\} vira o nome da loja\./g)?.length, 1);
  assert.match(html(um("apoio"), {}), /<textarea[^>]*id="campo-apoio"/);
  assert.match(html(um("apoio"), {}), /\(opcional\)/);
  assert.doesNotMatch(html(um("apoio"), {}), /vira o nome da loja/);
  assert.match(html(um("beneficios"), modeloDeTeste.exemplo), /Vai pedir sua confirmação ao publicar\./);
});

test("a dica de cada marca sai uma vez, só se o texto usa a marca, e não repete a do próprio campo", () => {
  const dicas = (h: string) => h.match(/\{\w+\} vira [^.]+\./g) ?? [];
  const artigo = (id: string) => camposDoModelo(modeloArtigo).filter((c) => c.id === id);
  assert.deepEqual(dicas(html([...um("titulo"), ...um("apoio")], { titulo: "{loja}, {mes}", apoio: "{mes}" })), ["{loja} vira o nome da loja.", "{mes} vira o mês de hoje."]);
  assert.deepEqual(dicas(html(um("titulo"), { titulo: "Preços de {mes}" })), ["{mes} vira o mês de hoje."]);
  assert.deepEqual(dicas(html(artigo("corpo"), { corpo: [{ tipo: "lista", itens: ["Preços de {mes}"] }] })), ["{mes} vira o mês de hoje."]);
  const nota = html(artigo("nota"), { nota: "Preços de {mes}" });
  assert.deepEqual(dicas(nota), []);
  assert.match(nota, /\{mes\} é o mês de hoje\./);
});

test("texto com marcas: os botões de negrito, itálico e link, um rótulo só, e o erro ligado à caixa", () => {
  const campo = camposDoModelo(modeloArtigo).filter((c) => c.id === "sub");
  const h = html(campo, { sub: "**oi**" }, { erros: new Map([["sub", "Esse link não é aceito."]]) });
  assert.match(h, /<textarea[^>]*id="campo-sub"[^>]*>\*\*oi\*\*<\/textarea>/);
  assert.match(h, /aria-describedby="campo-sub-contador campo-sub-erro"/);
  assert.match(h, /aria-invalid="true"/);
  assert.equal(h.match(/<label[^>]*for="campo-sub"/g)?.length, 1);
  for (const botao of ["Negrito", "Itálico", "Link"]) assert.match(h, new RegExp(`>${botao}</button>`), botao);
});

test("erro do campo fica junto dele", () => {
  const h = html(um("titulo"), { titulo: "x" }, { erros: new Map([["titulo", "Até 80 caracteres."]]) });
  assert.match(h, /aria-invalid="true"/);
  assert.match(h, /aria-describedby="campo-titulo-contador campo-titulo-erro"/);
  assert.match(h, /id="campo-titulo-erro"[^>]*>Até 80 caracteres\.</);
});

test("liga e escolha", () => {
  assert.match(html(um("mostrar_selo"), { mostrar_selo: true }), /<input[^>]*type="checkbox"[^>]*checked=""/);
  const h = html(um("alinhamento"), { alinhamento: "centro" });
  assert.match(h, /<option value="centro" selected="">No centro</);
  assert.match(h, />À esquerda</);
});

test("campanha e chat: lista da resposta, Nenhum quando opcional e onde criar quando vazia", () => {
  assert.match(html(um("campanha"), {}), />Nenhuma<\/option>.*>Grupo de Natal</);
  assert.match(html(um("chat"), {}), />Nenhum<\/option>.*>Chat da loja</);
  assert.match(html(um("campanha"), {}, { campanhas: [] }), /href="\/painel\/campanhas"/);
  assert.match(html(um("chat"), {}, { chats: [] }), /href="\/painel\/chat-do-site"/);
});

test("link: os cinco tipos e o campo que acompanha cada um", () => {
  const h = html(um("botao"), modeloDeTeste.exemplo);
  for (const nome of ["Página da loja", "Grupo de uma campanha", "WhatsApp da loja", "Produto", "Outro endereço"]) {
    assert.ok(h.includes(nome), nome);
  }
  assert.match(h, /<option value="\/contato" selected="">/);
  assert.match(html(um("botao"), { botao: { tipo: "grupo", campanha: CAMPANHA } }), /selected="">Grupo de Natal</);
  assert.match(html(um("botao"), { botao: { tipo: "whatsapp", mensagem: "Oi" } }), /<textarea[^>]*maxLength="300"[^>]*>Oi</i);
  assert.match(html(um("botao"), { botao: { tipo: "produto", slug: "vestido" } }), /<option value="vestido" selected="">/);
  assert.match(html(um("botao"), { botao: { tipo: "url", url: "https://loja-exemplo.com.br" } }), /type="url"[^>]*value="https:\/\/loja-exemplo\.com\.br"/);
});

const RESPOSTA = {
  pagina: { caminho: "/esta" },
  paginas: [
    { caminho: "/esta", nome: "Esta", situacao: "rascunho" },
    { caminho: "/contato", nome: "Contato", situacao: "rascunho" },
  ],
  redirecionamentos: { "/fale-conosco": "/contato" },
  marca: { whatsapp: null },
} as unknown as Parameters<typeof dadosDosAvisos>[0];

test("botão para página fora do ar avisa no campo, ligado ao controle; para a própria página, não", () => {
  const avisos = dadosDosAvisos(RESPOSTA, null, false);
  const h = html(um("botao"), { botao: { tipo: "pagina", caminho: "/contato" } }, { avisos });
  assert.match(h, /id="campo-botao-aviso"[^>]*>“Contato” ainda não está no ar\./);
  // "Ir para o campo" põe o foco no primeiro controle.
  for (const id of ["campo-botao", "campo-botao-destino"]) assert.match(h, new RegExp(`<select id="${id}"[^>]*aria-describedby="campo-botao-aviso"`));
  assert.doesNotMatch(h, /aria-invalid="true"/);
  const comErro = html(um("botao"), { botao: { tipo: "pagina", caminho: "/contato" } }, { avisos, erros: new Map([["botao", "Escolha uma das opções."]]) });
  assert.match(comErro, /aria-describedby="campo-botao-aviso campo-botao-erro"/);
  assert.doesNotMatch(html(um("botao"), { botao: { tipo: "pagina", caminho: "/esta" } }, { avisos }), /-aviso"/);
  assert.match(html(um("botao"), { botao: { tipo: "pagina", caminho: "/fale-conosco" } }, { avisos }), /“Contato” ainda não está no ar/);
});

test("produtos: o aviso sai do catálogo que o editor carregou; carregando ou com falha, nada", () => {
  const lista = [PRODUTO("sku-1", "Conjunto azul"), PRODUTO("sku-3", "Oculto", { ativo: false }), PRODUTO("sku-4", "Saia", { temEstoque: false })];
  const com = (produtos: ProdutoDoEditor[] | null, falharam = false) =>
    html(um("produtos"), { produtos: ["sku-1", "sku-3", "sku-4"] }, { produtos, avisos: dadosDosAvisos(RESPOSTA, produtos, falharam) });
  assert.match(com(lista), /id="campo-produtos-aviso"[^>]*>“Oculto”: escondido ou fora do catálogo\. Não aparece na página\.<\/p>/);
  assert.match(com(lista), /<div[^>]*aria-describedby="campo-produtos-aviso"[^>]*id="campo-produtos"/);
  assert.doesNotMatch(com(null), /-aviso"/);
  assert.doesNotMatch(com([], true), /-aviso"/);
});

test("foto de exemplo: miniatura com selo, descrição, escolher e remover, sem foco", () => {
  const h = html(um("foto_capa"), modeloDeTeste.exemplo);
  assert.match(h, /<img[^>]*src="\/modelos\/grupo-vip\/capa\.webp"/);
  assert.match(h, /aspect-ratio:0\.8/);
  assert.match(h, />exemplo</);
  assert.match(h, /Peças dobradas/);
  assert.match(h, /Trocar foto/);
  assert.match(h, /Remover/);
  assert.match(h, /<input[^>]*type="file"[^>]*accept="image\/png,image\/jpeg,image\/webp"/);
  assert.doesNotMatch(h, /capture=|role="application"|Falta a descrição/);
});

test("foto vazia: só escolher", () => {
  const h = html(um("foto_capa"), {});
  assert.match(h, /Escolher foto/);
  assert.doesNotMatch(h, /Remover|<img/);
});

test("foto da loja: foco na miniatura, corte na proporção e descrição obrigatória", () => {
  const h = html(um("foto_capa"), { foto_capa: { midia: "abc123", foco: { x: 0.25, y: 0.75 }, alt: "" } });
  assert.match(h, /src="\/_next\/image\?url=%2Fapi%2Fp%2Fmedia%2Fabc123&amp;w=384/);
  assert.match(h, /object-position:25% 75%/);
  assert.match(h, /role="application"/);
  assert.match(h, />Descrição da foto</);
  assert.match(h, /<input[^>]*maxLength="500"/i);
  assert.match(h, />Usar: Foto da capa</);
  assert.match(h, /Falta a descrição: sem ela a página não publica\./);
  const cheia = html(um("foto_capa"), { foto_capa: { midia: "abc123", alt: "Fachada" } });
  assert.match(cheia, /value="Fachada"/);
  assert.doesNotMatch(cheia, /Falta a descrição/);
});

test("foto sem corte: inteira, sem proporção e sem foco", () => {
  const c = um("foto_capa")[0] as Extract<Campo, { tipo: "foto" }>;
  const h = html([{ ...c, semCorte: true }], { foto_capa: { midia: "abc123", alt: "Conversa" } });
  assert.match(h, /object-contain/);
  assert.doesNotMatch(h, /role="application"|aspect-ratio|object-cover/);
});

test("vídeo: campo de link, aviso de que o arquivo não vem para cá e capa", () => {
  const vazio = html(um("video"), {});
  assert.match(vazio, /<input[^>]*id="campo-video"[^>]*type="url"/);
  assert.match(vazio, /não recebe arquivo de vídeo/);
  assert.doesNotMatch(vazio, /<img|role="alert"/);
  const h = html(um("video"), { video: "https://youtu.be/dQw4w9WgXcQ" });
  assert.match(h, /value="https:\/\/youtu\.be\/dQw4w9WgXcQ"/);
  assert.match(h, /src="https:\/\/i\.ytimg\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg"/);
  assert.match(html(um("video"), { video: "https://vimeo.com/123456" }), /Vídeo do Vimeo/);
  const recusado = html(um("video"), { video: "https://loja-exemplo.com.br/pagina" });
  assert.match(recusado, /role="alert"/);
  assert.match(recusado, /https:\/\/www\.youtube\.com\/watch\?v=XXXXXXXXXXX/);
});

test("produtos: ordem escolhida, fora do catálogo, ocultos não aparecem e lista vazia", () => {
  const h = html(um("produtos"), { produtos: ["sku-2", "sku-9"] });
  assert.match(h, /Vestido[\s\S]*sku-9[\s\S]*fora do catálogo/);
  assert.match(h, /aria-label="Tirar sku-9"/);
  assert.match(h, /aria-label="Subir sku-9"/);
  assert.match(h, /Conjunto azul/);
  assert.doesNotMatch(h, /Oculto/);
  assert.match(html(um("produtos"), {}, { produtos: [] }), /Nenhum produto para escolher ainda\./);
  assert.match(html(um("produtos"), {}, { produtos: null }), /Carregando produtos…/);
});

test("produtos: no máximo, o que não está marcado fica travado", () => {
  const c = um("produtos")[0] as Extract<Campo, { tipo: "produtos" }>;
  const h = html([{ ...c, max: 1 }], { produtos: ["sku-1"] });
  assert.match(h, /<input[^>]*type="checkbox"[^>]*disabled=""/);
});

test("rico: um bloco por caixa, lista um item por linha e teto de blocos", () => {
  const h = html(um("historia"), { historia: [{ tipo: "subtitulo", texto: "Nossa loja" }, { tipo: "lista", itens: ["Um", "Dois"] }] });
  assert.match(h, /<textarea[^>]*>Nossa loja</);
  assert.match(h, /<textarea[^>]*>Um\nDois</);
  assert.match(h, /aria-label="Subir bloco 2"/);
  for (const nome of ["parágrafo", "subtítulo", "citação", "lista"]) assert.ok(h.includes(`Adicionar ${nome}`), nome);
  const cheio = html(um("historia"), { historia: Array.from({ length: 5 }, () => ({ tipo: "paragrafo", texto: "a" })) });
  assert.match(cheio, /<button[^>]*disabled=""[^>]*>Adicionar parágrafo</);
});

test("lista: botões com nome, limites de mínimo e máximo", () => {
  const h = html(um("beneficios"), modeloDeTeste.exemplo);
  assert.match(h, /aria-label="Subir benefício 2"/);
  assert.match(h, /aria-label="Descer benefício 1"/);
  assert.match(h, /aria-label="Tirar benefício 1"/);
  assert.match(h, /id="campo-beneficios-1-texto"/);
  const um_so = html(um("beneficios"), { beneficios: [{ texto: "a" }] });
  assert.match(um_so, /<button[^>]*disabled=""[^>]*aria-label="Tirar benefício 1"/);
  const cheio = html(um("beneficios"), { beneficios: Array.from({ length: 4 }, () => ({ texto: "a" })) });
  assert.match(cheio, /<button[^>]*disabled=""[^>]*>Adicionar benefício</);
});

test("produtos: falha ao carregar não parece catálogo vazio", () => {
  const h = html(um("produtos"), { produtos: ["sku-2"] }, { produtos: [], produtosFalharam: true });
  assert.match(h, /Não deu para carregar os produtos\./);
  assert.match(h, />Tentar de novo</);
  assert.match(h, /sku-2/);
  assert.doesNotMatch(h, /fora do catálogo|Nenhum produto para escolher/);
});

test("produtos: só os campos da página, `ativo` e `temLink` ficam no navegador", () => {
  const daPagina: ProdutoDoEditor = {
    ...PRODUTO("sku-1", "Conjunto azul"), produto: "1", preco: 59.9, precoPromocional: null, temEstoque: true,
    categoria: null, ativo: true, temLink: false, estoque: 4,
  };
  const vindo = { ...daPagina, custo: 9.9, atualizadoEm: "2026-12-24" };
  const lido = lerRespostaDosProdutos(200, { produtos: [vindo, { nome: "sem sku" }] });
  assert.deepEqual(lido, [daPagina]);
  assert.doesNotMatch(JSON.stringify(lido), /custo|atualizadoEm/);
  assert.deepEqual(lerRespostaDosProdutos(404, null), []);
  assert.equal(lerRespostaDosProdutos(500, null), null);
  assert.equal(lerRespostaDosProdutos(200, "<html>"), null);
});

test("texto rico: não passa do limite do servidor digitando", () => {
  const rico = todos.filter((c) => c.tipo === "rico");
  const h = html(rico, { [rico[0].id]: [{ tipo: "paragrafo", texto: "a" }] });
  assert.match(h, /<textarea[^>]*maxLength="5000"/);
  // Nada é cortado aqui: quem passa do teto é recusado com aviso (`recusaDasLinhas`).
  assert.equal(itensDoBloco(Array.from({ length: 60 }, (_, i) => `i${i}`).join("\n")).length, 60);
  assert.equal(itensDoBloco("a".repeat(6000))[0].length, 6000);
});

test("produtos: foto, preço e aviso de escondido ou sem estoque, e busca", () => {
  const produtos = [
    PRODUTO("1", "Macacão Sol", { precoPromocional: 80, fotos: [{ url: "https://images.yampi.me/a.jpg", alt: "" }] }),
    PRODUTO("2", "Vestido Lua", { temEstoque: false }),
    PRODUTO("3", "Body Mar", { vitrine: { visivel: false } as ProdutoDoEditor["vitrine"] }),
  ];
  const h = html(um("produtos"), { produtos: ["2", "3"] }, { produtos });
  assert.match(h, /<img[^>]*src="https:\/\/images\.yampi\.me\/a\.jpg"/);
  assert.match(h, /R\$\s80,00/);
  const escolhidos = h.slice(h.indexOf("Produtos escolhidos"), h.indexOf("2 de "));
  assert.match(escolhidos, /Vestido Lua[\s\S]*sem estoque[\s\S]*Body Mar[\s\S]*escondido/);
  assert.doesNotMatch(escolhidos, /fora do catálogo/i, "escondido não é fora do catálogo");
  assert.match(h, /type="search"[^>]*aria-label="Buscar produto para escolher"|aria-label="Buscar produto para escolher"[^>]*type="search"/);
});

test("produtos: catálogo grande desenha 50 por vez", () => {
  const produtos = Array.from({ length: 2000 }, (_, i) => PRODUTO(String(i + 1), `Peça ${i + 1}`));
  const h = html(um("produtos"), {}, { produtos });
  assert.equal(h.match(/type="checkbox"/g)?.length, 50);
  assert.match(h, /Mostrar mais \(1950 restantes\)/);
});

test("prévia da página de produto: uma opção por produto visível, com o nome sem a variação", () => {
  const sku = (id: string, produto: string, nome: string, o: Record<string, unknown> = {}) =>
    ({ sku: id, produto, nome, slug: `p-${produto}`, preco: 10, precoPromocional: null, temEstoque: true, fotos: [], categoria: null, ativo: true,
      vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] }, ...o }) as ProdutoDoEditor;
  const lista = [sku("1", "9", "Kit Alfa P"), sku("2", "9", "Kit Alfa M"), sku("3", "8", "Kit Beta"), sku("4", "7", "Kit Fora", { ativo: false })];
  assert.deepEqual(produtosDaPrevia(lista), [{ slug: "p-9", nome: "Kit Alfa" }, { slug: "p-8", nome: "Kit Beta" }]);
  assert.deepEqual(produtosDaPrevia(null), []);
});

test("rico: cada tipo de bloco tem os controles dele, com rótulo, e o erro fica no bloco", () => {
  const c = { id: "corpo", nome: "Texto do artigo", tipo: "rico", max: 300 } as const;
  const h = html([c], {
    corpo: [
      { tipo: "subtitulo", texto: "Título", nivel: 3 },
      { tipo: "citacao", texto: "Frase", autor: "Cliente Exemplo" },
      { tipo: "lista", itens: ["um"], ordenada: true },
      { tipo: "foto", foto: null, legenda: "Vitrine", meia: true },
      { tipo: "tabela", cabecalho: ["Tamanho", "Idade"], linhas: [["P", "2"]] },
      { tipo: "produto", sku: "sku-2", pecas: "5" },
      { tipo: "caixa", estilo: "etiqueta", titulo: "Na caixa", itens: ["Peça | azul"] },
      { tipo: "chamada" },
      { tipo: "pergunta", pergunta: "Entrega?", resposta: "Sim." },
    ],
  }, { erros: new Map([["corpo.1", "Esse link não é aceito."]]) });
  assert.match(h, /<option value="3" selected="">Subtítulo menor/);
  assert.match(h, /value="Cliente Exemplo"/);
  assert.match(h, /type="checkbox"[^>]*checked=""\/>Numerada/);
  assert.match(h, /Escolher foto/);
  assert.match(h, /value="Vitrine"/);
  assert.match(h, />Tamanho \| Idade\nP \| 2<\/textarea>/);
  assert.match(h, /Vestido[\s\S]*Trocar produto/);
  assert.match(h, /<option value="etiqueta" selected="">Etiqueta/);
  assert.match(h, /Convite durante a leitura/);
  assert.match(h, /value="Entrega\?"/);
  assert.match(h, /id="campo-corpo-1-erro"[^>]*>Esse link não é aceito\./);
  assert.match(h, /aria-label="Inserir abaixo do bloco 9"/);
  assert.match(h, /Colar um texto pronto/);
  // Todo controle de texto ou escolha tem um rótulo apontando para ele.
  for (const [, id] of h.matchAll(/<(?:textarea|select)[^>]*\sid="([^"]+)"/g)) assert.ok(h.includes(`for="${id}"`), id);
});

test("rico: subtítulo com nome guardado diz qual é o link; sem ele, nada a mais", () => {
  const c = { id: "corpo", nome: "Texto do artigo", tipo: "rico", max: 300 } as const;
  const h = (ancora?: string) => html([c], { corpo: [{ tipo: "subtitulo", texto: "Como comprar", ...(ancora && { ancora }) }] });
  assert.match(h("como-comprar"), /termina em #como-comprar e não muda/);
  assert.doesNotMatch(h(), /termina em #/);
});

test("link para página do Início ou da Loja oferece a parte da página; para as outras, não", () => {
  const paginas = [
    { caminho: "/", nome: "Início", modelo: "inicio", situacao: "no_ar" as const },
    { caminho: "/atacado", nome: "Atacado", modelo: "loja", situacao: "no_ar" as const },
    { caminho: "/contato", nome: "Contato", modelo: "oferta", situacao: "no_ar" as const },
  ];
  const campo: Campo[] = [{ id: "botao", nome: "Botão", tipo: "link", opcional: true }];
  const desenhar = (botao: Record<string, string>) => html(campo, { botao: { tipo: "pagina", ...botao } as never }, { paginas });
  const inicio = desenhar({ caminho: "/", parte: "perguntas" });
  assert.match(inicio, /aria-label="Botão: parte da página"/);
  assert.match(inicio, /<option value="">O começo da página<\/option>/);
  assert.match(inicio, /<option value="duvidas" selected="">Perguntas<\/option>/);
  assert.match(desenhar({ caminho: "/atacado" }), /<option value="p-1">Prateleira 1<\/option>/);
  assert.doesNotMatch(desenhar({ caminho: "/contato" }), /parte da página/);
  // Parte gravada que o modelo não tem continua à vista, para poder trocar.
  assert.match(desenhar({ caminho: "/atacado", parte: "videos" }), /<option value="videos" selected="">/);
});

test("link no texto: um endereço ou o WhatsApp da loja, sem digitar o número", () => {
  const painel = (tipo: "endereco" | "zap") => renderToStaticMarkup(createElement(PainelDoLink, {
    id: "t", tipo, destino: "", mensagem: "", aoMudarTipo: () => {}, aoMudarDestino: () => {}, aoMudarMensagem: () => {},
    aoPor: () => {}, aoCancelar: () => {},
  }));
  for (const tipo of ["endereco", "zap"] as const) assert.match(painel(tipo), /Um endereço[\s\S]*WhatsApp da loja/);
  assert.match(painel("endereco"), /for="t-link"[^>]*>Endereço do link</);
  assert.doesNotMatch(painel("endereco"), /Mensagem pronta/);
  assert.match(painel("zap"), /for="t-link"[^>]*>Mensagem pronta \(opcional\)</);
  assert.doesNotMatch(painel("zap"), /Endereço do link|inputMode="url"/i);
});

test("foto do texto: a loja liga o abrir maior", () => {
  const c = { id: "corpo", nome: "Texto do artigo", tipo: "rico", max: 300 } as const;
  const h = html([c], { corpo: [{ tipo: "foto", foto: null, ampliar: true }] });
  assert.match(h, /<input[^>]*type="checkbox"[^>]*checked=""[^>]*\/?>Abrir maior ao tocar/);
  assert.match(h, /Bom para infográficos/);
});

test("caixa em destaque e quantidade no cartão no editor", () => {
  const c = { id: "corpo", nome: "Texto do artigo", tipo: "rico", max: 300 } as const;
  const h = html([c], { corpo: [{ tipo: "caixa", estilo: "azul", titulo: "", itens: [] }, { tipo: "produto", sku: "sku-1", quantidade: "10 peças" }] });
  assert.match(h, /<option value="azul" selected="">Caixa em destaque<\/option>/);
  assert.match(h, /Quantidade no cartão \(opcional\)<\/label><input[^>]*maxLength="60"[^>]*value="10 peças"/i);
});

const DO_QUIZ = camposDoModelo(modeloQuiz);
const doQuiz = (id: string, conteudo: Conteudo) => html(DO_QUIZ.filter((c) => c.id === id), conteudo, { conteudo, modeloId: "quiz" });
const PERGUNTAS = [{ opcoes: [{ rotulo: "Começando", chave: "novo" }] }];

test("quiz: produto que entra no lugar de outro avisa quando falta um dos dois campos", () => {
  const com = (item: Record<string, string>) => doQuiz("indicados", { perguntas: PERGUNTAS, indicados: [{ produto: ["sku-1"], ...item }] });
  assert.doesNotMatch(com({}), /não entra no lugar de outro/);
  assert.doesNotMatch(com({ no_lugar: "1", so_para: "novo" }), /não entra no lugar de outro/);
  assert.match(com({ no_lugar: "1" }), /Falta escolher “Para quem respondeu”\. Sem os dois, este produto não entra no lugar de outro\./);
  assert.match(com({ so_para: "novo" }), /Falta escolher “Entra no lugar do”\. Sem os dois, este produto não entra no lugar de outro\./);
  assert.match(com({}), />Nenhuma resposta<\/option>/);
  assert.match(com({ no_lugar: "1", so_para: "sumiu" }), /foi apagada\. Por isso este produto não entra no lugar de outro\./);
});

test("quiz: a loja antes da prova escolhe entre todas as respostas e avisa quando a escolhida foi apagada", () => {
  const com = (loja_antes: string) => doQuiz("loja_antes", { perguntas: PERGUNTAS, loja_antes });
  assert.match(com(""), />Ninguém: fica depois da prova<\/option>.*>Pergunta 1: Começando</);
  assert.match(com("novo"), /<option value="perguntas\.0\.opcoes\.0" selected="">Pergunta 1: Começando</);
  assert.doesNotMatch(com("novo"), /foi apagada/);
  assert.match(com("sumiu"), /foi apagada\. Por isso a loja fica depois da prova para todos\./);
});

test("quiz: motivo e frase dizem o que acontece com a resposta apagada", () => {
  const motivo = doQuiz("res_porque", { perguntas: PERGUNTAS, res_porque: [{ texto: "a", so_para: "sumiu" }] });
  assert.match(motivo, />Todo mundo<\/option>.*>Pergunta 1: Começando</);
  assert.match(motivo, /foi apagada\. Por isso este motivo não aparece\./);
  const frase = doQuiz("fecho_frases", { perguntas: PERGUNTAS, fecho_frases: [{ texto: "a", so_para: "sumiu" }] });
  assert.match(frase, /foi apagada\. Por isso esta frase não aparece\./);
  assert.match(frase, />Escolha a resposta<\/option>/);
  assert.match(frase, /Adicionar frase</);
});
