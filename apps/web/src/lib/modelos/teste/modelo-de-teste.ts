/** Modelo que só existe nos testes: prova o motor sem entrar em `registro.ts`. Usa todos os tipos de campo. */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { ancora, blocos, imagemDaFoto, imagemDoProduto, itens, ligado, parte, produtosDoCampo, texto, textoComQuebras, videoDoCampo } from "../partes";
import type { Conteudo, Modelo } from "../tipos";

const exemplo: Conteudo = {
  titulo: "Moda infantil no atacado na {loja}",
  apoio: "Peças novas toda semana.\nPeça pelo grupo.",
  foto_capa: { exemplo: "capa.webp", alt: "Peças dobradas" },
  beneficios: [{ texto: "Troca fácil" }, { texto: "Entrega em 24 horas" }],
  galeria: [{ foto: { exemplo: "peca.webp" }, legenda: "Peça nova" }],
  botao: { tipo: "pagina", caminho: "/contato" },
  mostrar_selo: true,
  alinhamento: "centro",
  video: null,
  produtos: ["sku-1"],
};

export const modeloDeTeste: Modelo = {
  id: "grupo-vip",
  versao: 1,
  nome: "Modelo de teste",
  descricao: "Só nos testes",
  funil: "vip",
  partes: [
    {
      id: "chamada",
      nome: "Chamada",
      campos: [
        { id: "titulo", nome: "Título", tipo: "texto", max: 80 },
        { id: "apoio", nome: "Texto de apoio", tipo: "texto", max: 200, linhas: 3, opcional: true },
        { id: "foto_capa", nome: "Foto da capa", tipo: "foto", proporcao: [4, 5], minimo: [800, 1000] },
        { id: "botao", nome: "Botão", tipo: "link" },
        { id: "mostrar_selo", nome: "Mostrar o selo", tipo: "liga" },
        {
          id: "alinhamento", nome: "Alinhamento", tipo: "escolha",
          opcoes: [{ valor: "centro", nome: "No centro" }, { valor: "esquerda", nome: "À esquerda" }],
        },
      ],
    },
    {
      id: "beneficios",
      nome: "Benefícios",
      podeEsconder: true,
      campos: [
        {
          id: "beneficios", nome: "Benefícios", tipo: "lista", min: 1, max: 4,
          item: [{ id: "texto", nome: "Benefício", tipo: "texto", max: 60, promessa: true }],
        },
      ],
    },
    {
      id: "vitrine",
      nome: "Vitrine",
      podeEsconder: true,
      campos: [
        {
          id: "galeria", nome: "Fotos", tipo: "lista", min: 0, max: 3, opcional: true,
          item: [
            { id: "foto", nome: "Foto", tipo: "foto", proporcao: [1, 1], minimo: [600, 600] },
            { id: "legenda", nome: "Legenda", tipo: "texto", max: 40, opcional: true },
          ],
        },
        { id: "video", nome: "Vídeo", tipo: "video", opcional: true },
        { id: "produtos", nome: "Produtos", tipo: "produtos", min: 0, max: 4, opcional: true },
        { id: "chat", nome: "Chat", tipo: "chat", opcional: true },
        { id: "campanha", nome: "Campanha", tipo: "campanha", opcional: true },
        { id: "historia", nome: "História", tipo: "rico", max: 5, opcional: true },
      ],
    },
  ],
  exemplo,
  css:
    ":root{--marca-principal:#0B6B4F;--marca-destaque:#F2B705;--marca-fundo:#FFFFFF;--marca-texto:#1A1A1A;" +
    "--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#1A1A1A}" +
    "body{margin:0;background:var(--marca-fundo);color:var(--marca-texto);font:16px/1.5 system-ui,sans-serif}" +
    ".mt-botao{display:inline-block;padding:14px 22px;background:var(--marca-principal);color:var(--marca-sobre-principal)}" +
    ".mt-capa{width:100%;height:auto;object-fit:cover}",
  corpo(c) {
    const chamada =
      `<h1>${texto(c.conteudo, "titulo")}</h1><p>${textoComQuebras(c.conteudo, "apoio")}</p>` +
      imagemDaFoto(c.foto("foto_capa"), { classe: "mt-capa", sizes: "100vw", carregamento: "prioridade", largura: 800, altura: 1000 }) +
      ancora(c, "botao", { classe: "mt-botao" }, "Quero entrar") +
      (ligado(c.conteudo, "mostrar_selo") ? "<small>Selo</small>" : "");
    const beneficios = `<ul>${itens(c, "beneficios").map((i) => `<li>${texto(i, "texto")}</li>`).join("")}</ul>`;
    const fotos = itens(c, "galeria")
      .map((i, n) => `<figure>${imagemDaFoto(c.foto(`galeria.${n}.foto`), { sizes: "50vw", carregamento: "lazy" })}<figcaption>${texto(i, "legenda")}</figcaption></figure>`)
      .join("");
    const produtos = produtosDoCampo(c, "produtos")
      .map((p) => `<p>${escapeHtml(p.nome)}</p>${p.fotos.map((f) => imagemDoProduto(f, { carregamento: "lazy" })).join("")}`)
      .join("");
    return `<main>${parte(c, "chamada", { tag: "section" }, chamada)}${parte(c, "beneficios", { tag: "section", classe: "mt-b" }, beneficios)}${parte(c, "vitrine", { tag: "section" }, `${fotos}${videoDoCampo(c, "video", { classe: "mt-v", titulo: "Vídeo da loja" })}${produtos}${blocos(c.conteudo, "historia")}`)}</main>`;
  },
  script: 'document.documentElement.setAttribute("data-script","rodou")',
  dadosDaBusca: (c) => [{ "@context": "https://schema.org", "@type": "Organization", name: c.marca.nome }],
};
