import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { RespostaDoEditor } from "@/lib/modelos/painel-api";
import type { Aviso } from "@/lib/modelos/avisos";
import type { Falta } from "@/lib/modelos/publicar";
import type { Conteudo } from "@/lib/modelos/tipos";
import { modeloBlog } from "@/lib/modelos/blog/lista";
import { modeloProduto } from "@/lib/modelos/produto";
import { modeloDeTeste } from "@/lib/modelos/teste/modelo-de-teste";

import { AcoesDePublicacao } from "./acoes-de-publicacao";
import { ListaDePendencias, ListaDeVersoes, PaginaPublicada } from "./folhas-de-publicacao";
import type { ProdutoDoEditor } from "./formulario";
import { CartaoDaPagina } from "./pagina-inteira";
import {
  aplicarNaPagina, assinaturaDaConfirmacao, buscaGravada, confirmacoesQueValem, gruposDasFaltas, instrucaoDaFalta, lerRespostaDaAcao,
  linhasDasVersoes, ondeDaFalta, podePublicarDaFolha, prefixoDoEndereco, statusDaPagina, temMudancas, totalQueFalta,
} from "./publicacao-regras";

const noop = () => {};
const foto = { conteudo: { titulo: "Olá" }, escondidas: ["b", "a"], versaoDoModelo: 1 };

test("situação da página em uma frase", () => {
  assert.equal(statusDaPagina({ versao: null, situacao: "rascunho" }, true), "Rascunho");
  assert.equal(statusDaPagina({ versao: 1, situacao: "no_ar" }, false), "No ar");
  assert.equal(statusDaPagina({ versao: 1, situacao: "no_ar" }, true), "No ar, com mudanças não publicadas");
  assert.equal(statusDaPagina({ versao: 2, situacao: "pausada" }, true), "Pausada");
});

test("mudanças não publicadas comparam o conteúdo, não a ordem", () => {
  assert.equal(temMudancas(null, foto.conteudo, [], 1), false);
  assert.equal(temMudancas(foto, { titulo: "Olá" }, ["a", "b"], 1), false);
  assert.equal(temMudancas(foto, { titulo: "Outro" }, ["a", "b"], 1), true);
  assert.equal(temMudancas(foto, { titulo: "Olá" }, ["a"], 1), true);
});

const FALTAS: Falta[] = [
  { parte: "chamada", campo: "titulo", nome: "Título", motivo: "promessa", confirmar: "titulo", frases: ["Frete grátis", "Troca em 30 dias"] },
  { parte: "chamada", campo: "texto", nome: "Texto", motivo: "promessa", confirmar: "texto", frases: ["Envio no mesmo dia"] },
];
const COM_FOTO: Falta[] = [...FALTAS, { parte: "chamada", campo: "foto", nome: "Foto", motivo: "exemplo" }];

test("o botão da folha só libera quando só restam promessas, todas marcadas", () => {
  assert.equal(podePublicarDaFolha(FALTAS, new Set()), false);
  assert.equal(podePublicarDaFolha(FALTAS, new Set(["titulo"])), false);
  assert.equal(podePublicarDaFolha(FALTAS, new Set(["titulo", "texto"])), true);
  assert.equal(podePublicarDaFolha(COM_FOTO, new Set(["titulo", "texto"])), false);
});

test("instrução de cada pendência; sem destino usa o aviso do servidor", () => {
  assert.equal(instrucaoDaFalta(COM_FOTO[2]), "Troque a foto de exemplo por uma foto sua.");
  assert.equal(instrucaoDaFalta({ ...COM_FOTO[2], motivo: "sem_destino", aviso: "Escolha outro." }), "Escolha outro.");
});

function pendencias(faltas: Falta[], marcadas: string[] = [], erro: string | null = null, pronto = true): string {
  return renderToStaticMarkup(createElement(ListaDePendencias, {
    faltas, nomeDaParte: () => "Chamada", marcadas: new Set(marcadas), aoMarcar: noop, aoIr: noop, aoPublicar: noop,
    publicando: false, pronto, erro,
  }));
}

test("lista do que falta mostra todas as frases e um botão por item", () => {
  const h = pendencias(COM_FOTO);
  for (const frase of ["Frete grátis", "Troca em 30 dias", "Envio no mesmo dia"]) assert.match(h, new RegExp(frase));
  assert.equal(h.match(/type="checkbox"/g)?.length, 2);
  assert.equal(h.match(/É verdade na minha loja/g)?.length, 2);
  assert.match(h, /aria-label="Ir para Foto em Chamada"/);
  assert.match(h, /<button[^>]*disabled=""[^>]*>Publicar</);
  assert.doesNotMatch(pendencias(FALTAS, ["titulo", "texto"]), /<button[^>]*disabled=""[^>]*>Publicar</);
  assert.match(pendencias(FALTAS, [], "Sem conexão."), /role="alert"[^>]*>Sem conexão\./);
});

const FOTOS: Falta[] = [1, 2].map((n) => ({ parte: "chamada", campo: `galeria.${n - 1}.foto`, nome: "Foto", motivo: "exemplo" }));
const CAMPO: Falta = { parte: "chamada", campo: "campanha", nome: "Campanha", motivo: "falta" };
const TUDO = [CAMPO, ...FOTOS, ...FALTAS];

test("três grupos, só os que existem, confirmações primeiro", () => {
  assert.deepEqual(gruposDasFaltas(TUDO).map((g) => [g.titulo, g.itens.length]), [
    ["Confirme o que é verdade na sua loja", 2], ["Fotos para trocar", 2], ["Para preencher", 1],
  ]);
  assert.deepEqual(gruposDasFaltas(FOTOS).map((g) => g.id), ["fotos"]);
  const h = pendencias(TUDO);
  assert.ok(h.indexOf("Faltam 2 fotos") < h.indexOf("Confirme o que é verdade na sua loja"));
  assert.ok(h.indexOf("Confirme o que é verdade") < h.indexOf("Fotos para trocar"));
  assert.ok(h.indexOf("Fotos para trocar") < h.indexOf("Para preencher"));
  assert.doesNotMatch(pendencias(FALTAS), /Fotos para trocar|Para preencher/);
});

test("o total conta o que ainda falta e acompanha as marcas", () => {
  assert.equal(totalQueFalta(TUDO, new Set()), "Faltam 2 fotos, 2 confirmações e 1 campo.");
  assert.equal(totalQueFalta(TUDO, new Set(["titulo"])), "Faltam 2 fotos, 1 confirmação e 1 campo.");
  assert.equal(totalQueFalta([FOTOS[0]], new Set()), "Falta 1 foto.");
  assert.equal(totalQueFalta([FALTAS[0], CAMPO, CAMPO], new Set()), "Falta 1 confirmação e 2 campos.");
  assert.equal(totalQueFalta([...FOTOS, CAMPO, CAMPO], new Set()), "Faltam 2 fotos e 2 campos.");
  assert.equal(totalQueFalta(FALTAS, new Set(["titulo", "texto"])), "Tudo confirmado. Já dá para publicar.");
});

test("as fotos são uma linha cada, o botão inteiro, com a instrução uma vez só", () => {
  const h = pendencias(FOTOS);
  assert.equal(h.match(/Troque a foto de exemplo por uma foto sua\./g)?.length, 1);
  assert.equal(h.match(/<button[^>]*aria-label="Ir para Foto em Chamada, item [12]"[^>]*>/g)?.length, 2);
  assert.doesNotMatch(h, />Ir para o campo</);
});

test("o item some do título quando a confirmação vale para várias frases", () => {
  const varias: Falta = { ...FALTAS[0], campo: "beneficios.0.texto", confirmar: "beneficios.texto" };
  assert.equal(ondeDaFalta(varias, "Chamada"), "em Chamada");
  assert.equal(ondeDaFalta({ ...varias, frases: ["Só uma"] }, "Chamada"), "em Chamada, item 1");
  assert.equal(ondeDaFalta(FOTOS[1], "Chamada"), "em Chamada, item 2");
  // O número do bloco já está no nome ("Texto, bloco 3"): não é item de lista.
  assert.equal(ondeDaFalta({ campo: "corpo.2" }, "Texto"), "em Texto");
});

test("o aviso das chaves aparece uma vez só, e só quando sobra uma", () => {
  const com = FALTAS.map((f) => ({ ...f, frases: ["Sai por {preco}.", "São {kits} opções."] }));
  assert.equal(pendencias(com).match(/O que está entre chaves a página preenche sozinha\./g)?.length, 1);
  assert.doesNotMatch(pendencias(FALTAS), /entre chaves/);
});

test("texto inteiro: pede para reler e não repete o texto", () => {
  const h = pendencias([{ parte: "texto", campo: "corpo", nome: "Texto", motivo: "promessa", confirmar: "corpo", confirmacao: "É isto mesmo que a minha loja faz", frases: [] }]);
  assert.match(h, /Releia o texto antes de marcar\./);
  assert.match(h, /É isto mesmo que a minha loja faz/);
  assert.match(h, /Falta 1 confirmação\./);
});

const LOJA = { nome: "Loja A", cnpj: "11222333000181", endereco: "Rua Inventada, 10" };

test("a marca cai quando o que a frase cita muda em outro campo ou nos dados da loja", () => {
  const falta: Falta = { parte: "texto", campo: "corpo", nome: "Texto", motivo: "promessa", confirmar: "corpo", confirmacao: "É isto", frases: [] };
  const conteudo = (mais: Conteudo, texto = "{razao} ({cnpj}), {loja}. Fale: {contato}."): Conteudo =>
    ({ corpo: [{ tipo: "paragrafo", texto }], ...mais });
  const vale = (antes: Conteudo, depois: Conteudo, loja = LOJA) =>
    confirmacoesQueValem(new Map([["corpo", assinaturaDaConfirmacao(falta, antes, LOJA)]]), [falta], depois, loja).size === 1;
  const base = conteudo({});

  assert.equal(vale(base, base), true);
  assert.equal(vale(base, conteudo({ razao_social: "Razão Exemplo" })), false);
  assert.equal(vale(base, conteudo({ contato: "oi@exemplo.com.br" })), false);
  assert.equal(vale(base, base, { ...LOJA, cnpj: "99888777000166" }), false);
  assert.equal(vale(base, base, { ...LOJA, nome: "Loja B" }), false);
  // O que o texto não cita pode mudar à vontade.
  assert.equal(vale(base, conteudo({ titulo: "Outro" }), { ...LOJA, endereco: "Rua Outra, 2" }), true);

  const oferta = (mais: Conteudo) => conteudo(mais, "O recebedor é {pix}. {kits}");
  const kits = (nome: string, midia: string) => [{ nome, foto: { midia, alt: "" } }];
  const antes = oferta({ recebedor: "Loja A", kits: kits("Kit 1", "a") });
  assert.equal(vale(antes, oferta({ recebedor: "Outra pessoa", kits: kits("Kit 1", "a") })), false);
  assert.equal(vale(antes, oferta({ recebedor: "Loja A", kits: kits("Kit 2", "a") })), false);
  // Trocar a foto não muda a frase.
  assert.equal(vale(antes, oferta({ recebedor: "Loja A", kits: kits("Kit 1", "b") })), true);
});

test("enquanto o rascunho recarrega, a caixa não marca", () => {
  assert.match(pendencias(FALTAS, [], null, false), /<input type="checkbox"[^>]*disabled=""/);
  assert.doesNotMatch(pendencias(FALTAS), /<input type="checkbox"[^>]*disabled=""/);
});

test("sem o dado da loja, a folha manda cadastrar em vez de prometer que a página preenche", () => {
  const com = (mais: Partial<Falta>): Falta[] => [{ ...FALTAS[1], frases: ["CNPJ {cnpj}, {endereco}"], ...mais }];
  assert.match(pendencias(com({ semDado: ["cnpj"] })), /Falta cadastrar o CNPJ em Dados da loja\./);
  assert.match(pendencias(com({ semDado: ["cnpj", "endereco"] })), /Falta cadastrar o CNPJ e o endereço em Dados da loja\./);
  assert.doesNotMatch(pendencias(com({ semDado: ["cnpj"] })), /entre chaves/);
  // Onde a página escreve o que foi digitado, a marca só fica à vista.
  assert.doesNotMatch(pendencias(com({ textoSimples: true, frases: ["Sai por {preco}, {cnpj}"] })), /entre chaves|Falta cadastrar/);
});

test("a marca vale enquanto a frase for a mesma", () => {
  const corpo = (texto: string) => ({ corpo: [{ tipo: "paragrafo" as const, texto }] });
  const falta: Falta = { parte: "texto", campo: "corpo", nome: "Texto", motivo: "promessa", confirmar: "corpo", confirmacao: "É isto", frases: [] };
  const guardadas = new Map([["corpo", assinaturaDaConfirmacao(falta, corpo("Trocamos em 7 dias."), LOJA)]]);
  assert.deepEqual([...confirmacoesQueValem(guardadas, [falta], corpo("Trocamos em 7 dias."), LOJA)], ["corpo"]);
  // O texto inteiro não vem na falta: é o do rascunho que diz se mudou.
  assert.deepEqual([...confirmacoesQueValem(guardadas, [falta], corpo("Trocamos em 30 dias."), LOJA)], []);

  const curta = FALTAS[0];
  const frases = new Map([["titulo", assinaturaDaConfirmacao(curta, { titulo: "Frete grátis" }, LOJA)]]);
  assert.deepEqual([...confirmacoesQueValem(frases, FALTAS, { titulo: "Frete grátis" }, LOJA)], ["titulo"]);
  // O dado da loja mudou a frase lida, mesmo com o mesmo texto escrito.
  assert.deepEqual([...confirmacoesQueValem(frases, [{ ...curta, frases: ["Outra"] }], { titulo: "Frete grátis" }, LOJA)], []);
});

test("versões: a atual é marcada e só volta a ela se houver mudança", () => {
  const versoes = [{ versao: 2, publicadaEm: "2026-12-24T15:00:00.000Z" }, { versao: 1, publicadaEm: "2026-12-20T15:00:00.000Z" }];
  const linhas = linhasDasVersoes(versoes, 2, false);
  assert.match(linhas[0].rotulo, /^Versão 2 · 24\/12\/2026/);
  assert.deepEqual(linhas.map((l) => [l.atual, l.podeVoltar]), [[true, false], [false, true]]);
  assert.equal(linhasDasVersoes(versoes, 2, true)[0].podeVoltar, true);

  const lista = (escolhida: number | null, pausada = false, erro: string | null = null) => renderToStaticMarkup(createElement(ListaDeVersoes, {
    linhas, pausada, escolhida, aoEscolher: noop, aoConfirmar: noop, ocupado: false, erro,
  }));
  assert.match(lista(null), /Versão atual/);
  assert.equal(lista(null).match(/>Voltar para esta</g)?.length, 1);
  assert.match(lista(1), /mudanças que não foram publicadas se perdem[\s\S]*entra no ar como uma versão nova/);
  assert.doesNotMatch(lista(1), /volta ao ar/);
  assert.match(lista(1, true), /está pausada e volta ao ar/);
  // A confirmação também diz por que não deu.
  assert.match(lista(1, false, "Espere terminar de salvar."), /role="alert"[^>]*>Espere terminar/);
});

test("endereço: prefixo com e sem domínio próprio", () => {
  const base = { site: "https://www.girumo.com.br", endereco: "loja-exemplo", dominio: null, dominioDoSite: null, caminho: "/grupo-vip" };
  assert.equal(prefixoDoEndereco(base), "www.girumo.com.br/s/loja-exemplo");
  assert.equal(prefixoDoEndereco({ ...base, endereco: null }), "www.girumo.com.br/s/sua-loja");
  assert.equal(prefixoDoEndereco({ ...base, dominio: "links.loja.com" }), "links.loja.com/s");
  // A inicial não tem endereço no domínio de links.
  assert.equal(prefixoDoEndereco({ ...base, dominio: "links.loja.com", caminho: "/" }), "www.girumo.com.br/s/loja-exemplo");
  // O do site ganha, e nele a inicial tem endereço.
  for (const caminho of ["/", "/grupo-vip"]) assert.equal(prefixoDoEndereco({ ...base, dominio: "links.loja.com", dominioDoSite: "loja.com", caminho }), "loja.com");
});

test("resposta de uma ação", () => {
  assert.deepEqual(lerRespostaDaAcao(200, { rev: 3 }), { tipo: "ok", corpo: { rev: 3 } });
  assert.deepEqual(lerRespostaDaAcao(409, { motivo: "rev" }), { tipo: "conflito" });
  assert.equal(lerRespostaDaAcao(409, { error: "Publique a página antes." }).tipo, "recusa");
  assert.equal(lerRespostaDaAcao(422, { motivo: "pendencias", faltas: [], rev: 4 }).tipo, "recusa");
  assert.equal(lerRespostaDaAcao(500, null).tipo, "sem_resposta");
  assert.equal(lerRespostaDaAcao(null, null).tipo, "sem_resposta");
  assert.equal(lerRespostaDaAcao(200, null).tipo, "sem_resposta");
});

const RESPOSTA = {
  pagina: {
    id: "22222222-2222-4222-8222-222222222222", modelo: "grupo-vip", nome: "Página de Natal", caminho: "/grupo-vip",
    situacao: "rascunho", versao: null, rev: 1, versaoDoModelo: 1, rascunho: modeloDeTeste.exemplo, escondidas: [],
    confirmadas: [], busca: {},
  },
  marca: { nome: "Loja Exemplo", logo: null, cores: { principal: "", destaque: "", fundo: "", texto: "" }, cnpj: null, endereco: null, whatsapp: null, instagram: null, politicas: [] },
  endereco: "loja-exemplo", campanhas: [], chats: [], paginas: [{ caminho: "/grupo-vip", nome: "Página de Natal", situacao: "rascunho" }], redirecionamentos: {},
  publicada: null, dominio: null, dominioDoSite: null,
} as unknown as RespostaDoEditor;

test("a ação aplica o rev e os campos da página, sem recarregar", () => {
  const r = aplicarNaPagina(RESPOSTA, 5, { pagina: { situacao: "no_ar", versao: 1, caminho: "/novo" }, publicada: foto });
  assert.equal(r.pagina.rev, 5);
  assert.equal(r.pagina.versao, 1);
  assert.equal(r.publicada, foto);
  assert.deepEqual(r.paginas, [{ caminho: "/novo", nome: "Página de Natal", situacao: "rascunho" }]);
  assert.equal(RESPOSTA.pagina.rev, 1);
});

test("o domínio do site muda junto com o endereço, e sem ele na ação fica como estava", () => {
  const antes = { ...RESPOSTA, dominioDoSite: "loja-exemplo.com.br" };
  assert.equal(aplicarNaPagina(antes, 2, { pagina: { caminho: "/novo" }, dominioDoSite: null }).dominioDoSite, null);
  assert.equal(aplicarNaPagina(antes, 2, { pagina: { caminho: "/novo" } }).dominioDoSite, "loja-exemplo.com.br");
});

function acoes(over: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(createElement(AcoesDePublicacao, {
    versao: null, situacao: "rascunho" as const, podePublicar: true, podeAgir: true, publicando: false,
    aoPublicar: noop, aoVerVersoes: noop, aoPausar: noop, aoVoltarAoAr: noop, ...over,
  }));
}

test("botões do cabeçalho em cada situação", () => {
  assert.match(acoes(), />Publicar</);
  assert.doesNotMatch(acoes(), /Versões|Pausar|Voltar ao ar/);
  assert.match(acoes({ podePublicar: false }), /<button[^>]*disabled=""[^>]*>Publicar</);
  const noAr = acoes({ versao: 1, situacao: "no_ar" });
  assert.match(noAr, />Publicar mudanças</);
  assert.match(noAr, />Versões</);
  assert.match(noAr, />Pausar</);
  const pausada = acoes({ versao: 1, situacao: "pausada" });
  assert.match(pausada, />Voltar ao ar</);
  assert.doesNotMatch(pausada, />Pausar</);
});

const ARTIGO = { caminho: "/blog/x", titulo: "X", texto: "", categoria: "", autor: "", capa: null, publicadoEm: "2026-11-01T12:00:00Z", minutos: 1 };
function cartao(
  resposta = RESPOSTA, modelo = modeloDeTeste, produtos: ProdutoDoEditor[] | null = null, conteudo: Conteudo = modeloDeTeste.exemplo,
): string {
  return renderToStaticMarkup(createElement(CartaoDaPagina, {
    modelo, resposta, conteudo, escondidas: [], produtos, podeAgir: true,
    aoMudarEndereco: async () => ({ ok: true, mensagem: "" }), aoSalvarBusca: async () => ({ ok: true, mensagem: "" }),
    aoMudarSujo: noop,
  }));
}

test("cartão da página: endereço, busca com o padrão como sugestão e funil", () => {
  const h = cartao();
  assert.match(h, />Página inteira</);
  assert.match(h, /www\.girumo\.com\.br\/s\/loja-exemplo\//);
  assert.match(h, /value="grupo-vip"/);
  assert.match(h, />Mudar endereço</);
  assert.doesNotMatch(h, /passa a levar/);
  assert.match(h, /Como aparece na busca e no WhatsApp/);
  assert.match(h, /maxLength="120"[^>]*placeholder="[^"]+"|placeholder="[^"]+"[^>]*maxLength="120"/i);
  assert.match(h, /0 de 120/);
  assert.match(h, /0 de 300/);
  assert.match(h, /Conta no funil /);
  const publicada = { ...RESPOSTA, pagina: { ...RESPOSTA.pagina, versao: 1 } };
  assert.match(cartao(publicada), /endereço antigo passa a levar para o novo/);
});

test("cartão da página do blog: a imagem do link é a do artigo mais novo até a loja enviar uma", () => {
  const doBlog = (busca: Record<string, unknown>) => cartao({
    ...RESPOSTA, pagina: { ...RESPOSTA.pagina, modelo: "blog", busca },
    blog: { artigos: [{ ...ARTIGO, imagemDoLink: "do-novo" }, { ...ARTIGO, imagemDoLink: "do-velho" }], moldura: null },
  }, modeloBlog);
  assert.match(doBlog({}), /<figure[^>]*>[\s\S]*?<img src="[^"]*do-novo/);
  assert.match(doBlog({ imagem: "da-loja" }), /<figure[^>]*>[\s\S]*?<img src="[^"]*da-loja/);
  assert.doesNotMatch(doBlog({ imagem: "da-loja" }), /do-novo/);
});

test("cartão da página de produto: a ajuda das marcas e o exemplo já preenchido", () => {
  const busca = { titulo: "{produto} por {preco}", descricao: "Texto solto" };
  const h = cartao({ ...RESPOSTA, pagina: { ...RESPOSTA.pagina, busca } }, modeloProduto);
  assert.match(h, /use marcas como \{produto\}/);
  assert.match(h, />Pacote de exemplo por R\$ 360</);
  assert.doesNotMatch(h, />Texto solto<\/p>/);
  assert.doesNotMatch(cartao(), /use marcas como/);
});

test("cartão da página de produto: a miniatura é a primeira foto do produto, como na página", () => {
  const produto = (url: string): ProdutoDoEditor => ({
    sku: "1", produto: "1", nome: "Kit Inventado", slug: "kit-inventado", preco: 100, precoPromocional: null, temEstoque: true,
    fotos: [{ url, alt: "" }], categoria: null,
    vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
  });
  const daPagina = { ...RESPOSTA, pagina: { ...RESPOSTA.pagina, busca: { imagem: "11111111-1111-4111-8111-111111111111" } } };
  const yampi = cartao(daPagina, modeloProduto, [produto("https://images.yampi.me/inventada.jpg")]);
  assert.match(yampi, /<img src="https:\/\/images\.yampi\.me\/inventada\.jpg"/);
  const enviada = cartao(daPagina, modeloProduto, [produto("/api/p/media/22222222-2222-4222-8222-222222222222")]);
  assert.match(enviada, /<img src="\/_next\/image\?url=[^"]*22222222[^"]*w=1200/);
  // A capa enviada para o produto abre a página, e é ela que o link mostra.
  const comCapa = cartao(daPagina, modeloProduto, [produto("https://images.yampi.me/inventada.jpg")], {
    extras: [{ produto: ["1"], capa: { midia: "33333333-3333-4333-8333-333333333333", alt: "" } }],
  });
  assert.match(comCapa, /<img src="\/_next\/image\?url=[^"]*33333333[^"]*w=1200/);
});

test("cartão da página de produto: a amostra é de um produto que usa o título da página", () => {
  const produto = (sku: string, nome: string, tituloNaBusca: string | null): ProdutoDoEditor => ({
    sku, produto: sku, nome, slug: `p-${sku}`, preco: 100, precoPromocional: null, temEstoque: true, fotos: [], categoria: null,
    vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [], tituloNaBusca },
  });
  const daPagina = { ...RESPOSTA, pagina: { ...RESPOSTA.pagina, busca: { titulo: "Atacado: {produto}" } } };
  const h = cartao(daPagina, modeloProduto, [produto("1", "Kit Um", "Título do um"), produto("2", "Kit Dois", null)]);
  assert.match(h, />Atacado: Kit Dois</);
  assert.match(cartao(daPagina, modeloProduto, [produto("1", "Kit Um", "Título do um")]), />Título do um</);
});

test("página publicada: endereço, abrir e copiar", () => {
  const folha = (avisos: Aviso[], pronto = true) => renderToStaticMarkup(createElement(PaginaPublicada, {
    url: "https://exemplo.com/s/a", aviso: "Endereço copiado", aoCopiar: noop, avisos, nomeDaParte: () => "Topo", aoIr: noop, pronto,
  }));
  const h = folha([]);
  assert.match(h, /https:\/\/exemplo\.com\/s\/a/);
  assert.match(h, /<a[^>]*href="https:\/\/exemplo\.com\/s\/a"[^>]*target="_blank"[^>]*rel="noopener"/);
  assert.match(h, />Copiar</);
  assert.match(h, /role="status"[^>]*>Endereço copiado/);
  assert.doesNotMatch(h, /Confira antes de divulgar/);

  const avisos = [{ parte: "topo", campo: "botao", nome: "Botão", texto: "“Contato” está pausada." }];
  assert.match(folha(avisos), /Confira antes de divulgar[\s\S]*Botão <span[^>]*>em Topo<[\s\S]*“Contato” está pausada\./);
  assert.match(folha(avisos), /aria-label="Ir para Botão em Topo"/);
  assert.match(folha(avisos, false), /<button[^>]*disabled=""[^>]*aria-label="Ir para Botão em Topo"/);
  // Dentro de lista, o item diz qual é: dois campos com o mesmo nome não se confundem.
  const daLista = folha(["kits.0.produtos", "kits.1.produtos", "kits.1.fotos.2.foto"].map((campo) => ({ ...avisos[0], campo })));
  assert.deepEqual([...daLista.matchAll(/aria-label="Ir para Botão em Topo, item ([\d.]+)"/g)].map((m) => m[1]), ["1", "2", "2.3"]);
});

/** O botão do interruptor, com os atributos em qualquer ordem. */
const interruptor = (h: string) => h.match(/<button[^>]*role="switch"[^>]*>/)?.[0] ?? "";

test("aparecer no Google: ligado por padrão, com nome, ajuda e alvo de 44px", () => {
  const h = cartao({ ...RESPOSTA, dominioDoSite: "loja-exemplo.com.br" } as RespostaDoEditor);
  assert.match(h, /<label[^>]*for="modelo-busca-aparecer"[^>]*>Aparecer no Google<\/label>/);
  const botao = interruptor(h);
  assert.match(botao, /id="modelo-busca-aparecer"/);
  assert.match(botao, /aria-checked="true"/);
  assert.match(botao, /aria-describedby="modelo-busca-aparecer-ajuda"/);
  assert.match(botao, /type="button"/);
  // 28px (26 no celular) mais 9px em cima e embaixo.
  assert.match(botao, /after:-inset-y-\[9px\]/);
  assert.match(h, /id="modelo-busca-aparecer-ajuda"[^>]*>Desligue numa página feita só para anúncios\.</);
});

test("aparecer no Google: desligado quando a loja tirou; sem domínio próprio a ajuda diz o limite", () => {
  const h = cartao({ ...RESPOSTA, pagina: { ...RESPOSTA.pagina, busca: { indexar: false } } } as RespostaDoEditor);
  assert.match(interruptor(h), /aria-checked="false"/);
  assert.match(h, /id="modelo-busca-aparecer-ajuda"[^>]*>Só aparecem na busca as páginas no domínio próprio da sua loja\.</);
});

test("aparecer no Google: o que a tela guarda depois de salvar é o que o banco guarda", () => {
  const antes = { publicado_em: "2026-12-01T00:00:00Z", titulo: "Velho" };
  const busca = { titulo: "T", descricao: "D", imagem: null };
  assert.deepEqual(buscaGravada(antes, { ...busca, aparecer: false }), { publicado_em: antes.publicado_em, ...busca, indexar: false });
  assert.deepEqual(buscaGravada({ ...antes, indexar: false }, { ...busca, aparecer: true }), { publicado_em: antes.publicado_em, ...busca });
});

test("na página que atende vários endereços, a ajuda diz que o interruptor vale para todos", () => {
  const ajuda = /id="modelo-busca-aparecer-ajuda"[^>]*>[^<]*Vale também para cada endereço abaixo desta página\./;
  assert.match(cartao(RESPOSTA, { ...modeloDeTeste, filhos: "produto" }), ajuda);
  assert.doesNotMatch(cartao(), ajuda);
});

test("confirmação de texto inteiro usa a frase do campo, sem repetir o texto", () => {
  const h = renderToStaticMarkup(createElement(ListaDePendencias, {
    faltas: [{ parte: "texto", campo: "corpo", nome: "Texto", motivo: "promessa", confirmar: "corpo", confirmacao: "É isto mesmo que a minha loja faz", frases: [] }],
    nomeDaParte: () => "Texto", marcadas: new Set<string>(), aoMarcar: noop, aoIr: noop, aoPublicar: noop, publicando: false, pronto: true, erro: null,
  }));
  assert.match(h, /É isto mesmo que a minha loja faz/);
  assert.match(h, /Releia o texto antes de marcar\./);
  assert.doesNotMatch(h, /É verdade na minha loja/);
});

test("aviso que se resolve noutra tela leva um link, e não um campo", () => {
  const h = renderToStaticMarkup(createElement(PaginaPublicada, {
    url: "https://loja-exemplo.com.br/texto", aviso: "", aoCopiar: noop, nomeDaParte: () => "", aoIr: noop, pronto: true,
    avisos: [{ parte: "", campo: "politica", nome: "Política da loja", texto: "Nenhuma política.", link: { rotulo: "Abrir Dados da loja", href: "/painel/pages/site/dados" } }],
  }));
  assert.match(h, /href="\/painel\/pages\/site\/dados"[^>]*>Abrir Dados da loja/);
  assert.doesNotMatch(h, /Ir para o campo/);
});

test("modelo travado: Publicar desligado com o motivo à vista; pausar e religar seguem", () => {
  const h = acoes({ versao: 1, situacao: "no_ar", foraDoPlano: true, podePedir: true });
  assert.match(h, /<button[^>]*disabled=""[^>]*>Publicar mudanças</);
  assert.match(h, /Este modelo vem no M, R\$ 297 por mês\./);
  assert.match(h, />Quero o M</);
  assert.match(h, /<button(?![^>]*disabled="")[^>]*>Pausar</);
  assert.match(acoes({ versao: 1, situacao: "pausada", foraDoPlano: true }), /<button(?![^>]*disabled="")[^>]*>Voltar ao ar</);
  assert.doesNotMatch(acoes({ foraDoPlano: true }), /Quero/);
  assert.doesNotMatch(acoes({ podePedir: true }), /Vem no|Quero/);
});

test("modelo travado: a folha de publicar e a de versões também dizem antes do clique", () => {
  const versoes = (over: Record<string, unknown>) => renderToStaticMarkup(createElement(ListaDeVersoes, {
    linhas: [{ versao: 1, rotulo: "Versão 1", atual: false, podeVoltar: true }],
    pausada: false, escolhida: null, aoEscolher: noop, aoConfirmar: noop, ocupado: false, erro: null, ...over,
  }));
  assert.match(versoes({ foraDoPlano: true }), /Este modelo vem no M/);
  assert.match(versoes({ foraDoPlano: true }), /<button[^>]*disabled=""[^>]*>Voltar para esta</);
  assert.match(versoes({ foraDoPlano: true, escolhida: 1 }), /<button[^>]*disabled=""[^>]*>Voltar para esta</);
  assert.doesNotMatch(versoes({}), /Vem no|disabled=""/);
  const pendencias = (over: Record<string, unknown>) => renderToStaticMarkup(createElement(ListaDePendencias, {
    faltas: [], nomeDaParte: (p: string) => p, marcadas: new Set<string>(), aoMarcar: noop, aoIr: noop, aoPublicar: noop,
    publicando: false, pronto: true, erro: null, ...over,
  }));
  assert.match(pendencias({ foraDoPlano: true }), /Este modelo vem no M/);
  assert.match(pendencias({ foraDoPlano: true }), /<button[^>]*disabled=""[^>]*>Publicar</);
  assert.doesNotMatch(pendencias({}), /Vem no|<button[^>]*disabled=""[^>]*>Publicar</);
});
