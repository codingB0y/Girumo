/**
 * Página de produto: a etiqueta com o vídeo, o que vem, a conta da revenda, a loja, a prova, as perguntas e o fecho.
 * Uma linha de `site_pages` atende todos: `c.filho` é o slug do produto.
 *
 * Nome, foto, preço, estoque e link vêm do catálogo. A loja escreve os textos uma vez e, por produto, só o que o
 * catálogo não sabe (`extras`). As marcas como `{preco_peca}` são contas sobre o preço da tabela. O que muda com a
 * variação sai em `<g-v data-v>`, uma vez por SKU (as fotos, uma vez por conjunto): o script só mostra a escolhida.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";
import { nomeComum } from "@/lib/produtos/tela";

import { dinheiroDoBrinde, ICONE_DO_BRINDE } from "../brinde";
import { slugDaCategoria } from "../caminho";
import { valorDe } from "../campos";
import { agruparPorProduto, enderecoDaFoto, reais, valorEmReais, type Cartao, pecasDe } from "../catalogo/produtos";
import { SIMBOLOS } from "../catalogo/icones";
import { CSS_DO_LACO, dadosDoLaco } from "../laco";
import {
  acabou, AJUDA_DO_BOTAO_ESGOTADO, aLoja, atalhosDaLoja, avisos, campo, CAMPOS_DO_CARIMBO, carimboDe, duvidas, foto, frase, pedir, PROMESSA, rico, rodape, tag, tamanhoDe, temVideo, topo, fechar,
  modeloLoja, perguntarReposicao, temReposicao, type Trocas,
} from "../loja";
import { gavetaCompleta, SCRIPT_DA_GAVETA } from "../loja/gaveta";
import { ICONE_DA_SACOLA } from "../loja/icones";
import { guardarVisto, SCRIPT_DO_PRODUTO } from "../loja/visto";
import { ancora, imagemDaFoto, imagemDoProduto, itens, ligado, parte, texto, textoCru, videoDoCampo } from "../partes";
import { precoDeVenda } from "../sacola/conferir";
import { comprar, freteDasOpcoes } from "../sacola/marcacao";
import { SCRIPT_DA_SACOLA } from "../sacola/script.gerado";
import type { Campo, ContextoDaPagina, ItemDeLista, Modelo, Parte, ProdutoNaPagina, ValorDeFoto } from "../tipos";
import { CSS } from "./css";
import { DETALHE_DE_EXEMPLO, EXEMPLO, PARECIDOS_DE_EXEMPLO, PRODUTO_DE_EXEMPLO } from "./exemplo";
import { ICONES_DOS_FATOS } from "./icones";
import type { MarcaDoProduto } from "./marcas";
import { SCRIPT } from "./script";

const PASTA_DO_EXEMPLO = "/modelos/produto/";
const PARECIDOS_MAX = 6;

/** O produto da página: os SKUs dele, o que abre marcado e o que a loja escreveu sobre ele. */
export type Produto = {
  skus: ProdutoNaPagina[]; cartao: Cartao; marcado: number; extras: ItemDeLista[]; exemplo: boolean;
  /** SKU → a posição dele em `extras`. */
  posicoes: ReadonlyMap<string, number>;
};

export function produtoDaPagina(c: ContextoDaPagina): Produto | null {
  let skus = c.filho ? c.produtos.filter((p) => p.slug === c.filho) : c.produtos.filter((p) => p.produto === c.produtos[0]?.produto);
  const exemplo = !skus.length && !c.filho && c.modo === "previa";
  if (exemplo) skus = [PRODUTO_DE_EXEMPLO];
  if (!skus.length) return null;
  const marcado = Math.max(0, skus.findIndex((p) => p.temEstoque));
  const posicoes = new Map<string, number>();
  itens(c, "extras").forEach((e, n) => {
    const sku = (valorDe(e, "produto") as string[] | null)?.[0];
    if (sku !== undefined && !posicoes.has(sku)) posicoes.set(sku, n);
  });
  const extras = exemplo ? [DETALHE_DE_EXEMPLO] : extrasDe(c, skus, posicoes);
  return { skus, cartao: agruparPorProduto(skus)[0]!, marcado, extras, exemplo, posicoes };
}

const palavraEscrita = (e: ItemDeLista): ItemDeLista => ({
  nome_um: textoCru(e, "nome_um").trim(),
  nome_varias: textoCru(e, "nome_varias").trim(),
  feminino: ligado(e, "feminino"),
});

/** Como chamar o que vem no produto. Sem o singular, é "peça": o plural sozinho não diz o gênero. */
function palavra(extra: ItemDeLista): { um: string; varias: string; feminino: boolean } {
  const { nome_um: um, nome_varias: varias, feminino } = palavraEscrita(extra) as { nome_um: string; nome_varias: string; feminino: boolean };
  return um ? { um, varias: varias || `${um}s`, feminino } : { um: "peça", varias: "peças", feminino: true };
}

const ordinal = (n: number, feminino: boolean) => `${n}${feminino ? "ª" : "º"}`;

/**
 * O que a loja disse de cada SKU; o texto que faltar, de outra variação do produto. As peças nunca: senão o preço por
 * peça sairia errado.
 */
function extrasDe(c: ContextoDaPagina, skus: readonly ProdutoNaPagina[], posicoes: ReadonlyMap<string, number>): ItemDeLista[] {
  const lista = itens(c, "extras");
  const deles = skus.map((p) => lista[posicoes.get(p.sku) ?? -1] ?? {});
  const emprestado = (nome: string) => deles.reduce((achado, e) => achado || textoCru(e, nome), "");
  const [unidade, chamada, revenda, duracao, nota, previa] = ["unidade", "chamada", "revenda", "duracao", "nota_fotos", "previa"].map(emprestado) as [string, string, string, string, string, string];
  // O nome no singular, no plural e o gênero andam juntos: vêm todos da mesma variação. Só o plural não é um nome.
  const nomeada = (e: ItemDeLista) => Boolean(textoCru(e, "nome_um").trim());
  const deOutra = deles.find(nomeada);
  const embaixo = (e: ItemDeLista) => textoCru(e, "unidade") || unidade || textoCru(c.conteudo, "unidade");
  // O jeito curto é de um "embaixo do preço": só serve a quem mostra o mesmo.
  const daCurta = deles.find((e) => textoCru(e, "unidade_curta"));
  const curtaPara = (e: ItemDeLista) => (daCurta && embaixo(daCurta) === embaixo(e) ? textoCru(daCurta, "unidade_curta") : "");
  return deles.map((e) => ({
    ...palavraEscrita(nomeada(e) ? e : (deOutra ?? e)),
    unidade_curta: textoCru(e, "unidade_curta") || curtaPara(e),
    pecas: textoCru(e, "pecas"),
    unidade: embaixo(e),
    chamada: textoCru(e, "chamada") || chamada,
    revenda: textoCru(e, "revenda") || revenda,
    duracao: textoCru(e, "duracao") || duracao,
    nota_fotos: textoCru(e, "nota_fotos") || nota,
    previa,
  }));
}

/** `R$ 537` sem quebrar no meio. */
const dinheiro = (n: number) => reais(n).replace(" ", "\u00a0");
const centavos = (n: number) => Math.round(n * 100);

const noKit = (p: Produto, i: number) => (p.skus[i]!.vitrine.noKit.length ? p.skus[i]!.vitrine.noKit : p.cartao.vitrine.noKit);
const idades = (p: Produto, i: number) => p.skus[i]!.vitrine.idades ?? p.cartao.vitrine.idades ?? "";
const selo = (p: Produto, i: number) => p.skus[i]!.vitrine.selo ?? p.cartao.vitrine.selo ?? "";
export const resumo = (p: Produto, i: number) => p.skus[i]!.vitrine.resumo ?? p.cartao.vitrine.resumo ?? "";

/** As marcas de um SKU, sem escapar. Sem valor, "" (e o texto que a cita some). */
export function valoresDasMarcas(c: ContextoDaPagina, p: Produto, i: number): Record<MarcaDoProduto, string> {
  const sku = p.skus[i]!;
  const extra = p.extras[i]!;
  const total = precoDeVenda(sku);
  const pecas = pecasDe(textoCru(extra, "pecas"));
  const porPeca = pecas ? centavos(total / pecas) / 100 : 0;
  const revenda = valorEmReais(textoCru(extra, "revenda")) ?? 0;
  // Sem revenda acima do custo não há conta a mostrar.
  const vale = porPeca > 0 && revenda > porPeca;
  const pagaEm = vale ? Math.ceil(centavos(total) / centavos(revenda)) : 0;
  const cnpj = c.marca.cnpj?.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");
  const { um, varias, feminino } = palavra(extra);
  const unidade = textoCru(extra, "unidade");
  return {
    loja: c.marca.nome || "nossa loja",
    produto: p.cartao.nome,
    kit: noKit(p, i).join(", "),
    idades: idades(p, i),
    pecas: pecas ? String(pecas) : "",
    unidade,
    cada: textoCru(extra, "unidade_curta") || unidade,
    um,
    varias,
    ordinal: pagaEm ? ordinal(pagaEm, feminino) : "",
    o: feminino ? "a" : "o",
    os: feminino ? "as" : "os",
    no: feminino ? "na" : "no",
    do: feminino ? "da" : "do",
    os_outros: feminino ? "as outras" : "os outros",
    preco_peca: porPeca ? dinheiro(porPeca) : "",
    preco: dinheiro(total),
    total: dinheiro(total),
    revenda: vale ? dinheiro(revenda) : "",
    sobra: vale ? dinheiro((centavos(revenda) - centavos(porPeca)) / 100) : "",
    paga_em: pagaEm ? String(pagaEm) : "",
    sobram: pagaEm && pecas > pagaEm ? String(pecas - pagaEm) : "",
    lucro: vale ? dinheiro((centavos(revenda) * pecas - centavos(total)) / 100) : "",
    cnpj: cnpj ?? "",
  };
}

/** As mesmas, escapadas: é como entram no HTML. */
const marcasDo = (c: ContextoDaPagina, p: Produto, i: number): Trocas =>
  Object.fromEntries(Object.entries(valoresDasMarcas(c, p, i)).map(([k, v]) => [k, escapeHtml(v)]));

/**
 * O que um pedaço mostra em cada SKU: se for igual em todos, sai uma vez; senão, uma cópia por SKU, só a marcada à vista.
 */
function porSku(p: Produto, de: (i: number) => string): string {
  const todos = p.skus.map((_s, i) => de(i));
  if (todos.every((h) => h === todos[0])) return todos[0]!;
  return todos
    .map((h, i) => (h ? `<g-v data-v="${escapeHtml(p.skus[i]!.sku)}"${i === p.marcado ? "" : " hidden"}>${h}</g-v>` : ""))
    .join("");
}

/** Como `porSku`, mas o pedaço repetido sai uma vez só, com todos os SKUs dele: é o caso das fotos. */
function porConjunto(p: Produto, de: (i: number) => string): string {
  const grupos = new Map<string, number[]>();
  p.skus.forEach((_s, i) => {
    const html = de(i);
    grupos.set(html, [...(grupos.get(html) ?? []), i]);
  });
  if (grupos.size === 1) return [...grupos.keys()][0]!;
  return [...grupos]
    .map(([html, dos]) =>
      html ? `<g-v data-v="${escapeHtml(dos.map((i) => p.skus[i]!.sku).join(" "))}"${dos.includes(p.marcado) ? "" : " hidden"}>${html}</g-v>` : "")
    .join("");
}

/** As marcas para um texto escrito uma vez: falta em um SKU à venda (em qualquer um, sem venda), falta no texto. */
function marcasDaPagina(marcas: readonly Trocas[], p: Produto, escolheEsgotado: boolean): Trocas {
  const vale = (i: number) => !p.cartao.temEstoque || p.skus[i]!.temEstoque;
  return Object.fromEntries(
    Object.keys(marcas[0]!).map((k) => [
      k,
      // O esgotado que se escolhe mostra o que é dele; o que não se escolhe repete o marcado.
      marcas.every((m, i) => !vale(i) || m[k])
        ? porSku(p, (i) => (escolheEsgotado && marcas[i]![k]) || marcas[vale(i) ? i : p.marcado]![k]!)
        : "",
    ]),
  );
}

/** Um texto de trechos separados por " · ": o trecho sem o dado que cita sai sozinho. */
const trechos = (c: ContextoDaPagina, nome: string, marcas: Trocas) =>
  textoCru(c.conteudo, nome).split(" · ").map((t) => rico(c, t, marcas)).filter(Boolean);

/** Foto de catálogo; a do exemplo é um arquivo do modelo. */
function fotoDe(f: { url: string; alt: string }, o: Parameters<typeof imagemDoProduto>[1]): string {
  return f.url.startsWith(PASTA_DO_EXEMPLO)
    ? imagemDaFoto({ src: f.url, alt: f.alt, foco: "" }, { ...o, sizes: o.sizes ?? "100vw" })
    : imagemDoProduto(f, o);
}

/** A foto com a descrição da loja (ou a da Yampi); sem ela, o nome do produto e a posição. */
const descrita = (p: Produto, f: { url: string; alt: string }, n: number) => ({ url: f.url, alt: f.alt || `${p.cartao.nome}, foto ${n + 1}` });

/** Os botões de um SKU: comprar e pôr na sacola; sem pagamento, a conversa; sem estoque, a reposição ou o aviso. */
function botoes(c: ContextoDaPagina, p: Produto, i: number, marcas: readonly Trocas[]): string {
  const sku = p.skus[i]!;
  if (!sku.temEstoque) return perguntarReposicao(c, sku, p.cartao.nome) || acabou(c);
  const rotulo = frase(c, "botao_comprar", marcas[i]!) || "Comprar";
  const direto = comprar(c, sku.sku, { classe: "btn", direto: true }, `<span>${rotulo}</span><i aria-hidden="true">→</i>`);
  if (!direto) return pedir(c, sku, p.cartao.nome) || '<p class="acabou">Indisponível</p>';
  const sacola = texto(c.conteudo, "botao_sacola");
  return direto + (sacola ? comprar(c, sku.sku, { classe: "add" }, `${ICONE_DA_SACOLA}<span>${sacola}</span>`) : "");
}

/** O botão curto da barra e do vídeo. */
function botaoCurto(c: ContextoDaPagina, p: Produto, i: number): string {
  const sku = p.skus[i]!;
  if (!sku.temEstoque) {
    return perguntarReposicao(c, sku, p.cartao.nome, texto(c.conteudo, "botao_esgotado_curto") || texto(c.conteudo, "botao_esgotado"));
  }
  return comprar(c, sku.sku, { classe: "btn", direto: true }, `<span>${texto(c.conteudo, "barra_botao") || "Comprar"}</span>`) || pedir(c, sku, p.cartao.nome);
}

/** O brinde só vai junto de quem paga: com estoque e com link. */
const levaBrinde = (c: ContextoDaPagina, p: Produto, i: number): boolean =>
  Boolean(c.brinde && p.skus[i]!.temEstoque && comprar(c, p.skus[i]!.sku, { direto: true }, "x"));

/** A frase do brinde na página de produto, com o brinde em negrito. */
function fraseDoBrinde(b: NonNullable<ContextoDaPagina["brinde"]>): string {
  const nome = `<b>${escapeHtml(b.nome)}</b>`;
  return b.minimo === null ? `Todo pedido leva ${nome}` : `Compras a partir de ${dinheiroDoBrinde(b.minimo)} levam ${nome}`;
}

const linhaDoBrinde = (c: ContextoDaPagina, p: Produto, i: number): string =>
  levaBrinde(c, p, i) ? `<p class="linha-brinde">${ICONE_DO_BRINDE}<span>${fraseDoBrinde(c.brinde!)}</span></p>` : "";

function faixaDoBrinde(c: ContextoDaPagina, p: Produto | null): string {
  const b = c.brinde;
  if (!p || !b) return "";
  const foto = b.foto ? imagemDoProduto({ url: b.foto, alt: "" }, { carregamento: "lazy", sizes: "32px" }) : "";
  return porSku(p, (i) => (levaBrinde(c, p, i) ? `<div class="faixa-brinde">${foto || ICONE_DO_BRINDE}<p>${fraseDoBrinde(b)}</p></div>` : ""));
}

/** Na barra cabe pouco: "com brinde" só para quem, com uma unidade, já chega ao mínimo. */
function brindeNaBarra(c: ContextoDaPagina, p: Produto, i: number): string {
  if (!levaBrinde(c, p, i)) return "";
  const { minimo } = c.brinde!;
  const leva = minimo === null || precoDeVenda(p.skus[i]!) >= minimo;
  return `<small class="com-brinde">${leva ? "com brinde" : `brinde a partir de ${dinheiroDoBrinde(minimo!)}`}</small>`;
}

/** A capa que a loja enviou para este produto: a da primeira variação que tem uma. */
export function capaEnviada(c: ContextoDaPagina, p: Produto): ValorDeFoto | null {
  const lista = itens(c, "extras");
  const capas = p.skus.map((s) => valorDe(lista[p.posicoes.get(s.sku) ?? -1] ?? {}, "capa") as ValorDeFoto | null);
  return capas.find((foto) => c.fotoDoValor(foto)) ?? null;
}

/** A foto do topo: a capa que a loja enviou para este produto; sem ela, a primeira do SKU (ou do produto). */
function capaDo(c: ContextoDaPagina, p: Produto): string {
  const o = { largura: 480, altura: 853, sizes: "(min-width:600px) 250px, 46vw" } as const;
  const enviada = c.fotoDoValor(capaEnviada(c, p));
  if (enviada) return imagemDaFoto({ ...enviada, alt: "" }, { ...o, carregamento: "prioridade" });
  const fotos = p.skus.map((s) => (s.fotos[0] ?? p.cartao.fotos[0])?.url ?? "");
  const desenhar = (url: string, i: number) =>
    url ? fotoDe({ url, alt: "" }, { ...o, carregamento: i === p.marcado ? "prioridade" : "lazy" }) : "";
  // Só a da marcada carrega de saída: escondida e `lazy`, a das outras espera a escolha.
  return fotos.every((u) => u === fotos[0]) ? desenhar(fotos[0]!, p.marcado) : porSku(p, (i) => desenhar(fotos[i]!, i));
}

/** "50 conjuntos" na etiqueta, com as peças e o nome no plural escritos; senão "", e vale o texto do kit. */
function quantos(p: Produto, i: number): string {
  const extra = p.extras[i]!;
  const pecas = pecasDe(textoCru(extra, "pecas"));
  const varias = textoCru(extra, "nome_varias");
  // Uma peça só pede o singular: sem ele, vale o texto do kit.
  const nome = pecas === 1 ? textoCru(extra, "nome_um") : varias;
  return pecas && varias && nome ? `${pecas} ${escapeHtml(nome)}` : "";
}

/** A etiqueta alarga para a palavra caber inteira. Acima de 13 letras ela sairia da tela do celular: aí a palavra quebra. */
const NOME_COMPRIDO = /\S{14}/;

function etiqueta(c: ContextoDaPagina, p: Produto, marcas: readonly Trocas[]): string {
  const rotulo = porSku(p, (i) => (selo(p, i) ? `<p class="selo">${escapeHtml(selo(p, i))}</p>` : ""));
  const linhas = porSku(p, (i) => {
    const t = [quantos(p, i) || marcas[i]!.kit, marcas[i]!.idades].filter(Boolean).join("<br>");
    return t ? `<p class="qtd">${t}</p>` : "";
  });
  const preco = porSku(p, (i) => {
    const sku = p.skus[i]!;
    const m = marcas[i]!;
    const cheio = sku.precoPromocional !== null && sku.preco > sku.precoPromocional ? dinheiro(sku.preco) : "";
    // O risco não é lido em voz alta.
    const antes = cheio && `<span class="gs-sr">de </span><s>${cheio}</s>`;
    const [moeda, valor] = (m.preco_peca || m.preco!).split("\u00a0") as [string, string];
    // O preço por peça é o número grande: sai sempre com os centavos.
    const numero = m.preco_peca && !valor.includes(",") ? `${valor},00` : valor;
    const embaixo = m.preco_peca && m.unidade ? `<span>${m.unidade}</span>` : "";
    const total = m.preco_peca
      ? `<p class="total">${texto(c.conteudo, "etiqueta_total")} ${antes && `${antes} <span class="gs-sr">por </span>`}<b>${m.preco}</b></p>`
      : antes && `<p class="total">${antes}<span class="gs-sr"> por ${m.preco}</span></p>`;
    const carimbo = carimboDe(c, sku.estoque, sku.temEstoque).html;
    return `<p class="preco${numero.length > 6 ? " longo" : ""}"><small>${moeda}</small><b>${numero}</b>${embaixo}</p>${total}${carimbo}`;
  });
  return `<div class="pendura${NOME_COMPRIDO.test(p.cartao.nome) ? " comprido" : ""}"><div class="etiqueta">${rotulo}<h1 id="kit-nome">${escapeHtml(p.cartao.nome)}</h1>${linhas}<hr class="picote">${preco}</div></div>`;
}

function filme(c: ContextoDaPagina, p: Produto): string {
  const foto = capaDo(c, p);
  // Sem foto embaixo, quem não vê a prévia veria uma caixa vazia.
  const laco = foto && dadosDoLaco(c, textoCru(p.extras[p.marcado]!, "previa"));
  if (!temVideo(p.cartao.vitrine.video)) return foto ? `<div class="filme"${laco}>${foto}</div>` : "";
  const titulo = texto(c.conteudo, "video_titulo") || "Ver o vídeo";
  const duracao = escapeHtml(textoCru(p.extras[p.marcado]!, "duracao"));
  const nota = [duracao, texto(c.conteudo, "video_nota")].filter(Boolean).join(" · ");
  return (
    `<button class="filme" type="button" popovertarget="v-kit"${laco} aria-label="${titulo}: ${escapeHtml(p.cartao.nome)}${duracao ? `, ${duracao}` : ""}">${foto}` +
    `<span class="play"><i aria-hidden="true">▶</i><b>${titulo}</b>${tag("small", "", nota)}</span></button>`
  );
}

/**
 * Só com mais de uma variação à venda; com o botão da reposição, a esgotada também se escolhe (é dela que se pergunta).
 * Sem JavaScript o grupo não aparece, e vale a marcada.
 */
function escolha(c: ContextoDaPagina, p: Produto, marcas: readonly Trocas[]): string {
  const pergunta = temReposicao(c);
  if (p.skus.length < 2 || (!p.cartao.temEstoque && !pergunta)) return "";
  const opcoes = p.skus
    .map((s, i) => {
      const estado = (i === p.marcado ? " checked" : "") + (s.temEstoque || pergunta ? "" : " disabled");
      const tamanho = escapeHtml(tamanhoDe(p.cartao, p.skus, i));
      const m = marcas[i]!;
      const porPeca = m.preco_peca ? ` (${m.preco_peca} ${m.unidade})`.replace(" )", ")") : "";
      const diz = `${tamanho}: ${m.preco}${porPeca}, ${s.temEstoque ? "disponível" : "esgotado"}`;
      return `<label${!s.temEstoque && pergunta ? ' class="fora"' : ""}><input type="radio" name="variacao" value="${escapeHtml(s.sku)}" data-diz="${diz}"${estado}>${tamanho}</label>`;
    })
    .join("");
  const grupo = `<fieldset class="opcoes" hidden><legend>${texto(c.conteudo, "variacao_rotulo") || "Opção"}</legend>${opcoes}</fieldset>`;
  // Preenchido pelo script só na troca, para não ser lido na abertura.
  return `${grupo}<p class="gs-sr" role="status" data-aviso></p>`;
}

function fatos(c: ContextoDaPagina, marcas: Trocas): string {
  const lista = itens(c, "fatos")
    .map((f) => {
      const t = frase(c, "texto", marcas, f);
      return t ? `<li>${ICONES_DOS_FATOS[textoCru(f, "icone")] ?? ICONES_DOS_FATOS.loja}${t}</li>` : "";
    })
    .join("");
  return lista ? `<ul class="fatos">${lista}</ul>` : "";
}

function capa(c: ContextoDaPagina, p: Produto | null, marcas: readonly Trocas[], daPagina: Trocas): string {
  if (!p) return parte(c, "capa", { tag: "section", classe: "hero" }, `<div class="in">${acabou(c)}</div>`);
  // As frases de quem viu vão guardadas na linha de quem tem estoque: o script troca quando o número chega. Sem a
  // etiqueta (Jornada desligada, prévia) não há o que contar, e a página não muda.
  const contados = !c.contaVisitas ? "" : (["agora", "hoje"] as const)
    .map((q) => (texto(c.conteudo, `status_${q}`) ? ` data-${q}="${texto(c.conteudo, `status_${q}`)}"` : ""))
    .join("");
  // Do tamanho esgotado não se diz que está pronto para sair: sem texto para ele, a linha some.
  const status = porSku(p, (i) => {
    const temEstoque = p.skus[i]!.temEstoque;
    const dito = texto(c.conteudo, temEstoque ? "status" : "status_esgotado");
    const frases = temEstoque ? contados : "";
    // Sem linha escrita, o lugar fica guardado: a frase que chega depois não empurra a página.
    return dito || frases ? `<p class="status${dito ? "" : " espera"}"${frases}><i aria-hidden="true"></i><span>${dito}</span></p>` : "";
  });
  const nota = porSku(p, (i) => {
    const sku = p.skus[i]!;
    if (sku.temEstoque) return comprar(c, sku.sku, { direto: true }, "x") ? tag("p", ' class="sob"', frase(c, "nota_compra", marcas[i]!)) : "";
    return temReposicao(c) ? tag("p", ' class="sob"', frase(c, "nota_esgotado", marcas[i]!)) : "";
  });
  const acao = porSku(p, (i) => botoes(c, p, i, marcas)) + nota + porSku(p, (i) => linhaDoBrinde(c, p, i));
  const frete = porSku(p, (i) =>
    p.skus[i]!.temEstoque ? freteDasOpcoes(c, [{ nome: "", skus: [p.skus[i]!.sku] }], textoCru(c.conteudo, "frete_pergunta"), "Seu CEP") : "");
  return parte(c, "capa", { tag: "section", classe: "hero" },
    `<div class="in">${status}` +
    `<div class="vitrine">${filme(c, p)}${etiqueta(c, p, marcas)}</div>${escolha(c, p, marcas)}` +
    `<div class="acao" data-vigia="topo">${acao}</div>${frete}${fatos(c, daPagina)}</div>`);
}

function trilho(c: ContextoDaPagina, p: Produto, todas: readonly string[], i: number): string {
  const fotos = p.skus[i]!.fotos.length ? p.skus[i]!.fotos : p.cartao.fotos;
  const botoesDasFotos = fotos
    .map((f) => {
      const n = todas.indexOf(f.url);
      const img = fotoDe(descrita(p, f, n), { carregamento: "lazy", largura: 640, altura: 640, sizes: "(min-width:600px) 400px, 70vw" });
      return img ? `<button type="button" popovertarget="f-${n}" aria-label="Ampliar a foto ${n + 1}">${img}</button>` : "";
    })
    .join("");
  if (!botoesDasFotos) return "";
  const seta = (classe: string, passo: number, nome: string, sinal: string) =>
    `<button class="seta ${classe}" type="button" data-passo="${passo}" aria-label="${nome}" hidden>${sinal}</button>`;
  return (
    `<div class="trilho-caixa"><div class="trilho" role="group" aria-label="Fotos" tabindex="0">${botoesDasFotos}</div>` +
    `${seta("ant", -1, "Foto anterior", "‹")}${seta("prox", 1, "Próxima foto", "›")}</div>`
  );
}

const linhaDaTabela = (p: Produto, nome: string, de: (i: number) => string) =>
  porSku(p, (i) => (de(i) ? `<div><dt>${nome}</dt><dd>${de(i)}</dd></div>` : ""));

function galeria(c: ContextoDaPagina, p: Produto, marcas: readonly Trocas[], daPagina: Trocas, todas: readonly string[]): string {
  const olho = frase(c, "galeria_olho", daPagina);
  const titulo = porSku(p, (i) => tag("h2", "", frase(c, "galeria_titulo", marcas[i]!)));
  const lead = porSku(p, (i) => tag("p", ' class="lead"', rico(c, textoCru(p.extras[i]!, "chamada"), marcas[i]!)));
  const fotos = porConjunto(p, (i) => trilho(c, p, todas, i));
  // A frase do produto vale até sem foto: é onde a loja diz como pedir uma.
  const nota = porSku(p, (i) =>
    tag("p", ' class="legenda"', rico(c, textoCru(p.extras[i]!, "nota_fotos"), marcas[i]!) || (fotos ? frase(c, "galeria_nota", daPagina) : "")));
  const sufixo = texto(c.conteudo, "tamanhos_sufixo");
  const linhas =
    linhaDaTabela(p, "Quantidade", (i) => marcas[i]!.kit!) +
    linhaDaTabela(p, "Tamanhos", (i) => (marcas[i]!.idades ? [marcas[i]!.idades, sufixo].filter(Boolean).join(", ") : "")) +
    linhaDaTabela(p, "Preço", (i) => (marcas[i]!.preco_peca ? `${marcas[i]!.preco_peca} ${marcas[i]!.unidade!.replaceAll(" ", "\u00a0")}`.trim() : "")) +
    linhaDaTabela(p, texto(c.conteudo, "tabela_total") || "Total", (i) => marcas[i]!.preco!);
  const texto_ = porSku(p, (i) => tag("p", ' class="resumo"', escapeHtml(resumo(p, i))));
  return parte(c, "galeria", { tag: "section", classe: "sec" },
    `<div class="in">${olho ? `<span class="olho">${olho}</span>` : ""}${titulo}${lead}${fotos}` +
    `${nota}<dl class="ficha">${linhas}</dl>${texto_}</div>`);
}

function conta(c: ContextoDaPagina, p: Produto, marcas: readonly Trocas[], daPagina: Trocas): string {
  // A seção é uma só: aparece quando a conta fecha em toda variação à venda.
  const aVenda = marcas.filter((_m, i) => p.skus[i]!.temEstoque);
  if (!aVenda.length || !aVenda.every((m) => m.lucro)) return "";
  const olho = frase(c, "conta_olho", daPagina);
  const numero = (classe: string, rotulo: string, valor: string) =>
    valor ? `<div${classe}><small>${rotulo}</small><b>${valor}</b></div>` : "";
  // A palavra da página é "peça"; trocada por outra, sem palavra no produto, o número segue no masculino.
  const daPaginaCrua = textoCru(c.conteudo, "conta_peca").trim();
  const quandoSePaga = (i: number) => {
    const n = Number(marcas[i]!.paga_em);
    if (!n) return "";
    const extra = p.extras[i]!;
    if (textoCru(extra, "nome_um")) return `${marcas[i]!.ordinal} <em>${marcas[i]!.um}</em>`;
    return `${ordinal(n, !daPaginaCrua || daPaginaCrua.toLowerCase() === "peça")} <em>${escapeHtml(daPaginaCrua)}</em>`;
  };
  const rotuloDo = (nome: string) => porSku(p, (i) => frase(c, nome, marcas[i]!));
  const secao = parte(c, "conta", { tag: "section", classe: "sec conta" },
    `<div class="in">${olho ? `<span class="olho">${olho}</span>` : ""}${tag("h2", "", frase(c, "conta_titulo", daPagina))}${tag("p", ' class="lead"', frase(c, "conta_texto", daPagina))}` +
    `<div class="numeros">${numero("", rotuloDo("conta_sobra"), porSku(p, (i) => marcas[i]!.sobra!))}` +
    `${numero("", rotuloDo("conta_paga"), porSku(p, quandoSePaga))}` +
    `${numero(' class="alta"', texto(c.conteudo, "conta_lucro"), porSku(p, (i) => marcas[i]!.lucro!))}</div>` +
    `${porSku(p, (i) => tag("p", ' class="nota"', frase(c, "conta_nota", marcas[i]!)))}</div>`);
  // O esgotado que se escolhe e não fecha a conta ficaria só com os rótulos.
  const pergunta = temReposicao(c);
  return porSku(p, (i) => (pergunta && !p.skus[i]!.temEstoque && !marcas[i]!.lucro ? "" : secao));
}

function prova(c: ContextoDaPagina, marcas: Trocas, pe: string) {
  const figuras = itens(c, "prova_fotos")
    .map((f, i) => {
      const img = imagemDaFoto(c.foto(`prova_fotos.${i}.foto`), { sizes: "(min-width:600px) 180px, 30vw", carregamento: "lazy", largura: 720, altura: 900 });
      const legenda = texto(f, "legenda");
      return img ? `<figure>${img}${legenda ? `<figcaption>${legenda}</figcaption>` : ""}</figure>` : "";
    })
    .join("");
  let botao = "";
  let janela = "";
  if (temVideo(textoCru(c.conteudo, "cliente_video"))) {
    const titulo = texto(c.conteudo, "cliente_titulo") || "Vídeo de um cliente";
    const nota = texto(c.conteudo, "cliente_nota");
    const img = imagemDaFoto(c.foto("cliente_capa"), { sizes: "96px", carregamento: "lazy", largura: 540, altura: 960 });
    botao =
      `<button class="cliente" type="button" popovertarget="v-cliente" aria-label="Ver o vídeo: ${titulo}">${img}` +
      `<span><b>${titulo}</b>${tag("small", "", nota)}<i aria-hidden="true">▶</i></span></button>`;
    janela = `<div class="player" id="v-cliente" popover role="dialog" aria-label="${titulo}">${fechar("v-cliente", "Fechar vídeo")}${videoDoCampo(c, "cliente_video", { titulo: textoCru(c.conteudo, "cliente_titulo") || "Vídeo" })}${pe}</div>`;
  }
  if (!figuras && !botao) return { html: "", janela: "" };
  const olho = frase(c, "prova_olho", marcas);
  const html = parte(c, "prova", { tag: "section", classe: "sec" },
    `<div class="in">${olho ? `<span class="olho">${olho}</span>` : ""}${tag("h2", "", frase(c, "prova_titulo", marcas))}${tag("p", ' class="lead"', frase(c, "prova_texto", marcas))}` +
    `${figuras ? `<div class="prova-fotos">${figuras}</div>` : ""}${botao}${tag("p", ' class="legenda"', frase(c, "prova_nota", marcas))}</div>`);
  return { html, janela: html ? janela : "" };
}

/** Os outros produtos da mesma categoria que estão à venda; sem o produto da página, os da loja. */
function parecidos(c: ContextoDaPagina, p: Produto | null): string {
  // Sem categoria não há parecido.
  if (p && !p.skus[0]!.categoria) return "";
  const daLoja = p?.exemplo ? PARECIDOS_DE_EXEMPLO : c.produtos;
  const outros = agruparPorProduto(daLoja.filter((q) => q.slug !== (p?.cartao.slug ?? c.filho)))
    .filter((o) => o.temEstoque && (!p || slugDaCategoria(o.categoria) === slugDaCategoria(p.cartao.categoria)));
  const cartoes = outros
    .flatMap((o) => {
      const foto = o.fotos[0];
      const img = foto ? fotoDe({ url: foto.url, alt: "" }, { carregamento: "lazy", largura: 320, altura: 400, sizes: "(min-width:600px) 260px, 45vw" }) : "";
      const html = `${img}<b>${escapeHtml(o.nome)}</b><span>${o.aPartirDe ? "a partir de " : ""}${dinheiro(o.preco)}</span>`;
      const link = ancora(c, { tipo: "produto", slug: o.slug }, {}, html);
      return link ? [`<li>${link}</li>`] : [];
    })
    .slice(0, PARECIDOS_MAX)
    .join("");
  if (!cartoes) return "";
  const titulo = texto(c.conteudo, "parecidos_titulo");
  return parte(c, "parecidos", { tag: "section", classe: "sec parecidos" }, `<div class="in">${tag("h2", "", titulo)}<ul class="grade">${cartoes}</ul></div>`);
}

function fim(c: ContextoDaPagina, p: Produto | null, marcas: readonly Trocas[]): string {
  const todos = ancora(c, "ver_todos", { classe: "outros" }, texto(c.conteudo, "ver_todos_texto") || "Ver todos os produtos");
  const link = valorDe(c.conteudo, "ver_todos") ? todos : "";
  if (!p) return "";
  const olho = porSku(p, (i) => (selo(p, i) ? `<span class="olho">${escapeHtml(selo(p, i))}</span>` : ""));
  const linha = porSku(p, (i) => tag("p", ' class="linha"', trechos(c, "fim_linha", marcas[i]!).join(" · ")));
  const acao = p.cartao.temEstoque || temReposicao(c) ? porSku(p, (i) => botoes(c, p, i, marcas)) : "";
  return parte(c, "fim", { tag: "section", classe: "sec fim" },
    `<div class="in" data-vigia="fim">${olho}<h2>${escapeHtml(p.cartao.nome)}</h2>${linha}${acao}${link}</div>`);
}

function barra(c: ContextoDaPagina, p: Produto | null, marcas: readonly Trocas[]): string {
  if (!p || (!p.cartao.temEstoque && !temReposicao(c))) return "";
  return parte(c, "barra", { tag: "div", classe: "barra" },
    porSku(p, (i) => {
      const titulo = frase(c, "barra_titulo", marcas[i]!) || marcas[i]!.preco!;
      const partes = trechos(c, "barra_texto", marcas[i]!);
      const texto_ = partes.map((t, n) => `<span>${t}${n < partes.length - 1 ? " ·" : ""}</span>`).join(" ");
      const carimbo = carimboDe(c, p.skus[i]!.estoque, p.skus[i]!.temEstoque).texto;
      const brinde = brindeNaBarra(c, p, i);
      // Com carimbo, a linha é dele, com o brinde em seguida.
      const embaixo = carimbo
        ? `<small><span class="do-carimbo">${carimbo}${brinde ? " ·" : ""}</span>${brinde ? ` ${brinde.replace(/^<small(.*)<\/small>$/, "<span$1</span>")}` : ""}</small>`
        : tag("small", "", texto_) + brinde;
      return `<div class="in"><div class="pr"><b>${titulo}</b>${embaixo}</div>${botaoCurto(c, p, i)}</div>`;
    }));
}

/** O rodapé das janelas de vídeo, igual em todas: o produto e o botão dele. */
const peDoVideo = (c: ContextoDaPagina, p: Produto, marcas: readonly Trocas[]): string =>
  porSku(p, (i) =>
    `<div class="pbar"><div class="pr"><b>${escapeHtml(p.cartao.nome)}</b><small>${trechos(c, "video_legenda", marcas[i]!).join(" · ")}</small></div>${botaoCurto(c, p, i)}</div>`);

function janelaDoVideo(c: ContextoDaPagina, p: Produto | null, pe: string): string {
  if (!p || !temVideo(p.cartao.vitrine.video)) return "";
  const nome = escapeHtml(p.cartao.nome);
  return (
    `<div class="player" id="v-kit" popover role="dialog" aria-label="Vídeo: ${nome}">${fechar("v-kit", "Fechar vídeo")}` +
    `${videoDoCampo(c, "video", { titulo: `Vídeo: ${p.cartao.nome}` }, { video: p.cartao.vitrine.video })}${pe}</div>`
  );
}

/** As fotos grandes, uma janela por foto. Fechadas, não carregam. */
function janelasDasFotos(p: Produto, todas: readonly string[]): string {
  const porUrl = new Map(p.skus.flatMap((s) => s.fotos).map((f) => [f.url, f]));
  return todas
    .map((url, n) => {
      const img = fotoDe(descrita(p, porUrl.get(url)!, n), { carregamento: "lazy", sizes: "(min-width:600px) 560px, 92vw" });
      return img ? `<div class="lb" id="f-${n}" popover role="dialog" aria-label="Foto ampliada" data-toque-fecha>${img}${fechar(`f-${n}`, "Fechar a foto")}</div>` : "";
    })
    .join("");
}

const DA_LOJA = (id: string): Parte => modeloLoja.partes.find((q) => q.id === id)!;
const t = (id: string, nome: string, max: number, o?: Parameters<typeof campo>[3]): Campo => campo(id, nome, max, o);

const PARTES: readonly Parte[] = [
  DA_LOJA("avisos"),
  {
    ...DA_LOJA("topo"),
    campos: DA_LOJA("topo").campos.map((f) => {
      if (f.id === "menu") return { ...f, ajuda: "O primeiro fica em destaque." };
      return f.id === "mensagem_geral" ? { ...f, ajuda: "{produto} é trocado pelo nome do produto." } : f;
    }),
  },
  {
    id: "capa", nome: "Começo da página",
    campos: [
      t("status", "Linha de cima", 70, PROMESSA),
      {
        ...t("status_agora", "Linha de cima com gente olhando", 80),
        ajuda: "{n} é o número, contado pela Girumo. Aparece a partir de 3 pessoas na última meia hora. Vazio: a linha não muda.",
      },
      {
        ...t("status_hoje", "Linha de cima com o movimento do dia", 80),
        ajuda: "{n} é o número, contado pela Girumo. Aparece a partir de 10 pessoas no dia. Vazio: a linha não muda.",
      },
      t("video_titulo", "Nome do vídeo", 30),
      t("video_nota", "Ao lado da duração do vídeo", 30),
      t("etiqueta_total", "Antes do preço total na etiqueta", 30),
      { ...t("botao_comprar", "Botão de compra", 40, {}), ajuda: "{preco} é o preço do produto." },
      t("botao_sacola", "Botão da sacola", 30),
      t("botao_zap", "Botão sem pagamento (WhatsApp)", 30),
      { ...t("mensagem_compra", "Mensagem sem pagamento", 200), ajuda: "{produto} e {codigo} são trocados pelos do produto." },
      t("esgotado", "Aviso de esgotado", 24),
      { ...t("botao_esgotado", "Botão do produto esgotado", 30), ajuda: AJUDA_DO_BOTAO_ESGOTADO },
      { ...t("botao_esgotado_curto", "O mesmo botão, curto (barra e vídeo)", 14), ajuda: "Vazio: o nome de cima." },
      { ...t("mensagem_esgotado", "Mensagem do esgotado", 200), ajuda: "{produto} e {codigo} são trocados pelos do produto." },
      { ...t("status_esgotado", "Linha de cima no esgotado", 70, PROMESSA), ajuda: "Vazio: a linha some no produto esgotado." },
      t("nota_compra", "Embaixo do botão", 200, PROMESSA),
      t("nota_esgotado", "Embaixo do botão no esgotado", 200, PROMESSA),
      ...CAMPOS_DO_CARIMBO,
      t("unidade", "Embaixo do preço por peça", 30),
      t("variacao_rotulo", "Antes das variações", 30),
      t("frete_pergunta", "Pergunta do frete", 40),
      {
        id: "fatos", nome: "Três informações", tipo: "lista", min: 0, max: 3, opcional: true,
        item: [
          {
            id: "icone", nome: "Desenho", tipo: "escolha", opcional: true,
            opcoes: [{ valor: "loja", nome: "Loja" }, { valor: "nota", nome: "Nota fiscal" }, { valor: "video", nome: "Vídeo" }, { valor: "entrega", nome: "Entrega" }, { valor: "pagamento", nome: "Pagamento" }],
          },
          t("texto", "Texto", 60, PROMESSA),
        ],
      },
    ],
  },
  {
    id: "produtos", nome: "Detalhes por produto",
    campos: [{
      id: "extras", nome: "Detalhes por produto", ajuda: "Com o número de peças, a página mostra o preço de cada uma. O preço por peça e a conta da revenda precisam de uma linha para cada variação à venda.", tipo: "lista", min: 0, max: 200, opcional: true,
      item: [
        { id: "produto", nome: "Produto", tipo: "produtos", min: 1, max: 1, papel: "dados" },
        t("pecas", "Quantas peças vêm", 6),
        t("unidade", "Embaixo do preço por peça", 30),
        { ...t("unidade_curta", "O mesmo, em jeito curto", 20), ajuda: "Ex.: cada. Aparece no lugar de {cada}." },
        { ...t("nome_um", "O que vem, no singular", 40), ajuda: "Ex.: conjunto. Sem nada aqui, a página diz “peça”." },
        { ...t("nome_varias", "O que vem, no plural", 40), ajuda: "Ex.: conjuntos." },
        { id: "feminino", nome: "É palavra feminina (uma, na)", tipo: "liga", opcional: true, ajuda: "Ligue para calça, blusa ou peça." },
        t("chamada", "Para quem é", 160),
        t("revenda", "Preço de revenda sugerido, por peça", 20),
        t("duracao", "Duração do vídeo", 8),
        { ...t("nota_fotos", "Embaixo das fotos deste produto", 200, PROMESSA), ajuda: "Vazio: a frase da parte O que vem. Aparece também sem foto." },
        foto("capa", "Capa do vídeo", [9, 16], [540, 960]),
        { id: "previa", nome: "Prévia sem som", tipo: "video", so: "arquivo", opcional: true, ajuda: "Arquivo .mp4 ou .webm de poucos segundos. Passa sozinho sobre a capa, sem som." },
      ],
    }],
  },
  {
    id: "galeria", nome: "O que vem", podeEsconder: true,
    campos: [
      t("galeria_olho", "Linha de cima", 40),
      { ...t("galeria_titulo", "Título", 70), ajuda: "{kit} e {idades} vêm do produto." },
      t("galeria_nota", "Embaixo das fotos", 200, PROMESSA),
      t("tamanhos_sufixo", "Depois das idades", 30),
      t("tabela_total", "Nome da linha do total", 30),
    ],
  },
  {
    id: "conta", nome: "Conta da revenda", podeEsconder: true,
    campos: [
      t("conta_olho", "Linha de cima", 40),
      t("conta_titulo", "Título", 80),
      t("conta_texto", "Texto", 160, PROMESSA),
      { ...t("conta_sobra", "Nome do que sobra por peça", 40), ajuda: "{um} é o que vem no produto." },
      { ...t("conta_paga", "Nome de quando se paga", 40), ajuda: "{no} vira “no” ou “na”." },
      t("conta_peca", "A palavra da peça", 20),
      t("conta_lucro", "Nome do lucro", 40),
      { ...t("conta_nota", "Observação", 200, PROMESSA), ajuda: "{ordinal} (23º ou 23ª) e {sobram} são calculados. {um}, {varias}, {no}, {do} e {os_outros} seguem a palavra do produto." },
    ],
  },
  // Aqui o rodapé dos vídeos é o do produto.
  { ...DA_LOJA("loja"), campos: DA_LOJA("loja").campos.filter((f) => f.id !== "loja_video_rodape") },
  {
    id: "prova", nome: "Envios e clientes", podeEsconder: true,
    campos: [
      t("prova_olho", "Linha de cima", 40),
      t("prova_titulo", "Título", 90),
      t("prova_texto", "Texto", 200, PROMESSA),
      {
        id: "prova_fotos", nome: "Fotos", tipo: "lista", min: 0, max: 3, opcional: true,
        item: [foto("foto", "Foto", [4, 5], [720, 900]), t("legenda", "Legenda", 40, PROMESSA)],
      },
      { id: "cliente_video", nome: "Vídeo de um cliente", tipo: "video", opcional: true },
      foto("cliente_capa", "Capa do vídeo", [9, 16], [540, 960]),
      t("cliente_titulo", "Nome do vídeo", 40),
      t("cliente_nota", "Embaixo do nome", 40),
      t("prova_nota", "Observação", 200, PROMESSA),
    ],
  },
  DA_LOJA("duvidas"),
  { id: "parecidos", nome: "Outros produtos", podeEsconder: true, campos: [t("parecidos_titulo", "Título", 50)] },
  {
    id: "fim", nome: "Fecho",
    campos: [
      { ...t("fim_linha", "Linha do produto", 120), ajuda: "Separe os trechos com \" · \"." },
      t("ver_todos_texto", "Texto do link para a loja", 40),
      { id: "ver_todos", nome: "Link para a loja", tipo: "link", opcional: true },
    ],
  },
  {
    id: "barra", nome: "Barra de compra",
    campos: [
      t("barra_titulo", "Título", 40),
      t("barra_texto", "Texto", 80),
      t("barra_botao", "Botão", 24),
      t("video_legenda", "Embaixo do vídeo aberto", 80),
    ],
  },
  {
    id: "rodape", nome: "Rodapé",
    campos: [
      { ...t("nota_preco", "Observação sobre preços", 300, { opcional: true, linhas: 2 }), ajuda: "{preco} é o do produto." },
      t("razao_social", "Razão social", 120),
      { ...t("rodape_catalogo", "Link para o catálogo", 40), ajuda: "Aparece no fim da página quando o catálogo está no ar." },
    ],
  },
  DA_LOJA("gaveta"),
];

export const modeloProduto: Modelo = {
  id: "produto",
  mostraBrinde: true,
  versao: 1,
  nome: "Produto",
  descricao: "Uma página para cada produto, com fotos, vídeo e a compra",
  funil: "catalogo",
  corDoNavegador: "principal",
  filhos: "produto",
  prateleirasDaLoja: true,
  partes: PARTES,
  exemplo: EXEMPLO,
  css: CSS + CSS_DO_LACO,
  script: `${SCRIPT_DA_SACOLA};${SCRIPT_DA_GAVETA};${SCRIPT};${SCRIPT_DO_PRODUTO}`,
  corpo(c) {
    const p = produtoDaPagina(c);
    const marcas = p ? p.skus.map((_s, i) => marcasDo(c, p, i)) : [];
    const daPagina: Trocas = p ? marcasDaPagina(marcas, p, temReposicao(c)) : { loja: escapeHtml(c.marca.nome || "nossa loja") };
    const todas = p ? [...new Set(p.skus.flatMap((s) => s.fotos.map((f) => f.url)))] : [];
    // O nome do produto entra na mensagem dos botões de conversa.
    const nome = p?.cartao.nome ?? "";
    const cx: ContextoDaPagina = { ...c, conteudo: { ...c.conteudo, mensagem_geral: textoCru(c.conteudo, "mensagem_geral").replaceAll("{produto}", () => nome) } };

    const oQueVem = p ? galeria(cx, p, marcas, daPagina, todas) : "";
    const contas = p ? conta(cx, p, marcas, daPagina) : "";
    const pe = p ? peDoVideo(cx, p, marcas) : undefined;
    const loja = aLoja(cx, daPagina, pe);
    const envios = prova(cx, daPagina, pe ?? "");
    const perguntas = duvidas(cx, daPagina);
    const outros = parecidos(cx, p);
    const vende = Boolean(p) && (c.modo === "previa" || p!.skus.some((s) => s.temEstoque && comprar(c, s.sku, {}, "x")));
    const cabeca = topo(cx, { produtos: false, loja: Boolean(loja.html), duvidas: Boolean(perguntas), vende, prateleiras: [], atalhos: atalhosDaLoja(cx) });
    // Sem nada à venda, os outros produtos vêm logo depois do começo.
    const semVenda = !p?.cartao.temEstoque;
    const meio = [semVenda ? outros : "", oQueVem, contas, loja.html, envios.html, perguntas, semVenda ? "" : outros].join("");
    const janelas =
      janelaDoVideo(cx, p, pe ?? "") + (p ? janelasDasFotos(p, todas) : "") + envios.janela + loja.janela;
    const gaveta = !vende ? "" : gavetaCompleta(cx);
    const rodapeDaPagina = rodape(cx, daPagina);
    const pagina =
      SIMBOLOS + avisos(cx) + cabeca + `<main id="topo"${p && !p.exemplo ? guardarVisto(cx, p.cartao) : ""}>${capa(cx, p, marcas, daPagina)}${faixaDoBrinde(c, p)}${meio}${fim(cx, p, marcas)}</main>` +
      (rodapeDaPagina ? `<div data-vigia="rodape">${rodapeDaPagina}</div>` : "") + barra(cx, p, marcas) + janelas + gaveta;
    const cores = [c.marca.cores.principal && "cor-p", c.marca.cores.destaque && "cor-d", (c.marca.cores.fundo || c.marca.cores.texto) && "cor-f"].filter(Boolean).join(" ");
    return cores ? `<div class="pg ${cores}">${pagina}</div>` : pagina;
  },
  dadosDaBusca(c) {
    const p = produtoDaPagina(c);
    if (!p || p.exemplo) return [];
    const imagem = enderecoDaFoto(p.cartao.fotos[0]?.url, c.url);
    const unico = p.skus.length === 1;
    const descricao = resumo(p, p.marcado);
    return [{
      "@context": "https://schema.org",
      "@type": "Product",
      // O mesmo da tela Produtos: é por este nome que a visita casa com o produto lá.
      name: nomeComum(p.skus.map((s) => s.nome)),
      ...(unico ? { sku: p.skus[0]!.sku } : {}),
      ...(descricao ? { description: descricao } : {}),
      ...(imagem ? { image: imagem } : {}),
      offers: p.skus.map((s) => ({
        "@type": "Offer",
        sku: s.sku,
        price: precoDeVenda(s).toFixed(2),
        priceCurrency: "BRL",
        availability: `https://schema.org/${s.temEstoque ? "InStock" : "OutOfStock"}`,
      })),
    }];
  },
};
