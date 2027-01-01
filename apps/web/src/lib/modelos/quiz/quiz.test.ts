import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { mesDeAgora, montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { skusDoModelo } from "../campos";
import { faltaParaPublicar } from "../publicar";
import { renderPagina } from "../render";
import { conferirSacola } from "../sacola/conferir";
import type { Conteudo, ItemDeLista, ModoDaPagina, ProdutoNaPagina, VendaDaPagina } from "../tipos";
import { etiquetas, indicados, modeloQuiz, reais } from "./index";
import { ORCAMENTO, ORDENAR, REGRAS } from "./pontos";

const ordenar = new Function(`${ORDENAR}; return ordenar;`)() as (linhas: string[], indices: number[]) => { i: number; pontos: number }[];
const marca = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000000" });

const produto = (sku: string, preco: number, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: `p${sku}`, nome: `Kit ${sku}`, slug: `kit-${sku}`, preco, precoPromocional: null, temEstoque: true,
  fotos: [{ url: `https://loja-exemplo.com.br/${sku}.jpg`, alt: "Kit" }], categoria: null,
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] },
  ...o,
});
const TRES = [produto("11", 480), produto("22", 760), produto("33", 1240)];
const comProdutos = (skus = ["11", "22", "33"]): Conteudo => ({
  ...modeloQuiz.exemplo,
  indicados: (modeloQuiz.exemplo.indicados as ItemDeLista[]).map((i, n) => ({ ...i, produto: skus[n] ? [skus[n]] : [] })),
});

function pagina(conteudo: Conteudo, produtos: ProdutoNaPagina[], modo: ModoDaPagina = "publica", escondidas: string[] = [], venda: VendaDaPagina | null = null) {
  const contexto = montarContexto({ modelo: modeloQuiz, modo, conteudo, marca, lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas, produtos, venda });
  const html = renderPagina(
    { modelo: modeloQuiz, contexto, busca: { titulo: "Quiz", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
  // Só o corpo: o script cita as mesmas classes e atributos.
  return { contexto, html: html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "") };
}

/** As respostas de cada pergunta como o navegador as lê do HTML. */
function pontosPorPergunta(html: string): string[][] {
  const porPergunta: string[][] = [];
  for (const [, q, p] of html.matchAll(/class="op" type="button" data-girumo-evento="clique" data-q="(\d+)" data-i="\d+"[^>]*? data-p="([\d,]+)"/g)) (porPergunta[Number(q) - 1] ??= []).push(p);
  return porPergunta;
}
const cartoes = (html: string) => [...html.matchAll(/<article class="kit-card" data-cartao="(\d+)"/g)].map((m) => Number(m[1]));

test("toda combinação de respostas do exemplo chega num produto que existe, com qualquer produto fora", () => {
  const combinacoes = pontosPorPergunta(pagina(comProdutos(), TRES).html).reduce<string[][]>(
    (feitas, opcoes) => feitas.flatMap((c) => opcoes.map((o) => [...c, o])),
    [[]],
  );
  assert.equal(combinacoes.length, 3 * 4 * 7 * 3 * 4 * 4 * 4 * 4 * 3);
  const vendidos = new Set<number>();
  for (let fora = 0; fora < 7; fora++) {
    const presentes = [0, 1, 2].filter((i) => !(fora & (1 << i)));
    for (const linhas of combinacoes) {
      const [melhor] = ordenar(linhas, presentes);
      assert.ok(melhor && presentes.includes(melhor.i));
      if (!fora) vendidos.add(melhor.i);
    }
  }
  assert.deepEqual([...vendidos].sort(), [0, 1, 2]);
});

test("a soma decide, e no empate vale a ordem dos produtos no modelo", () => {
  assert.deepEqual(ordenar(["1,0,0", "0,2,0", "0,0,2"], [0, 1, 2]).map((o) => o.i), [1, 2, 0]);
  assert.deepEqual(ordenar(["", "0,0,0"], [2, 0]).map((o) => o.i), [0, 2]);
});

test("produto que saiu do catálogo, escondido ou sem estoque sai da conta; a posição dos outros não muda", () => {
  const fora = [produto("11", 480, { temEstoque: false }), produto("33", 1240)];
  const { contexto, html } = pagina(comProdutos(), fora);
  assert.deepEqual(indicados(contexto).map((x) => x.i), [2]);
  assert.deepEqual(cartoes(html), [2]);
});

test("sem nenhum produto à venda, o resultado leva ao WhatsApp da loja", () => {
  for (const conteudo of [modeloQuiz.exemplo, comProdutos()]) {
    const { html } = pagina(conteudo, []);
    assert.deepEqual(cartoes(html), []);
    assert.match(html, /data-passo="fim"[\s\S]*href="https:\/\/wa\.me\/5511900000000\?text=/);
    assert.ok(!html.includes('class="barra"'));
  }
});

test("nome, preço e foto vêm do catálogo; o preço por peça sai da quantidade", () => {
  const { html } = pagina(comProdutos(), TRES);
  assert.match(html, /data-v-produto="Kit 11" data-v-preco="R\$\u00a024,00" data-v-total="R\$\u00a0480"/);
  assert.ok(html.includes('src="https://loja-exemplo.com.br/11.jpg"'));
  assert.equal(reais(124000), "R$\u00a01.240");
  assert.equal(reais(2450), "R$\u00a024,50");
});

test("3 e 12 perguntas: uma tela para cada", () => {
  const todas = modeloQuiz.exemplo.perguntas as ItemDeLista[];
  for (const n of [3, 12]) {
    const perguntas = Array.from({ length: n }, (_, i) => todas[i % todas.length]);
    const { html } = pagina({ ...comProdutos(), perguntas }, TRES);
    assert.deepEqual([...html.matchAll(/data-passo="p(\d+)"/g)].map((m) => Number(m[1])), perguntas.map((_, i) => i + 1));
  }
});

test("na página as telas nascem fechadas; na prévia saem todas abertas, sem script", () => {
  assert.equal([...pagina(comProdutos(), TRES).html.matchAll(/<section [^>]*data-passo="[^"]+"(?![^>]* hidden)/g)].length, 0);
  const { html } = pagina(comProdutos(), TRES, "previa");
  assert.equal([...html.matchAll(/<section [^>]* hidden/g)].length, 0);
});

test("parte escondida some", () => {
  const { html } = pagina(comProdutos(), TRES, "publica", ["depoimentos", "prova", "loja", "como-funciona"]);
  for (const id of ["depoimentos", "prova", "loja", "como-funciona"]) assert.ok(!html.includes(`data-parte="${id}"`), id);
});

test("sem JavaScript aparece o WhatsApp da loja", () => {
  assert.match(pagina(comProdutos(), TRES).html, /<noscript>[\s\S]*wa\.me\/5511900000000[\s\S]*<\/noscript>/);
});

test("etiquetas: só o rótulo publicado da própria pergunta; o resto é descartado", () => {
  const conteudo = comProdutos();
  const respostas = ["Tenho loja", "resposta inventada", "1, 2 e 3 anos", "Tenho loja", "<script>"].join("\n");
  assert.deepEqual(etiquetas(conteudo, respostas, marca), ["Tenho loja", "1, 2 e 3 anos"]);
  assert.deepEqual(etiquetas(conteudo, "", marca), []);
  assert.deepEqual(etiquetas({}, "Tenho loja", marca), []);
  assert.deepEqual(etiquetas(conteudo, Array(30).fill("Tenho loja").join("\n"), marca), ["Tenho loja"]);
  const comMarcas = { perguntas: [{ opcoes: [{ rotulo: "Na {loja}, em {mes}" }] }] } as unknown as Conteudo;
  const lida = `Na Loja Exemplo, em ${mesDeAgora()}`;
  assert.deepEqual(etiquetas(comMarcas, lida, marca), [lida]);
});

test("conteúdo hostil nos marcadores e na tabela não vira marcação", () => {
  const ruim = `"><img src=x onerror=a>`;
  const { html } = pagina({ ...comProdutos(), res_titulo: `${ruim} {produto}`, res_outro_texto: ruim }, [produto("11", 1, { nome: ruim })]);
  assert.ok(!html.includes("<img src=x"));
});

test("resposta com 'WhatsApp' no texto é clique, não conversa; o convite vai cru para o script preencher", () => {
  const { html } = pagina({ ...comProdutos(), indica_mensagem: "Deu {produto} pra {r1}" }, TRES);
  assert.equal([...html.matchAll(/class="op" /g)].length, [...html.matchAll(/class="op" type="button" data-girumo-evento="clique"/g)].length);
  assert.ok(html.includes('data-indica="Deu {produto} pra {r1}"'));
});

const comPergunta = (n: number, muda: ItemDeLista): Conteudo => {
  const c = comProdutos();
  return { ...c, perguntas: (c.perguntas as ItemDeLista[]).map((p, i) => (i === n - 1 ? { ...p, ...muda } : p)) };
};
const comOpcao = (q: number, j: number, muda: ItemDeLista): Conteudo => {
  const c = comProdutos();
  const p = (c.perguntas as ItemDeLista[])[q - 1];
  return comPergunta(q, { opcoes: (p.opcoes as ItemDeLista[]).map((o, i) => (i === j ? { ...o, ...muda } : o)) });
};
const NOVOS = ["pergunta_outra", "outra_para", "pula_de", "pula_r1", "pula_r2", "res_titulo", "res_resumo", "meio_escada", "chave", "so_para", "teto", "ate"];
const sem = (item: ItemDeLista): ItemDeLista => Object.fromEntries(Object.entries(item).filter(([k]) => !NOVOS.includes(k)));
const semNovidades = (): Conteudo => {
  const c = comProdutos();
  return { ...c, perguntas: (c.perguntas as ItemDeLista[]).map((p) => ({ ...sem(p), opcoes: (p.opcoes as ItemDeLista[]).map(sem) })) };
};

test("conteúdo salvo antes dos campos novos: sem título por perfil, sem pulo e sem escada", () => {
  const { html } = pagina(semNovidades(), TRES);
  for (const marca of ["data-perfil", "data-pula", "data-cita", "escada"]) assert.ok(!html.includes(marca), marca);
});

test("título da pergunta e do resultado por perfil, com o padrão quando vazio", () => {
  const c = comPergunta(2, { pergunta_outra: "Pergunta de quem começa", outra_para: "1" });
  const perguntas = (c.perguntas as ItemDeLista[]).map((p, i) => i ? p : {
    ...p,
    opcoes: (p.opcoes as ItemDeLista[]).map((o, j) => (j === 0 ? { ...o, res_titulo: "Comece pelo {produto}", res_resumo: "Resumo de quem começa" } : { ...o, res_titulo: "", res_resumo: "" })),
  });
  const { html } = pagina({ ...c, perguntas }, TRES);
  assert.match(html, /id="t-p2" tabindex="-1"><span data-perfil="-">[^<]+<\/span><span data-perfil="0" hidden>Pergunta de quem começa<\/span><\/h2>/);
  assert.match(html, /id="t-res" tabindex="-1"><span data-perfil="-">Seu kit é o <span data-k="produto">Kit 11<\/span><\/span><span data-perfil="0" hidden>Comece pelo <span data-k="produto">Kit 11<\/span><\/span><\/h2>/);
  assert.match(html, /<p class="espelho"><span data-perfil="-">.+?<\/span><span data-perfil="0" hidden>Resumo de quem começa<\/span><\/p>/);
  // Sem texto para a resposta, a pergunta não ganha marcação nenhuma.
  assert.match(pagina(comPergunta(2, { pergunta_outra: "", outra_para: "1" }), TRES).html, /id="t-p2" tabindex="-1">O que[^<]*<\/h2>/);
});

test("regra de pulo vai na pergunta; só vale pergunta que vem antes", () => {
  const base = semNovidades();
  const com = (n: number, muda: ItemDeLista) => pagina({ ...base, perguntas: (base.perguntas as ItemDeLista[]).map((p, i) => (i === n - 1 ? { ...p, ...muda } : p)) }, TRES).html;
  assert.match(com(8, { pula_de: "3", pula_r1: "1", pula_r2: "4" }), /data-passo="p8"[^>]* data-pula="3:0,3"/);
  assert.match(com(8, { pula_de: "3", pula_r2: "2" }), /data-passo="p8"[^>]* data-pula="3:1"/);
  for (const html of [com(1, { pula_de: "1", pula_r1: "1" }), com(3, { pula_de: "3", pula_r1: "1" }), com(3, { pula_de: "5", pula_r1: "1" }), com(8, { pula_de: "3" })]) {
    assert.ok(!html.includes("data-pula"));
  }
});

test("linha que cita pergunta pulável é marcada, para o script esconder", () => {
  const { html } = pagina(comPergunta(8, { pula_de: "3", pula_r1: "1" }), TRES);
  assert.match(html, /<li data-check="" data-cita="8">Orçamento:/);
  assert.match(html, /<li data-cita="8"><span>Cabe no que/);
});

test("escada no meio: só com duas ou mais indicações, preço da tabela", () => {
  const c = comOpcao(7, 3, { meio_escada: true });
  const { html } = pagina(c, TRES);
  const escada = /<ul class="escada">(.+?)<\/ul>/.exec(html)?.[1] ?? "";
  assert.equal([...escada.matchAll(/<li>/g)].length, 3);
  assert.match(escada, /<li><small>Kit 11<\/small><b>20<\/b><span>R\$\u00a024,00<\/span><\/li>/);
  // O título vem antes no documento (leitor de tela e foco); o CSS é que põe a escada em cima.
  assert.match(html, /<div data-op="3" class="com-escada"[^>]*><h2 class="pergunta" id="t-m7-3"[\s\S]*?<ul class="escada">/);
  assert.ok(!pagina(c, [TRES[0]]).html.includes("escada"));
  // Só a escada, sem texto e sem print, já faz a tela do meio existir.
  const so = comOpcao(2, 0, { meio_escada: true, meio_texto: "", meio_titulo: "", meio_foto: null });
  assert.match(pagina({ ...so, perguntas: (so.perguntas as ItemDeLista[]).map((p, i) => (i === 1 ? { ...p, meio: true } : p)) }, TRES).html, /data-passo="m2"[\s\S]*?class="escada"/);
});

test("o exemplo pula o orçamento nas idades de um kit só e mostra a escada no medo do dinheiro", () => {
  const { html } = pagina(comProdutos(), TRES);
  assert.match(html, /data-passo="p8"[^>]* data-pula="3:0,3"/);
  assert.ok(html.includes('class="escada"'));
  assert.ok(html.includes('data-perfil="0"'));
});

// --- compra direta no resultado ---------------------------------------------------------------------------------

const PAGAR = "pagar.loja-exemplo.com.br";
const PAGAR_2 = "seguro.loja-exemplo.com.br";
/** A venda como a rota pública monta: links de um item e o conjunto conferido no servidor. */
function venda(skus: Record<string, { preco: number; host?: string; estoque?: number | null }>): VendaDaPagina {
  const lidos = Object.entries(skus).map(([sku, p], n) => ({
    sku, nome: `Kit ${sku}`, preco: p.preco, precoPromocional: null, estoque: p.estoque ?? null, foto: null,
    checkoutHost: p.host ?? PAGAR, checkoutToken: `TOKEN0000${n}`,
  })) as unknown as Parameters<typeof conferirSacola>[1];
  const conjunto = (itens: Parameters<typeof conferirSacola>[0]) => conferirSacola(itens, lidos, "https://www.girumo.com.br/s/loja-exemplo/quiz");
  const links = lidos.flatMap(({ sku }) => conjunto([{ sku, quantidade: 1 }]).pagamentos.map((g) => [sku, g.url] as const));
  return { sacola: "girumo_sacola", links: Object.fromEntries(links), conjunto };
}
const VENDA = venda({ "11": { preco: 480 }, "22": { preco: 760 }, "33": { preco: 1240 } });
const botoes = (html: string) => [...html.matchAll(/<a [^>]*href="(https:\/\/(?:pagar|seguro)\.[^"]+)"[^>]*>/g)].map((m) => m[0]);
const zapDoResultado = (html: string) => [...html.matchAll(/<a class="btn comprar"[^>]*href="https:\/\/wa\.me/g)].length;

test("um produto com link de pagamento: comprar no topo, no fecho e na barra, com o WhatsApp ao lado", () => {
  const { html } = pagina(comProdutos(), TRES, "publica", [], VENDA);
  const dele = botoes(html).filter((a) => a.includes('data-girumo-produto="11"'));
  assert.equal(dele.length, 3);
  for (const a of dele) assert.match(a, /\/r\/TOKEN00000:1\?/);
  assert.ok(html.includes(`<b>${PAGAR}</b>`));
  assert.match(html, /Comprar este kit por <span data-k="total">R\$\u00a0480<\/span>/);
  assert.match(html, /<div class="fecho">[\s\S]*class="btn linha" href="https:\/\/wa\.me/);
  assert.equal(zapDoResultado(html), 0);
  // A etiqueta conta o `checkout` pelo link: nada de evento próprio no botão.
  for (const a of botoes(html)) assert.ok(!a.includes("data-girumo-evento"), a);
  // Só o do cartão escolhido aparece; os outros nascem escondidos.
  assert.ok(botoes(html).filter((a) => a.includes('data-girumo-produto="22"')).every((a) => a.includes(" hidden")));
  assert.ok(dele.every((a) => !a.includes(" hidden")));
});

test("sem link de pagamento o resultado fica como antes: só o WhatsApp", () => {
  const antes = pagina(comProdutos(), TRES).html;
  assert.equal(pagina(comProdutos(), TRES, "publica", [], venda({})).html, antes);
  assert.ok(!antes.includes("data-compra"));
  assert.ok(zapDoResultado(antes) > 0);
});

test("um só com link: só ele vende, os outros seguem no WhatsApp", () => {
  const { html } = pagina(comProdutos(), TRES, "publica", [], venda({ "22": { preco: 760 } }));
  assert.ok(botoes(html).every((a) => a.includes('data-girumo-produto="22"') && a.includes('data-compra="1"')));
  assert.match(html, /<a class="btn comprar" data-compra="0 2" href="https:\/\/wa\.me/);
});

test("conjunto com quantidades: um pagamento com todos os itens e o total da tabela", () => {
  const conteudo = comProdutos();
  const [primeiro, ...resto] = conteudo.indicados as ItemDeLista[];
  conteudo.indicados = [{ ...primeiro, quantidade: "2", mais: [{ produto: ["22"], quantidade: "3" }, { produto: [] }] }, ...resto];
  const { contexto, html } = pagina(conteudo, TRES, "publica", [], VENDA);
  assert.equal(indicados(contexto)[0].total, (2 * 480 + 3 * 760) * 100);
  assert.match(botoes(html)[0], /\/r\/TOKEN00000:2,TOKEN00001:3\?/);
  assert.match(html, /data-cartao="0"[^>]* data-v-total="R\$\u00a03\.240"/);
});

test("conjunto em dois pagamentos: um botão por pagamento, dito na tela, e a barra leva aos botões", () => {
  const conteudo = comProdutos();
  const [primeiro, ...resto] = conteudo.indicados as ItemDeLista[];
  conteudo.indicados = [{ ...primeiro, mais: [{ produto: ["22"] }] }, ...resto];
  const { html } = pagina(conteudo, TRES, "publica", [], venda({ "11": { preco: 480 }, "22": { preco: 760, host: PAGAR_2 } }));
  assert.match(html, /2 pagamentos separados/);
  assert.match(html, /Pagar 1 de 2: R\$\u00a0480/);
  assert.match(html, /Pagar 2 de 2: R\$\u00a0760/);
  assert.match(html, /<div class="barra"[\s\S]*<button class="btn" type="button" data-compra="0" data-sobe=""/);
});

test("estoque menor que a quantidade do conjunto, ou produto que acabou, não vende", () => {
  const conteudo = comProdutos();
  const [primeiro, ...resto] = conteudo.indicados as ItemDeLista[];
  conteudo.indicados = [{ ...primeiro, quantidade: "5" }, ...resto];
  const pouco = venda({ "11": { preco: 480, estoque: 2 } });
  const { html } = pagina(conteudo, TRES, "publica", [], pouco);
  assert.deepEqual(botoes(html), []);
  assert.ok(zapDoResultado(html) > 0);
  // Entre abrir e tocar quem confere é o pagamento; recarregada, a página já não oferece o que acabou.
  const depois = pagina(comProdutos(), [produto("11", 480, { temEstoque: false })], "publica", [], VENDA);
  assert.deepEqual(botoes(depois.html), []);
  assert.deepEqual(indicados(depois.contexto), []);
});

test("na prévia o botão de comprar aparece sem destino", () => {
  const { html } = pagina(comProdutos(), TRES, "previa");
  assert.match(html, /<a class="btn comprar" data-compra="0"><svg/);
  assert.deepEqual(botoes(html), []);
});

test("os SKUs de um conjunto também são lidos para a página", () => {
  const conteudo = comProdutos();
  (conteudo.indicados as ItemDeLista[])[0].mais = [{ produto: ["44"] }];
  assert.ok(skusDoModelo(modeloQuiz, conteudo).includes("44"));
});

test("economia: sai da tabela, contra o preço por peça do primeiro produto à venda; sem o campo, sem linha", () => {
  const conteudo = { ...comProdutos(), res_economia: "Poupa {economia} (base {base_pecas})" };
  const linhas = [...pagina(conteudo, TRES).html.matchAll(/<p class="eco">([\s\S]*?)<\/p>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));
  // 480/20 = 24,00; 760/40 = 19,00 → 40 × 5,00; 1240/80 = 15,50 → 80 × 8,50. O primeiro não tem linha.
  assert.deepEqual(linhas, ["Poupa R$\u00a0200 (base 20)", "Poupa R$\u00a0680 (base 20)"]);
  assert.ok(!pagina({ ...comProdutos(), res_economia: "" }, TRES).html.includes('class="eco"'));
});

test("vídeo do produto: o cartão vira botão com o player e o mesmo comprar; sem vídeo, a foto de antes", () => {
  const comVideo = [produto("11", 480, { vitrine: { ...TRES[0].vitrine, video: "https://loja-exemplo.com.br/kit.mp4" } }), TRES[1], TRES[2]];
  const { html } = pagina(comProdutos(), comVideo);
  assert.equal([...html.matchAll(/<button class="thumb" type="button" data-abre="kit-0"/g)].length, 1);
  assert.match(html, /<span class="play"><i>▶<\/i>Ver em vídeo<\/span>/);
  assert.match(html, /<dialog class="player" data-janela="kit-0"[\s\S]*<video poster="https:\/\/loja-exemplo\.com\.br\/11\.jpg" src="https:\/\/loja-exemplo\.com\.br\/kit\.mp4"[\s\S]*wa\.me[\s\S]*<\/dialog>/);
  assert.ok(!/<video[^>]*autoplay/.test(html));
  assert.equal([...html.matchAll(/<span class="thumb">/g)].length, 2);
  assert.ok(!pagina(comProdutos(), TRES).html.includes('data-abre="kit-'));
});

test("quantidade que não é um número de 1 a 99: a indicação não é oferecida, nunca vendida como uma", () => {
  for (const quantidade of ["3x", "0", "-1", "1,"]) {
    const conteudo = comProdutos();
    const [primeiro, segundo, ...resto] = conteudo.indicados as ItemDeLista[];
    conteudo.indicados = [{ ...primeiro, quantidade }, { ...segundo, mais: [{ produto: ["33"], quantidade }] }, ...resto];
    assert.deepEqual(indicados(pagina(conteudo, TRES).contexto).map((x) => x.i), [2], quantidade);
  }
  const conteudo = comProdutos();
  (conteudo.indicados as ItemDeLista[])[0].quantidade = " 1 ";
  assert.equal(indicados(pagina(conteudo, TRES).contexto).length, 3);
});

test("conjunto diz o que vai nele; um produto só continua com o nome puro", () => {
  const conteudo = comProdutos();
  const [primeiro, segundo, ...resto] = conteudo.indicados as ItemDeLista[];
  conteudo.indicados = [{ ...primeiro, pecas: "", mais: [{ produto: ["22"], quantidade: "2" }] }, { ...segundo, quantidade: "3" }, ...resto];
  const { contexto, html } = pagina(conteudo, TRES, "publica", [], VENDA);
  assert.deepEqual(indicados(contexto).map((x) => x.nome), ["Kit 11 + 2× Kit 22", "3× Kit 22", "Kit 33"]);
  assert.match(html, /data-v-produto="Kit 11 \+ 2× Kit 22"/);
  assert.match(html, /<p class="qtd"><b>Kit 11 \+ 2× Kit 22<\/b>/);
});

test("escada só quando todos os degraus têm peças: os preços são todos por peça", () => {
  const c = comOpcao(7, 3, { meio_escada: true });
  const [primeiro, ...resto] = c.indicados as ItemDeLista[];
  assert.ok(!pagina({ ...c, indicados: [{ ...primeiro, pecas: "" }, ...resto] }, TRES).html.includes('class="escada"'));
});

test("tela só com a escada tem um título para o leitor de tela", () => {
  const so = comOpcao(2, 0, { meio_escada: true, meio_texto: "", meio_titulo: "", meio_foto: null });
  const perguntas = (so.perguntas as ItemDeLista[]).map((p, i) => (i === 1 ? { ...p, meio: true, meio_titulo_comum: "" } : p));
  assert.match(pagina({ ...so, perguntas }, TRES).html, /data-passo="m2"[\s\S]*?<h2 class="pergunta sr" id="t-m2-0" tabindex="-1">[^<]+<\/h2><ul class="escada">/);
});

test("na prévia a linha do pagamento não fica com o endereço em branco", () => {
  const { html } = pagina(comProdutos(), TRES, "previa");
  assert.ok(!html.includes("<b></b>"));
  assert.match(html, /<b>o endereço de pagamento<\/b>/);
});

test("quadros do resultado que citam pergunta pulada somem junto", () => {
  const conteudo = { ...comProdutos(), res_diag_titulo: "Você marcou: {r8}", res_entrega: "Vai {f8}" };
  const { html } = pagina(conteudo, TRES);
  assert.match(html, /<p class="caixa diag" data-cita="8">/);
  assert.match(html, /<div class="caixa entrega" data-cita="8">/);
});

// --- resposta de um perfil só e faixa de orçamento (M16c) -------------------------------------------------------

type Outro = { i: number; pontos: number };
const orcamento = new Function(`${ORCAMENTO}; return { recomenda, sugestao, faixa };`)() as {
  faixa: (respostas: { teto: number; ate: number }[], precos: (number | null)[]) => { limitado: boolean; teto: number; topo: number | null };
  recomenda: (ordenados: Outro[], teto: number, perfil: number) => Outro[];
  sugestao: (escada: { i: number; total: number }[], x: number, indicado: number, teto: number, topo: number) => { tipo: string; i: number } | null;
};
const linhas = (...p: number[]) => p.map((pontos, i) => ({ i, pontos }));
const ESCADA = [{ i: 0, total: 48000 }, { i: 1, total: 76000 }, { i: 2, total: 124000 }];

test("orçamento: o de mais pontos dentro do teto; no empate o do perfil e depois o menor", () => {
  assert.equal(orcamento.recomenda(linhas(2, 7, 0), 1, 1)[0].i, 0);
  assert.equal(orcamento.recomenda(linhas(2, 7, 0), 2, 0)[0].i, 1);
  assert.equal(orcamento.recomenda(linhas(3, 3, 3), 3, 1)[0].i, 1);
  assert.equal(orcamento.recomenda(linhas(3, 3, 0), 2, 2)[0].i, 0);
  // O que cabia saiu do catálogo: vale o de menor posição, não o de mais pontos.
  assert.equal(orcamento.recomenda([{ i: 2, pontos: 9 }, { i: 1, pontos: 1 }], 1, 2)[0].i, 1);
});

test("orçamento: a sugestão sobe se cabe, depois se der pra chegar, senão desce; vendo outro, volta", () => {
  assert.deepEqual(orcamento.sugestao(ESCADA, 0, 0, 2, Infinity), { tipo: "cabe", i: 1 });
  assert.deepEqual(orcamento.sugestao(ESCADA, 0, 0, 1, 80000), { tipo: "chegar", i: 1 });
  assert.equal(orcamento.sugestao(ESCADA, 0, 0, 1, 50000), null);
  assert.deepEqual(orcamento.sugestao(ESCADA, 1, 1, 2, 80000), { tipo: "menor", i: 0 });
  assert.deepEqual(orcamento.sugestao(ESCADA, 2, 2, 3, Infinity), { tipo: "menor", i: 1 });
  assert.deepEqual(orcamento.sugestao(ESCADA, 1, 0, 1, 80000), { tipo: "vendo", i: 0 });
});

test("orçamento: o que as respostas declaram; só o até também limita a posição", () => {
  const precos = [48000, 76000, 124000];
  assert.deepEqual(orcamento.faixa([{ teto: 0, ate: 0 }], precos), { limitado: false, teto: Infinity, topo: Infinity });
  assert.deepEqual(orcamento.faixa([{ teto: 1, ate: 2 }], precos), { limitado: true, teto: 1, topo: 80000 });
  assert.deepEqual(orcamento.faixa([{ teto: 0, ate: 1 }], precos), { limitado: true, teto: 1, topo: 50000 });
  assert.deepEqual(orcamento.faixa([{ teto: 3, ate: 0 }], precos), { limitado: true, teto: 3, topo: Infinity });
  // Sem o preço do produto do "até" (fora do catálogo), não há teto de valor para sugerir: nunca "sem limite".
  assert.deepEqual(orcamento.faixa([{ teto: 1, ate: 2 }], [48000, null, 124000]), { limitado: true, teto: 1, topo: null });
});

test("orçamento: o que passa do até não \"cabe\"; nada cabendo, não se sugere subir", () => {
  assert.deepEqual(orcamento.sugestao(ESCADA, 0, 0, 3, 50000), null);
  assert.equal(orcamento.sugestao(ESCADA, 0, 0, 1, null as unknown as number), null);
  assert.deepEqual(orcamento.sugestao(ESCADA, 0, 0, 2, null as unknown as number), { tipo: "cabe", i: 1 });
  // O indicado já passa do teto (o que cabia saiu do catálogo).
  assert.equal(orcamento.sugestao(ESCADA.slice(1), 1, 1, 1, Infinity), null);
});

test("orçamento: o preço de cada posição sai do catálogo mesmo sem o produto à venda", () => {
  const { html } = pagina(comProdutos(), [TRES[0], produto("22", 760, { temEstoque: false }), TRES[2]]);
  assert.match(html, /class="caixa outro"[^>]* data-precos="48000,76000,124000"/);
  assert.match(pagina(comProdutos(), [TRES[0], TRES[2]]).html, /data-precos="48000,,124000"/);
});

test("linha que cita a pergunta do orçamento ou a de respostas de um perfil fica marcada", () => {
  const perguntas = structuredClone(comProdutos().perguntas) as ItemDeLista[];
  delete perguntas[7].pula_de;
  (perguntas[1].opcoes as ItemDeLista[]).forEach((o) => (o.so_para = "comecando"));
  const { html } = pagina({ ...comProdutos(), perguntas, res_porque: [{ texto: "Cabe: {r8}" }, { texto: "Medo: {r2}" }] }, TRES);
  assert.match(html, /<li data-cita="8">/);
  assert.match(html, /<li data-cita="2">/);
});

test("resposta de um perfil: nasce escondida, aponta pela chave e não por posição", () => {
  const { html } = pagina(comProdutos(), TRES);
  assert.match(html, /data-q="2" data-i="3" data-so="1:0" hidden/);
  const perguntas = structuredClone(comProdutos().perguntas) as ItemDeLista[];
  const primeiras = perguntas[0].opcoes as ItemDeLista[];
  primeiras.push(primeiras.shift()!);
  assert.match(pagina({ ...comProdutos(), perguntas }, TRES).html, /data-q="2" data-i="3" data-so="1:2" hidden/);
  // Na prévia todas aparecem.
  assert.ok(!/data-so="1:0" hidden/.test(pagina(comProdutos(), TRES, "previa").html));
});

test("resposta de um perfil: apontar para resposta apagada ou que vem depois não esconde nada", () => {
  for (const muda of [
    (p: ItemDeLista[]) => void (p[0].opcoes as ItemDeLista[]).shift(),
    (p: ItemDeLista[]) => void p.push(p.shift()!),
  ]) {
    const perguntas = structuredClone(comProdutos().perguntas) as ItemDeLista[];
    muda(perguntas);
    assert.ok(!pagina({ ...comProdutos(), perguntas }, TRES).html.includes("data-so="));
  }
});

test("etiquetas: a resposta de um perfil só vale junto com a resposta de que depende", () => {
  const conteudo = comProdutos();
  const extra = "Escolher mal no primeiro pedido";
  assert.deepEqual(etiquetas(conteudo, `Tô começando agora\n${extra}`, marca), ["Tô começando agora", extra]);
  assert.deepEqual(etiquetas(conteudo, `Tenho loja\n${extra}`, marca), ["Tenho loja"]);
  assert.deepEqual(etiquetas(conteudo, `\n${extra}`, marca), []);
});

test("quiz publicado antes (sem chave, so_para, teto ou até) sai como antes", () => {
  const perguntas = (structuredClone(comProdutos().perguntas) as ItemDeLista[]).map((p) => ({
    ...p,
    opcoes: (p.opcoes as ItemDeLista[])
      .filter((o) => !o.so_para)
      .map((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !["chave", "teto", "ate"].includes(k))) as ItemDeLista),
  }));
  const conteudo: Conteudo = { ...comProdutos(), perguntas };
  const semNovos = Object.fromEntries(Object.entries(conteudo).filter(([k]) => !["res_outro_cabe", "res_outro_menor", "res_outro_vendo"].includes(k)));
  const { html } = pagina(semNovos, TRES);
  for (const marcaNova of ["data-so=", "data-teto=", "data-ate=", "data-cabe=", "data-menor=", "data-vendo="]) {
    assert.ok(!html.includes(marcaNova), marcaNova);
  }
  assert.equal(html, pagina({ ...semNovos, res_outro_cabe: "x", res_outro_menor: "y" }, TRES).html);
});

// --- quiz por resposta: sem os campos novos, nada muda ------------------------------------------------------------

const RETRATO = [
  "5793e69611d73062b692b6ddfddc4440c8fb44cb251452199cb2fe77a5283444",
  "00e31cbee475ab507f19a1f01a6804cd29be081e06d40ecf9e8dd47ede12858a",
  "fd553b28c6c8db12a4cf09418dd71a48aa755b034aa16e73d68156b3c7d8639a",
  "f3cd19ab64014da7714965e98c3d9724ea4c13b4ed671f16ae7e266b205835da",
  "fbf7dcabb6d99a93e01cbb562ea83927f8b02f27584fc91fb30b01d8d7843851",
];

/** O corpo do exemplo (sem <script> nem <style>) nos caminhos que o resultado tem. O <head> é de `render.ts`, e muda sem o quiz. */
function retrato(): string[] {
  const comVideo = [produto("11", 480, { vitrine: { ...TRES[0].vitrine, video: "https://loja-exemplo.com.br/kit.mp4" } }), TRES[1], TRES[2]];
  return [
    pagina(comProdutos(), TRES),
    pagina(comProdutos(), TRES, "previa"),
    pagina(comProdutos(), TRES, "publica", [], VENDA),
    pagina(comProdutos(), comVideo, "publica", [], VENDA),
    pagina({ ...comProdutos(), res_economia: "Poupa {economia} (base {base_pecas})" }, [produto("11", 480, { temEstoque: false }), TRES[1], TRES[2]]),
  ].map(({ html }) => createHash("sha256").update(html.slice(html.indexOf("<body>"))).digest("hex"));
}

test("quiz sem os campos novos rende o mesmo HTML, byte a byte", () => {
  assert.deepEqual(retrato(), RETRATO);
});

type Cartao = { n: number; i: number; troca: boolean; vale: boolean };
const regras = new Function(`${REGRAS}; return { porPosicao, vale, maiorMinimo };`)() as {
  porPosicao: (cartoes: Cartao[]) => Cartao[];
  vale: (quando: string, x: { pecas: number; cada: number }, base: { pecas: number; cada: number }, minimo: number | null, noTeto?: boolean) => boolean;
  maiorMinimo: (lidos: (string | null)[]) => number | null;
};
const cartao = (n: number, i: number, troca = false, vale = false): Cartao => ({ n, i, troca, vale });
const escolhidos = (lista: Cartao[]) => regras.porPosicao(lista).map((c) => c.n);

test("troca: vale o produto da resposta dada; sem a resposta, o normal; a ordem é a das posições", () => {
  assert.deepEqual(escolhidos([cartao(0, 0), cartao(1, 1), cartao(2, 0, true, true)]), [2, 1]);
  assert.deepEqual(escolhidos([cartao(0, 0), cartao(1, 1), cartao(2, 0, true, false)]), [0, 1]);
  // O normal acabou: a posição só existe para quem deu a resposta.
  assert.deepEqual(escolhidos([cartao(1, 1), cartao(2, 0, true, true)]), [2, 1]);
  assert.deepEqual(escolhidos([cartao(1, 1), cartao(2, 0, true, false)]), [1]);
});

test("troca: duas para a mesma posição, vale a primeira cuja resposta foi dada", () => {
  const com = (a: boolean, b: boolean) => escolhidos([cartao(0, 0), cartao(1, 0, true, a), cartao(2, 0, true, b)]);
  assert.deepEqual([com(true, true), com(false, true), com(false, false)], [[1], [2], [0]]);
});

test("troca numa posição igual ao teto do orçamento: cabe e sobe na escada como o produto normal", () => {
  const validos = regras.porPosicao([cartao(0, 0), cartao(1, 1), cartao(2, 2), cartao(3, 1, true, true)]);
  assert.deepEqual(validos.map((c) => c.n), [0, 3, 2]);
  const ordenados = ordenar(["0,3,0"], validos.map((c) => c.i));
  assert.equal(orcamento.recomenda(ordenados, 2, 0)[0].i, 1);
  assert.deepEqual(orcamento.sugestao(ESCADA, 0, 0, 2, Infinity), { tipo: "cabe", i: 1 });
});

test("motivo por situação: dá conta a partir do mínimo, exatamente no limite também", () => {
  const x = { pecas: 40, cada: 1900 };
  assert.equal(regras.vale("da_conta", x, x, 40), true);
  assert.equal(regras.vale("nao_da", x, x, 40), false);
  assert.equal(regras.vale("da_conta", x, x, 41), false);
  assert.equal(regras.vale("nao_da", x, x, 41), true);
  // Sem mínimo nas respostas, ou produto sem peças: nenhuma das duas.
  for (const [p, minimo] of [[x, null], [{ pecas: 0, cada: 1900 }, 10]] as const) {
    assert.equal(regras.vale("da_conta", p, x, minimo), false);
    assert.equal(regras.vale("nao_da", p, x, minimo), false);
  }
  // Não dá conta e o orçamento não deixa subir: as duas coisas juntas.
  assert.equal(regras.vale("nao_da_teto", x, x, 41, true), true);
  assert.equal(regras.vale("nao_da_teto", x, x, 40, true), false);
  assert.equal(regras.vale("nao_da_teto", x, x, 41, false), false);
  assert.equal(regras.vale("nao_da_teto", x, x, null, true), false);
  assert.equal(regras.maiorMinimo([null, "20", "", "8"]), 20);
  assert.equal(regras.maiorMinimo(["0"]), 0);
  assert.equal(regras.maiorMinimo([null, ""]), null);
});

test("motivo por situação: preço por peça igual ao do 1º não economiza", () => {
  const base = { pecas: 20, cada: 2400 };
  for (const [cada, economiza] of [[2399, true], [2400, false], [2401, false]] as const) {
    assert.equal(regras.vale("economiza", { pecas: 40, cada }, base, null), economiza);
    assert.equal(regras.vale("nao_economiza", { pecas: 40, cada }, base, null), !economiza);
  }
  assert.equal(regras.vale("nao_economiza", { pecas: 0, cada: 1 }, base, null), false);
  assert.equal(regras.vale("", base, base, null), true);
});

// --- produto que entra no lugar, motivos e frase por resposta -----------------------------------------------------

const BEBE = produto("44", 300);
/** O exemplo com a 1ª idade identificada e um 4º item que entra no lugar do 1º para quem a marcar. */
function comTroca(troca: ItemDeLista = {}, muda: ItemDeLista = {}): Conteudo {
  const c = comOpcao(3, 0, { chave: "bebe", minimo: "30" });
  const item = { produto: ["44"], pecas: "24", unidade: "peças", no_lugar: "1", so_para: "bebe", ...troca };
  return { ...c, indicados: [...(c.indicados as ItemDeLista[]), item], ...muda };
}
const COM_BEBE = [...TRES, BEBE];
const artigos = (html: string) => [...html.matchAll(/<article class="kit-card"[^>]*>/g)].map((m) => m[0]);

test("troca: o cartão sai escondido, na posição do outro, com preço e botão dele", () => {
  const { contexto, html } = pagina(comTroca(), COM_BEBE, "publica", [], venda({ "11": { preco: 480 }, "44": { preco: 300 } }));
  assert.deepEqual(indicados(contexto).map((x) => [x.i, x.n]), [[0, 0], [1, 1], [2, 2], [0, 3]]);
  assert.match(artigos(html)[3], /data-cartao="0" data-item="3" data-so="3:0"[^>]* data-v-produto="Kit 44"[^>]* hidden>/);
  assert.ok(!artigos(html)[0].includes("data-so") && !artigos(html)[0].includes(" hidden"));
  const dele = botoes(html).filter((a) => a.includes('data-girumo-produto="44"'));
  assert.ok(dele.length && dele.every((a) => a.includes('data-compra="3"') && a.includes(" hidden")));
  assert.match(html, /data-precos="48000,76000,124000,"/);
});

test("troca: sem estoque, escondido ou com a resposta apagada, a posição fica com o produto normal", () => {
  const casos: [Conteudo, ProdutoNaPagina[]][] = [
    [comTroca(), [...TRES, produto("44", 300, { temEstoque: false })]],
    [comTroca(), [...TRES, produto("44", 300, { vitrine: { ...BEBE.vitrine, visivel: false } })]],
    [comTroca({ so_para: "apagada" }), COM_BEBE],
  ];
  for (const [conteudo, produtos] of casos) assert.deepEqual(indicados(pagina(conteudo, produtos).contexto).map((x) => x.n), [0, 1, 2]);
});

test("troca: com um dos dois campos só, o item é um produto como os outros", () => {
  for (const falta of [{ no_lugar: "" }, { so_para: "" }] as ItemDeLista[]) {
    const { contexto } = pagina(comTroca(falta), COM_BEBE);
    assert.deepEqual(indicados(contexto).map((x) => [x.i, x.troca]), [[0, null], [1, null], [2, null], [3, null]]);
  }
});

const comEscada = (c: Conteudo): Conteudo => ({
  ...c,
  perguntas: (c.perguntas as ItemDeLista[]).map((p, i) => (i === 6 ? { ...p, opcoes: (p.opcoes as ItemDeLista[]).map((o, j) => (j === 3 ? { ...o, meio_escada: true } : o)) } : p)),
});

test("troca: a escada mostra os de sempre e diz para quem some; a base do preço por peça acompanha", () => {
  const { html } = pagina(comEscada(comTroca({}, { res_economia: "Poupa {economia} (base {base_pecas})" })), COM_BEBE);
  assert.match(html, /<ul class="escada" data-trocas="3:0"><li><small>Kit 11<\/small><b>20<\/b><span>R\$\u00a024,00<\/span><\/li><li><small>Kit 22/);
  assert.ok(!/<ul class="escada"[^>]*>(?:(?!<\/ul>).)*Kit 44/.test(html));
  // 760/40 = 19,00 contra 24,00 (base 20 peças) ou 12,50 (base 24, a da troca: não poupa).
  assert.match(artigos(html)[1], /data-cartao="1"/);
  assert.match(html, /<p class="eco" data-base="0">Poupa R\$\u00a0200 \(base 20\)<\/p>/);
  assert.ok(!html.includes('data-base="3"'));
});

test("grade e motivo do produto: os dele tomam o lugar dos do resultado", () => {
  const c = comTroca({ grade_rotulo: "Tamanhos", grade_valor: "Só {pecas}", porque: "Feito pra bebê, {base_diferenca} a menos que o {base}." });
  const { html } = pagina(c, COM_BEBE);
  assert.match(html, /<p class="grade"><span>Tamanhos<\/span> <b>Só <span data-k="pecas">24<\/span><\/b>/);
  assert.equal([...html.matchAll(/<span>Pra<\/span>/g)].length, 3);
  assert.match(html, /<li data-do="3" data-pede="base_diferenca" hidden><span>Feito pra bebê, <span data-k="base_diferenca">R\$\u00a011,50<\/span> a menos que o <span data-k="base">Kit 11<\/span>\.<\/span><\/li>/);
  // No produto que abre, o motivo dele entra e o primeiro de sempre sai.
  const aberto = comProdutos();
  (aberto.indicados as ItemDeLista[])[0].porque = "O primeiro pedido.";
  assert.match(pagina(aberto, TRES).html, /<ul class="porque"><li data-do="0"><span>O primeiro pedido\.<\/span><\/li><li hidden><span>É o kit/);
});

test("motivos por situação e frase por resposta nascem escondidos; apontando resposta apagada, não saem", () => {
  const c = comTroca({}, {
    res_porque: [
      { texto: "Só bebê", so_para: "bebe" },
      { texto: "Dá conta", quando: "da_conta" },
      { texto: "Sai {base_diferenca} a menos que o {base}", quando: "economiza" },
      { texto: "Some", so_para: "apagada" },
      { texto: "Para todos" },
    ],
    fecho_frases: [{ so_para: "bebe", texto: "Vai no {pecas} do {base}." }, { so_para: "apagada", texto: "Some" }],
  });
  const { html } = pagina(c, COM_BEBE);
  assert.match(html, /<li data-so="3:0" hidden><span>Só bebê/);
  assert.match(html, /<li data-quando="da_conta" hidden><span>Dá conta/);
  assert.match(html, /<li data-pede="base_diferenca" data-quando="economiza" hidden>/);
  assert.match(html, /<li><span>Para todos<\/span><\/li>/);
  assert.ok(!html.includes("Some"));
  assert.match(html, /<p class="sucesso" data-fecho="">[\s\S]*?<\/p><p class="sucesso" data-frase="" data-so="3:0" hidden>Vai no <span data-k="pecas">20<\/span> do <span data-k="base">Kit 11<\/span>\.<\/p>/);
  assert.match(html, /data-i="0"[^>]* data-minimo="30"/);
  // Na prévia os motivos aparecem todos.
  assert.ok(!/<li data-so="3:0" hidden>/.test(pagina(c, COM_BEBE, "previa").html));
});

test("as marcas do 1º produto só valem nos motivos, na frase e no motivo do produto", () => {
  assert.match(pagina({ ...comProdutos(), res_entrega: "Fica {base}" }, TRES).html, /<p>Fica \{base\}<\/p>/);
});

test("as frases novas pedem confirmação ao publicar, e o mínimo só aceita número", () => {
  const c = comTroca({ porque: "Feito pra bebê." }, { fecho_frases: [{ so_para: "bebe", texto: "Vai no tamanho dele." }, { texto: "Sem resposta" }] });
  (c.perguntas as ItemDeLista[])[2] = { ...(c.perguntas as ItemDeLista[])[2], opcoes: ((c.perguntas as ItemDeLista[])[2].opcoes as ItemDeLista[]).map((o, j) => (j ? o : { ...o, minimo: "trinta" })) };
  const faltas = faltaParaPublicar({ modelo: modeloQuiz, conteudo: c, marca, grupos: {}, chats: [], caminhos: [], confirmadas: [], escondidas: [] });
  const de = (campo: string) => faltas.find((f) => f.campo === campo);
  assert.deepEqual(de("indicados.3.porque")?.frases, ["Feito pra bebê."]);
  assert.equal(de("fecho_frases.0.texto")?.confirmar, "fecho_frases.texto");
  assert.equal(de("fecho_frases.1.so_para")?.motivo, "falta");
  assert.equal(de("perguntas.2.opcoes.0.minimo")?.aviso, "Escreva só o número, sem letras.");
});

test("escada: só some para quem troca um dos três degraus; a troca não precisa dizer as peças", () => {
  assert.match(pagina(comEscada(comTroca({ pecas: "" })), COM_BEBE).html, /<ul class="escada" data-trocas="3:0">/);
  const c = comTroca({ no_lugar: "4" });
  const quarto = { produto: ["55"], pecas: "10", unidade: "peças" };
  const [um, dois, tres, troca] = c.indicados as ItemDeLista[];
  const { html } = pagina(comEscada({ ...c, indicados: [um, dois, tres, quarto, troca] }), [...COM_BEBE, produto("55", 100)]);
  assert.match(html, /<ul class="escada"><li>/);
});

test("orçamento: degrau de cima custa mais que o produto à mostra, o de baixo custa menos", () => {
  const fora = [53700, 79500, 149000, 53700, 65700].map((total, i) => ({ i, total }));
  assert.deepEqual(orcamento.sugestao(fora, 2, 2, 3, Infinity), { tipo: "menor", i: 1 });
  assert.deepEqual(orcamento.sugestao(fora.slice(0, 3), 1, 1, 3, Infinity), { tipo: "cabe", i: 2 });
  // Nem de cima nem de baixo: o vizinho mais caro não é "menor".
  assert.equal(orcamento.sugestao([{ i: 0, total: 90000 }, { i: 1, total: 50000 }], 1, 1, 2, Infinity), null);
});

// --- a mesma resposta noutra frase, motivos em fila, texto de quem pula e a loja antes da prova -------------------

const motivosDe = (html: string) => [...(/<ul class="porque">(.*?)<\/ul>/.exec(html)?.[1] ?? "").matchAll(/<li([^>]*)>(.*?)<\/li>/g)].map((m) => [m[2].replace(/<[^>]+>/g, ""), m[1].trim()]);

test("{o3} é o outro jeito de dizer a resposta; vazio, vale o da frase", () => {
  const c = comOpcao(3, 0, { chave: "bebe", outra: "de bebê" });
  const { html } = pagina({ ...c, fecho_sucesso: "Pediu roupa {o3}, você tem. ({o4})", fecho_zap_mensagem: "Vendo {o3}, {o4}" }, TRES);
  assert.match(html, /data-q="3" data-i="0"[^>]* data-f="pra bebê, no P, M e G" data-o="de bebê"/);
  assert.equal([...html.matchAll(/ data-o="/g)].length, 1);
  assert.match(html, /Pediu roupa <span data-k="o3">de bebê<\/span>, você tem\. \(<span data-k="o4">mais menina<\/span>\)/);
  assert.match(html, /href="https:\/\/wa\.me\/5511900000000\?text=Vendo%20de%20beb%C3%AA%2C%20mais%20menina"/);
  // Citar pergunta que pode ser pulada esconde a linha, como com {r8} e {f8}.
  assert.match(pagina({ ...c, res_porque: [{ texto: "Cabe: {o8}" }] }, TRES).html, /<li data-cita="8">/);
});

test("motivos em fila: marcado, o de baixo espera o de cima não aparecer", () => {
  const { html } = pagina({ ...comProdutos(), res_porque: [{ texto: "A", quando: "da_conta" }, { texto: "B", quando: "nao_da_teto", senao: true }, { texto: "C", senao: true }, { texto: "D" }] }, TRES);
  assert.deepEqual(motivosDe(html), [
    ["A", 'data-quando="da_conta" hidden'],
    ["B", 'data-quando="nao_da_teto" data-senao="" hidden'],
    ["C", 'data-senao="" hidden'],
    ["D", ""],
  ]);
});

test("motivos em fila: sem motivo em cima, o marcado é o começo da fila", () => {
  const { html } = pagina({ ...comProdutos(), res_porque: [
    { texto: "Primeiro", senao: true },
    { texto: "Apagado", so_para: "apagada" },
    { texto: "Começo", senao: true },
    { texto: "Apagado no meio", so_para: "apagada", senao: true },
    { texto: "Continua", senao: true },
  ] }, TRES);
  assert.deepEqual(motivosDe(html), [["Primeiro", ""], ["Começo", ""], ["Continua", 'data-senao="" hidden']]);
});

test("tela do meio: o texto de quem pula a próxima pergunta nasce escondido, com o produto dentro", () => {
  const c = comOpcao(7, 3, { meio_texto: "Cabe na próxima.", meio_pulo: "É um só: {pecas} {unidade} por {total}." });
  const { html } = pagina(c, TRES);
  assert.match(html, /<p class="lead" data-sem-pulo="">Cabe na próxima\.<\/p><p class="lead" data-pulo="8" hidden>É um só: <span data-k="pecas">20<\/span> <span data-k="unidade">conjuntos<\/span> por <span data-k="total">R\$\u00a0480<\/span>\.<\/p>/);
  assert.match(pagina(c, TRES, "previa").html, /<p class="lead" data-pulo="8">É um só/);
  // Depois da última pergunta não há o que pular.
  const ultima = { ...c, perguntas: (c.perguntas as ItemDeLista[]).slice(0, 7) };
  assert.ok(!pagina(ultima, TRES).html.includes("É um só"));
  const faltas = faltaParaPublicar({ modelo: modeloQuiz, conteudo: c, marca, grupos: {}, chats: [], caminhos: [], confirmadas: [], escondidas: [] });
  assert.deepEqual(faltas.find((f) => f.confirmar === "perguntas.opcoes.meio_pulo")?.frases, ["É um só: {pecas} {unidade} por {total}."]);
});

test("a loja antes da prova: marca a resposta escolhida; apagada, fica a ordem de sempre", () => {
  const c = comOpcao(7, 0, { chave: "longe" });
  assert.match(pagina({ ...c, loja_antes: "longe" }, TRES).html, /<div class="bloco" data-antes="7:0" data-parte="loja">/);
  for (const loja_antes of ["", "apagada"]) assert.ok(!pagina({ ...c, loja_antes }, TRES).html.includes("data-antes"));
});
