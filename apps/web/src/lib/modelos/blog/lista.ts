/** A página do blog: os artigos no ar, o mais novo em destaque. É dela também a moldura de cada artigo. */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { enderecoNoAr, ESQUEMA, idDoArtigo, idDoBlog, imagemDaBusca, lojaQuePublica, trilha } from "../dados-da-busca";
import { itens, parte, texto, textoCru } from "../partes";
import type { Campo, ContextoDaPagina, Modelo } from "../tipos";
import { CSS } from "./css";
import { EXEMPLO_DO_BLOG } from "./exemplo";
import { cartao, fecho, nomeDaLoja, nomeDoBlog, pe, topo } from "./moldura";
import { SCRIPT } from "./script";

const t = (id: string, nome: string, max: number, o: Partial<Extract<Campo, { tipo: "texto" }>> = {}): Campo => ({
  id, nome, tipo: "texto", max, ...o,
});
const opcional = { opcional: true } as const;
const link = (id: string, nome: string): Campo => ({ id, nome, tipo: "link", ...opcional });

function hero(c: ContextoDaPagina): string {
  const selo = texto(c.conteudo, "selo");
  const destaque = texto(c.conteudo, "titulo_destaque");
  const lead = texto(c.conteudo, "texto");
  const fatos = itens(c, "fatos")
    .filter((f) => textoCru(f, "rotulo") || textoCru(f, "valor"))
    .map((f) => `<span>${texto(f, "rotulo")}<b>${texto(f, "valor")}</b></span>`)
    .join("");
  return parte(c, "capa", { tag: "header", classe: "b-hero escuro" },
    `<div class="in">${selo ? `<span class="eyebrow">${selo}</span>` : ""}<h1>${texto(c.conteudo, "titulo")}${destaque ? ` <em>${destaque}</em>` : ""}</h1>` +
    `${lead ? `<p class="lead">${lead}</p>` : ""}${fatos ? `<div class="fatos">${fatos}</div>` : ""}</div>`);
}

function artigos(c: ContextoDaPagina): string {
  const botaoDoPrimeiro = textoCru(c.conteudo, "destaque_botao") || "Ler";
  const botao = textoCru(c.conteudo, "cartao_botao") || "Ler";
  const [primeiro, ...resto] = c.artigos;
  const grade = resto.map((a) => cartao(c, a, { botao })).join("");
  const miolo = primeiro
    ? `${cartao(c, primeiro, { destaque: true, botao: botaoDoPrimeiro })}${grade ? `<div class="posts">${grade}</div>` : ""}`
    : `<p class="sem-artigos">${escapeHtml(textoCru(c.conteudo, "sem_artigos") || "Em breve.")}</p>`;
  return parte(c, "artigos", { tag: "section", classe: "artigos" }, `<div class="in"><h2 id="artigos-t" class="sr">Artigos</h2>${miolo}</div>`)
    .replace("<section ", '<section aria-labelledby="artigos-t" ');
}

function dadosDaBusca(c: ContextoDaPagina): object[] {
  if (!c.url) return [];
  const descricao = textoCru(c.conteudo, "texto");
  return [
    {
      "@context": ESQUEMA,
      "@type": "Blog",
      "@id": idDoBlog(c.url),
      name: nomeDoBlog(c),
      url: c.url,
      ...(descricao ? { description: descricao } : {}),
      inLanguage: "pt-BR",
      publisher: lojaQuePublica(c, nomeDaLoja(c)),
      blogPost: c.artigos.flatMap((a) => {
        const url = enderecoNoAr(c, a.caminho);
        const imagem = imagemDaBusca(c, a.capa);
        return url
          ? [{ "@type": "BlogPosting", "@id": idDoArtigo(url), headline: a.titulo, url, datePublished: a.publicadoEm, ...(imagem ? { image: imagem } : {}) }]
          : [];
      }),
    },
    trilha([["Início", enderecoNoAr(c, "/")], ["Blog", null]]),
  ];
}

export const modeloBlog: Modelo = {
  id: "blog",
  versao: 1,
  nome: "Blog",
  descricao: "A lista dos seus artigos, com o mais novo em destaque. O topo, o fecho e o rodapé valem para cada artigo.",
  funil: "todos",
  semSacola: true,
  blog: "lista",
  partes: [
    {
      id: "topo", nome: "Barra do topo", campos: [
        { id: "menu", nome: "Menu", tipo: "lista", min: 0, max: 4, ...opcional, item: [t("nome", "Nome", 24), link("destino", "Para onde leva")] },
        link("contato", "Botão de contato leva para"),
        t("contato_botao", "Texto do botão de contato", 40, opcional),
      ],
    },
    {
      id: "capa", nome: "Abertura", campos: [
        t("selo", "Selo", 60, opcional),
        t("titulo", "Título", 80),
        t("titulo_destaque", "Fim do título, em destaque", 60, opcional),
        t("texto", "Texto", 500, { linhas: 4, ...opcional }),
        { id: "fatos", nome: "Fatos", tipo: "lista", min: 0, max: 4, ...opcional, item: [t("rotulo", "Rótulo", 30), t("valor", "Valor", 40)] },
      ],
    },
    {
      id: "artigos", nome: "Artigos", campos: [
        t("destaque_botao", "Chamada do artigo em destaque", 30, opcional),
        t("cartao_botao", "Chamada dos outros artigos", 30, opcional),
        t("sem_artigos", "Frase enquanto não há artigo", 160, { linhas: 2, ...opcional }),
      ],
    },
    {
      id: "autor", nome: "Quem escreve", campos: [
        t("autor_nome", "Nome", 60, opcional),
        { id: "autor_foto", nome: "Foto", tipo: "foto", proporcao: [1, 1], minimo: [144, 144], ...opcional },
        t("autor_rotulo", "Rótulo", 30, opcional),
        t("autor_texto", "Sobre quem escreve", 400, { linhas: 4, ...opcional }),
        t("autor_link_texto", "Texto do link", 60, opcional),
        link("autor_link", "O link leva para"),
      ],
    },
    {
      id: "fecho", nome: "Fecho com contato", podeEsconder: true, campos: [
        { id: "fecho_fotos", nome: "Fotos", tipo: "lista", min: 0, max: 2, ...opcional,
          item: [{ id: "foto", nome: "Foto", tipo: "foto", proporcao: [4, 5], minimo: [720, 900] }] },
        t("fecho_selo", "Selo", 40, opcional),
        t("fecho_titulo", "Título", 80, opcional),
        t("fecho_texto", "Texto", 300, { linhas: 3, ...opcional }),
        t("fecho_botao", "Botão de contato", 40, opcional),
        t("fecho_botao2", "Segundo botão", 40, opcional),
        link("fecho_destino2", "O segundo botão leva para"),
        { id: "fecho_links", nome: "Links embaixo", tipo: "lista", min: 0, max: 4, ...opcional, item: [t("nome", "Nome", 50), link("destino", "Para onde leva")] },
      ],
    },
    { id: "rodape", nome: "Rodapé", campos: [t("razao_social", "Razão social", 120, opcional), t("rodape_blog", "Nome do link para o blog", 40, opcional)] },
    {
      id: "barra", nome: "Barra fixa no celular", campos: [
        t("barra_titulo", "Título", 40, opcional),
        t("barra_texto", "Linha de apoio", 60, { ajuda: "Separe os pedaços com “ · ”.", ...opcional }),
        t("barra_botao", "Botão", 30, opcional),
      ],
    },
  ],
  exemplo: EXEMPLO_DO_BLOG,
  css: CSS,
  script: SCRIPT,
  corpo(c) {
    return `${topo(c)}<main>${hero(c)}${artigos(c)}${fecho(c)}</main>${pe(c)}`;
  },
  dadosDaBusca,
};
