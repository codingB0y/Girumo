/**
 * A página de um produto dentro do catálogo (`<catálogo>/<slug>`): preço por peça, vídeo, conta da revenda, fotos, o que
 * dá para conferir antes de pagar e os outros do grupo. O pedido é pelo WhatsApp: daqui não se vai ao pagamento.
 *
 * Só existe no catálogo que a liga (`cartao_abre`). As contas são as da página de produto (`valoresDasMarcas`), e o texto
 * que a loja não escreveu sai com o de sempre. O que afirma algo da loja (`promessa`) nunca tem texto de sempre. Os outros
 * cartões chegam prontos de `index.ts`.
 */
import { mascaraDoCnpj } from "@/lib/bio/editor-perfil";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { dadosDoVideo } from "../chat-na-pagina";
import { campo, fechar, foto, PROMESSA, tag, temVideo, zap, type Trocas } from "../loja";
import { enderecoEmUmaLinha } from "../marca";
import { fotoDaLinha, fotoDoCartao, imagemDaFoto, imagemDoProduto, itens, ligado, parte, texto, textoCru, textoDaLinha } from "../partes";
import { doModelo } from "../produto/busca";
import { valoresDasMarcas } from "../produto/index";
import type { Campo, Conteudo, ContextoDaPagina, FilhoNaBusca, ItemDeLista, Parte } from "../tipos";
import { SCRIPT_DO_VIDEO } from "../video-no-toque";
import { ICONE_DO_WHATSAPP } from "./icones";
import { enderecoDaFoto, linhaDoSku, reais, type Cartao } from "./produtos";

/** A opção que liga estas páginas; também é a condição das partes delas no editor. */
const NA_LISTA = { campo: "cartao_abre", valor: "aqui" } as const;
/** Os detalhes por produto que só esta página usa. */
const LINHAS = "paginas";
/** As fotos que a página mostra. */
const FOTOS_MAX = 12;

export const abreAqui = (conteudo: Conteudo): boolean => textoCru(conteudo, NA_LISTA.campo) === NA_LISTA.valor;

/** Vem na parte dos produtos, junto do botão do cartão. */
export const O_QUE_O_CARTAO_ABRE: Campo = {
  id: NA_LISTA.campo, nome: "O que o cartão abre", tipo: "escolha", opcional: true, padrao: true,
  opcoes: [{ valor: "compra", nome: "A página de compra ou a ficha" }, { valor: NA_LISTA.valor, nome: "Uma página do produto neste catálogo" }],
  ajuda: "Na página deste catálogo o pedido é pelo WhatsApp, e cada produto tem o próprio endereço. Ela só existe com o preço à mostra.",
};

const t = (id: string, nome: string, max: number, ajuda?: string, o?: Parameters<typeof campo>[3]): Campo =>
  ({ ...campo(id, nome, max, o), ...(ajuda ? { ajuda } : {}) });
const LONGA = { ...PROMESSA, linhas: 3 } as const;

export const PARTES_DO_PRODUTO: readonly Parte[] = [
  {
    id: "pagina-produto", nome: "Página do produto", doProduto: NA_LISTA,
    campos: [
      {
        id: "na_compra", nome: "Produtos que continuam na página de compra", tipo: "produtos", min: 0, max: 200, opcional: true, papel: "dados",
        ajuda: "O cartão deles abre a página de compra, e eles não têm página neste catálogo.",
      },
      t("prod_botao", "Botão do WhatsApp", 40, "Vazio: o botão da ficha."),
      t("prod_mensagem", "Mensagem", 300, "{produto}, {kit}, {idades}, {total} e {codigo} são trocados pelos do produto. Vazio: a mensagem da ficha.", { opcional: true, linhas: 2 }),
      t("prod_sob", "Embaixo do botão", 200, undefined, PROMESSA),
      t("prod_peca", "Antes do preço por peça", 40, "Vazio: “A peça sai”, com a palavra do produto."),
      t("prod_cada", "Depois do preço por peça", 20, "Vazio: “cada”."),
      t("prod_total", "Antes do preço total", 40, "Vazio: “O” e o nome de um produto."),
      t("prod_chip", "Etiqueta depois da quantidade e das idades", 40),
      t("prod_vem", "Antes do resumo", 30, "Vazio: “Como vem:”."),
      t("prod_video", "Nome do vídeo", 40, "Vazio: “Ver o vídeo”."),
      t("prod_video_nota", "Embaixo do nome do vídeo", 40, "Vazio: “Toque para ver”."),
      t("barra_titulo", "Barra do celular: título", 40, "Vazio: o preço total."),
      t("barra_texto", "Barra do celular: texto", 80, "Separe os trechos com \" · \". Vazio: o preço por peça e a quantidade."),
      t("barra_botao", "Barra do celular: botão", 24, "Vazio: “Pedir”."),
      t("busca_titulo", "Título no Google", 120, "Precisa de {produto}, {kit}, {idades} ou {total}, para cada um sair com o seu. Vazio: o nome do produto e o da loja."),
      t("busca_descricao", "Descrição no Google", 300, "Também aceita {resumo} e {preco_peca}. Vazio: o resumo do produto.", { opcional: true, linhas: 3 }),
      {
        id: LINHAS, nome: "Detalhes por produto", tipo: "lista", min: 0, max: 200, opcional: true,
        ajuda: "Só o que o cartão não diz: as peças, a quantidade, o selo e a revenda vêm de “Conta por peça”, na parte Produtos.",
        item: [
          { id: "produto", nome: "Produto", tipo: "produtos", min: 1, max: 1, papel: "dados" },
          t("chamada", "Para quem é", 200, "Aceita {preco_peca}, {total}, {kit} e {idades}.", { opcional: true, linhas: 2 }),
          t("nome_um", "O que vem, no singular", 40, "Ex.: conjunto. Sem nada aqui, a página diz “peça”."),
          t("nome_varias", "O que vem, no plural", 40, "Ex.: conjuntos."),
          { id: "feminino", nome: "É palavra feminina (uma, na)", tipo: "liga", opcional: true, ajuda: "Ligue para calça, blusa ou peça." },
          t("codigo", "Código na mensagem", 30, "Vazio: o código dele na Yampi."),
          foto("capa", "Capa do vídeo", [9, 16], [540, 960]),
          t("sobra_rotulo", "Nome do que sobra por peça", 40, "Vazio: o da conta da revenda."),
          t("titulo_busca", "Título no Google", 120, "Vazio: o de cima."),
          t("descricao_busca", "Descrição no Google", 300, "Vazio: a de cima.", { opcional: true, linhas: 3 }),
        ],
      },
    ],
  },
  {
    id: "pagina-conta", nome: "Página do produto: conta da revenda", podeEsconder: true, doProduto: NA_LISTA,
    campos: [
      t("conta_titulo", "Título", 80, "{revenda} é o preço sugerido, e {cada}, o que vem depois dele. Vazio: “Se você revender a {revenda} {cada}”."),
      t("conta_ao_lado", "Ao lado do título", 60, "Vazio: “revenda sugerida pela loja”."),
      t("conta_sobra", "Nome do que sobra por peça", 40, "Vazio: “Sobra por {um}”."),
      t("conta_paga", "Nome de quando se paga", 40, "{no} vira “no” ou “na”. Vazio: “O {item} se paga {no}”."),
      t("conta_vendida", "Depois da posição", 60, "Vazio: “{um} vendid{o}”, como em “peça vendida”."),
      t("conta_lucro", "Nome do lucro", 40, "Vazio: “Lucro no {item}”."),
      t("conta_nota", "Observação", 300, "{os_outros}, {sobram}, {varias}, {do} e {ordinal} são calculados. Vazio: o que é lucro e o que fica fora da conta.", LONGA),
    ],
  },
  {
    id: "pagina-fotos", nome: "Página do produto: fotos", podeEsconder: true, doProduto: NA_LISTA,
    campos: [
      t("fotos_selo", "Linha de cima", 40, "Vazio: “O que vem”."),
      t("fotos_titulo", "Título", 70, "Vazio: “{os} {varias}, de perto.”"),
      t("fotos_texto", "Texto", 300, "{idades} são as do produto.", LONGA),
    ],
  },
  {
    id: "pagina-confere", nome: "Página do produto: confira antes de pagar", podeEsconder: true, doProduto: NA_LISTA,
    campos: [
      t("confere_selo", "Linha de cima", 40),
      t("confere_titulo", "Título", 80, "Sem título, esta parte não aparece.", PROMESSA),
      t("confere_texto", "Texto", 300, undefined, LONGA),
      t("confere_quadro", "Título do quadro", 40, "Vazio: “Dados para conferir”."),
      t("confere_nome", "Nome da linha da razão social", 30, "A razão social é a do rodapé. Vazio: “Razão social”."),
      t("confere_aviso", "Aviso embaixo", 200, undefined, PROMESSA),
      t("confere_forte", "Parte em destaque do aviso", 160, undefined, PROMESSA),
      t("confere_depois", "Depois do destaque", 160, undefined, PROMESSA),
    ],
  },
  {
    id: "pagina-outros", nome: "Página do produto: outros produtos", podeEsconder: true, doProduto: NA_LISTA,
    campos: [
      t("outros_titulo", "Título", 60, "Vazio: “Veja também”."),
      t("outros_link", "Link para o catálogo", 60, "{itens} é quantos produtos ele mostra. Vazio: “Ver o catálogo inteiro”."),
    ],
  },
];

/** O produto da visita e o que a página precisa da lista. */
export type Aberto = {
  cartao: Cartao;
  /** O título do grupo e a linha que o acompanha aqui; "" = produto sem categoria. */
  grupo: { titulo: string; sub: string; menor: string };
  /** Quantos cartões o catálogo mostra. */
  total: number;
};

/** Marca sem valor neste produto: o texto inteiro some. A que não existe fica como foi digitada. */
function trocar(cru: string, marcas: Trocas): string {
  let falta = false;
  const pronto = cru.trim().replace(/\{([a-z_]+)\}/g, (marca, nome: string) => {
    if (!Object.hasOwn(marcas, nome)) return marca;
    falta ||= !marcas[nome];
    return marcas[nome]!;
  });
  return falta ? "" : pronto;
}
/** A frase que começa por uma marca (`{os} {varias}`) começa com maiúscula. */
const maiuscula = (cru: string, pronto: string) => (cru.trimStart().startsWith("{") ? pronto.replace(/^\p{Ll}/u, (l) => l.toUpperCase()) : pronto);
/** Com tudo o que não é conta: com a última peça pagando o custo, não há outras para citar. */
const NOTA_DA_CONTA = "Lucro bruto: frete e taxas ficam fora da conta.";
const comPonto = (frase: string) => (/[.!?…]$/.test(frase) ? frase : `${frase}.`);
const skusDe = (p: Cartao) => [p.sku, ...p.skus];

/** Tudo o que um texto daqui pode citar, sem escapar. As contas são as do cartão: a linha de "Conta por peça" deste SKU. */
function marcasDe(c: ContextoDaPagina, { cartao: p, total }: Aberto): Trocas {
  const sku = c.produtos.find((x) => x.sku === p.sku)!;
  const doCartao = linhaDoSku(itens(c, "extras"), p.sku) ?? {};
  // O singular, o plural e o gênero andam juntos: vêm todos da mesma linha.
  const daPalavra = itens(c, LINHAS).find((l) => Array.isArray(l.produto) && p.skus.includes(l.produto[0] as string) && textoCru(l, "nome_um").trim()) ?? {};
  const unidade = textoCru(doCartao, "unidade") || "a peça";
  const linha: ItemDeLista = {
    pecas: textoCru(doCartao, "pecas"),
    revenda: textoCru(doCartao, "revenda"),
    unidade,
    unidade_curta: textoCru(doCartao, "revenda_rotulo") || unidade,
    nome_um: textoCru(daPalavra, "nome_um"),
    nome_varias: textoCru(daPalavra, "nome_varias"),
    feminino: ligado(daPalavra, "feminino"),
  };
  const contas: Trocas = { ...valoresDasMarcas(c, { skus: [sku], cartao: p, marcado: 0, extras: [linha], exemplo: false, posicoes: new Map() }, 0) };
  // Não é marca do catálogo: a folha de publicar mostra `{cnpj}` como foi digitado, e a página também.
  delete contas.cnpj;
  return {
    ...contas,
    kit: textoDaLinha(c, skusDe(p), "quantidade").trim() || contas.kit,
    codigo: textoDaLinha(c, skusDe(p), "codigo", LINHAS).trim() || p.sku,
    item: textoCru(c.conteudo, "item_um").trim() || "produto",
    itens: String(total),
  };
}

/** O título, a descrição e a imagem no Google e no compartilhamento. O que é do produto vem antes do modelo da página. */
export function buscaDaPagina(c: ContextoDaPagina, aberto: Aberto): FilhoNaBusca {
  const p = aberto.cartao;
  const loja = c.marca.nome || "nossa loja";
  const resumo = p.vitrine.resumo ?? "";
  const marcas = { ...marcasDe(c, aberto), resumo };
  const dele = (id: string, max: number) => doModelo(textoDaLinha(c, skusDe(p), id, LINHAS), marcas, max, true);
  return {
    titulo: dele("titulo_busca", 120) || doModelo(textoCru(c.conteudo, "busca_titulo"), marcas, 120) || `${p.nome} · ${loja}`.slice(0, 120),
    descricao: dele("descricao_busca", 300) || doModelo(textoCru(c.conteudo, "busca_descricao"), marcas, 300) || (resumo || `${p.nome}: fotos, preço e como comprar na ${loja}.`).slice(0, 300),
    inteiro: true,
    imagem: enderecoDaFoto(p.fotos[0]?.url, c.url),
  };
}

const secao = (c: ContextoDaPagina, id: string, titulo: string, html: string) =>
  html ? parte(c, id, { tag: "section" }, `<div class="in">${html}</div>`).replace("<section ", `<section aria-labelledby="${titulo}" `) : "";

/** `outros` = os cartões dos outros produtos, já desenhados. */
export function paginaDoProduto(c: ContextoDaPagina, aberto: Aberto, outros: string): string {
  const { cartao: p, grupo } = aberto;
  const marcas = marcasDe(c, aberto);
  const skus = skusDe(p);
  const daLinha = (id: string) => textoDaLinha(c, skus, id, LINHAS).trim();
  const comMarcas = (cru: string, trocas = marcas) => escapeHtml(maiuscula(cru, trocar(cru, trocas)));
  /** O que a loja escreveu ou, sem nada, o texto de sempre. */
  const frase = (id: string, padrao = "") => comMarcas(textoCru(c.conteudo, id).trim() || padrao);
  /** A frase que continua a de antes (`14ª` peça vendida): sem a maiúscula de começo. */
  const segue = (id: string, padrao: string) => escapeHtml(trocar(textoCru(c.conteudo, id).trim() || padrao, marcas));
  const nome = escapeHtml(p.nome);
  const deGrupo = [escapeHtml(grupo.titulo), comMarcas(grupo.sub, { menor: grupo.menor })].filter(Boolean).join(" · ");

  /* O pedido */
  const daFicha = textoCru(c.conteudo, "mensagem").replaceAll("{produto}", () => p.nome).replaceAll("{codigo}", () => marcas.codigo!);
  // Esgotado não se pede com preço: vai a mensagem da ficha, que pergunta por ele.
  const mensagem = ((p.temEstoque && trocar(textoCru(c.conteudo, "prod_mensagem"), marcas)) || daFicha).replace(/\u00a0/g, " ");
  const botaoDaFicha = texto(c.conteudo, "botao_ficha");
  const doProduto = ` data-girumo-produto="${escapeHtml(p.sku)}"`;
  const pedir = (html: string) => zap(c, "btn-zap", html, mensagem).replace("<a", () => `<a${doProduto}`);
  const botao = pedir(`${ICONE_DO_WHATSAPP}<span>${(p.temEstoque && frase("prod_botao")) || botaoDaFicha}</span><i aria-hidden="true">↗</i>`);

  /* O começo */
  const selo = textoDaLinha(c, skus, "selo").trim() || p.vitrine.selo?.trim() || "";
  const chips = [marcas.kit!, marcas.idades!, trocar(textoCru(c.conteudo, "prod_chip"), marcas)].filter(Boolean).map((x) => `<span><i></i>${escapeHtml(x)}</span>`);
  if (!p.temEstoque) chips.unshift(`<span class="esgotado">${texto(c.conteudo, "esgotado") || "Esgotado"}</span>`);
  const aPartir = p.aPartirDe ? " a partir de" : "";
  const doTotal = `${frase("prod_total", "O {item}")}${aPartir}`;
  // Só o valor leva o produto: quem mede a página lê dali o preço, e não do preço antigo ao lado.
  const valor = `${p.precoCheio ? ` <s>${reais(p.precoCheio)}</s>` : ""}<b${doProduto}>${escapeHtml(marcas.total!)}</b>`;
  const precos = marcas.preco_peca
    ? `<div class="peca"><small>${frase("prod_peca", "{o} {um} sai")}${aPartir}</small><b>${escapeHtml(marcas.preco_peca)}<small>${segue("prod_cada", "cada")}</small></b></div><div class="total">${doTotal}${valor}</div>`
    : `<div class="peca"><small>${doTotal}</small>${valor}</div>`;
  const resumo = p.vitrine.resumo?.trim() ? `<p class="fechado"><b>${frase("prod_vem", "Como vem:")}</b> ${escapeHtml(p.vitrine.resumo)}</p>` : "";
  const comeco =
    tag("span", ' class="eyebrow"', deGrupo) + `<h1>${nome}</h1>` +
    tag("p", ' class="para"', [selo && `<b>${escapeHtml(comPonto(selo))}</b>`, comMarcas(daLinha("chamada"))].filter(Boolean).join(" ")) +
    tag("div", ' class="chips"', chips.join("")) +
    `<div class="compra"><div class="linha">${precos}</div>${botao}${botao && tag("span", ' class="sob"', frase("prod_sob"))}${resumo}</div>`;

  /* O vídeo no aparelho; sem ele, a foto do cartão */
  const video = p.vitrine.video;
  const daFoto = { classe: "capa", carregamento: "prioridade", sizes: "(min-width:900px) 400px, 380px" } as const;
  const propria = temVideo(video) ? fotoDaLinha(c, skus, "capa", LINHAS) : null;
  const capa = propria
    ? imagemDaFoto({ ...propria, alt: "" }, { ...daFoto, largura: 480, altura: 853 })
    : fotoDoCartao(c, { skus, fotos: p.fotos }, { ...daFoto, largura: 576, altura: 600 });
  const tocar = temVideo(video)
    ? `<button type="button" class="play"${dadosDoVideo(c, video!, `Vídeo: ${p.nome}`, propria?.src ?? "")}><i aria-hidden="true">▶</i><b>${frase("prod_video", "Ver o vídeo")}</b>${tag("small", "", frase("prod_video_nota", "Toque para ver"))}</button>`
    : "";
  const aparelho = capa || tocar ? `<div class="phone">${capa}${tocar}</div>` : "";
  const topo = parte(c, "pagina-produto", { tag: "header", classe: "k-hero" }, `<div class="in"><div class="texto">${comeco}</div>${aparelho}</div>`);

  /* A conta da revenda: só com o preço sugerido acima do custo */
  const numero = (rotulo: string, html: string, classe = "") => `<div${classe}><small>${rotulo}</small><b>${html}</b></div>`;
  const conta = marcas.lucro
    ? `<div class="conta-box rv"><div class="conta-topo"><b id="conta-t">${frase("conta_titulo", "Se você revender a {revenda} {cada}")}</b>${tag("span", "", frase("conta_ao_lado", "revenda sugerida pela loja"))}</div>` +
      `<div class="numeros">${numero(daLinha("sobra_rotulo") ? comMarcas(daLinha("sobra_rotulo")) : frase("conta_sobra", "Sobra por {um}"), escapeHtml(marcas.sobra!))}` +
      numero(frase("conta_paga", "O {item} se paga {no}"), `${escapeHtml(marcas.ordinal!)} <em>${segue("conta_vendida", "{um} vendid{o}")}</em>`) +
      `${numero(frase("conta_lucro", "Lucro no {item}"), escapeHtml(marcas.lucro), ' class="alta"')}</div>` +
      `${tag("p", ' class="nota"', frase("conta_nota", marcas.sobram ? `{os_outros} {sobram} {varias}, depois {do} {ordinal}, são lucro. ${NOTA_DA_CONTA}` : NOTA_DA_CONTA))}</div>`
    : "";

  /* As fotos, que abrem grandes */
  const fotos = p.fotos.slice(0, FOTOS_MAX).map((f, i) => ({ url: f.url, alt: f.alt || `${p.nome}, foto ${i + 1}` }));
  const quadros = fotos.map((f, i) => {
    const img = imagemDoProduto(f, { carregamento: "lazy", largura: 576, altura: 600, sizes: i ? "(min-width:700px) 280px, 46vw" : "(min-width:700px) 560px, 92vw" });
    return img && `<button type="button" popovertarget="f-${i + 1}" aria-label="Ampliar a foto ${i + 1}">${img}</button>`;
  }).join("");
  const janelas = c.escondidas.includes("pagina-fotos") ? "" : fotos.map((f, i) => {
    const img = imagemDoProduto(f, { carregamento: "lazy", largura: 576, altura: 600, sizes: "(min-width:600px) 560px, 96vw" });
    return img && `<div class="lb" id="f-${i + 1}" popover role="dialog" aria-label="Foto ampliada">${img}${fechar(`f-${i + 1}`, "Fechar a foto")}</div>`;
  }).join("");
  const dePerto = quadros
    ? `<span class="eyebrow">${frase("fotos_selo", "O que vem")}</span><h2 id="pecas-t">${frase("fotos_titulo", "{os} {varias}, de perto.")}</h2>` +
      `${tag("p", ' class="lead"', frase("fotos_texto"))}<div class="bento rv">${quadros}</div>`
    : "";

  /* A barra do celular. Nasce fora da tela, e o script a mostra quando o botão da página não está à vista. */
  const botaoDaBarra = p.temEstoque ? pedir(`${ICONE_DO_WHATSAPP}<span>${frase("barra_botao", "Pedir")}</span>`) : "";
  const naBarra = (textoCru(c.conteudo, "barra_texto").trim() || "{preco_peca} {cada} · {kit}")
    .split(" · ").map((x) => escapeHtml(trocar(x, marcas))).filter(Boolean)
    // Cada pedaço fica inteiro na linha; o separador anda junto do que vem antes.
    .map((x, i, todos) => `<span>${x}${i < todos.length - 1 ? " ·" : ""}</span>`).join(" ");
  const barra = botaoDaBarra &&
    `<div class="barra${c.modo === "publica" ? ' off" inert' : '"'}><div class="in"><div class="pr"><b>${frase("barra_titulo", "{total} o {item}")}</b>${tag("small", "", naBarra)}</div>${botaoDaBarra}</div></div>`;

  return (
    `<main>${topo}${secao(c, "pagina-conta", "conta-t", conta)}${secao(c, "pagina-fotos", "pecas-t", dePerto)}${confere(c, frase)}` +
    `${secao(c, "pagina-outros", "outros-t", osOutros(c, grupo.titulo, frase, outros))}</main>${barra}${janelas}` +
    (c.modo === "publica" ? `<script data-nonce>${SCRIPT_DO_PRODUTO}</script>` : "")
  );
}

type Frase = (id: string, padrao?: string) => string;

/** O que dá para conferir antes de pagar. O banco mostra a razão social, nunca o nome fantasia: sem ela, a linha não sai. */
function confere(c: ContextoDaPagina, frase: Frase): string {
  const titulo = frase("confere_titulo");
  if (!titulo) return "";
  const linha = (rotulo: string, valor: string, classe = "") => (valor ? `<dt>${rotulo}</dt><dd${classe}>${escapeHtml(valor)}</dd>` : "");
  const dados =
    linha(frase("confere_nome", "Razão social"), textoCru(c.conteudo, "razao_social"), ' class="ok"') +
    linha("CNPJ", c.marca.cnpj ? mascaraDoCnpj(c.marca.cnpj) : "") +
    linha("Endereço", enderecoEmUmaLinha(c.marca)) +
    linha("Instagram", c.marca.instagram ? `@${c.marca.instagram}` : "");
  const aviso = [frase("confere_aviso"), tag("b", "", frase("confere_forte")), frase("confere_depois")].filter(Boolean).join(" ");
  const quadro = dados || aviso
    ? `<div class="recibo rv"><div class="recibo-topo">${frase("confere_quadro", "Dados para conferir")}</div>${tag("dl", "", dados)}${tag("div", ' class="av"', aviso)}</div>`
    : "";
  return parte(c, "pagina-confere", { tag: "section" },
    `<div class="in confere"><div>${tag("span", ' class="eyebrow"', frase("confere_selo"))}<h2 id="conf-t">${titulo}</h2>${tag("p", ' class="lead"', frase("confere_texto"))}</div>${quadro}</div>`,
  ).replace("<section ", '<section aria-labelledby="conf-t" ');
}

function osOutros(c: ContextoDaPagina, grupo: string, frase: Frase, cartoes: string): string {
  if (!cartoes) return "";
  const href = c.modo === "previa" ? "" : ` href="${escapeHtml(c.endereco(c.caminho))}"`;
  return `${tag("span", ' class="eyebrow"', escapeHtml(grupo))}<h2 id="outros-t">${frase("outros_titulo", "Veja também")}</h2><div class="outros">${cartoes}</div>` +
    `<p class="sob todos"><a${href}>${frase("outros_link", "Ver o catálogo inteiro")}</a></p>`;
}

/** Só nesta página: a barra do celular e o vídeo, que só é pedido no toque. */
const SCRIPT_DO_PRODUTO = `(function () {
  var d = document;
  function todos(s, de) { return [].slice.call((de || d).querySelectorAll(s)); }

  var barra = d.querySelector(".barra"), botao = d.querySelector(".compra .btn-zap");
  if (barra && botao && "IntersectionObserver" in window) {
    new IntersectionObserver(function (vistos) {
      var some = vistos[vistos.length - 1].intersectionRatio >= .2;
      barra.classList.toggle("off", some);
      barra.inert = some;
    }, { threshold: [0, .2] }).observe(botao);
  }

${SCRIPT_DO_VIDEO}
})();`.replace(/^ +/gm, "");
