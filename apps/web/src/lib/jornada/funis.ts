/** Os funis prontos: o único lugar que lista as faixas do cone e os nomes delas na tela. Puro. */
import type { ChaveDoFunil, FunilPronto } from "./tipos";

export type QuandoDaFaixa =
  | "visita" | "interesse" | "clique" | "produto" | "sacola" | "checkout" | "form" | "chat" | "whatsapp" | "conversa"
  | "grupo" | "contato" | "grupo_entrada" | "pedido" | "pago";
export type Funil = { chave: ChaveDoFunil; nome: string; faixas: { nome: string; quando: QuandoDaFaixa }[] };

/** Nomes e faixas da spec, "Funis prontos". Funil próprio da loja (`f_…`) usa as faixas de `todos`. */
export const FUNIS_PRONTOS: readonly Funil[] = [
  {
    chave: "todos",
    nome: "Loja toda",
    faixas: [
      { nome: "visitaram", quando: "visita" },
      { nome: "mostraram interesse", quando: "interesse" },
      { nome: "deixaram contato", quando: "contato" },
      { nome: "fizeram pedido", quando: "pedido" },
      { nome: "pagaram", quando: "pago" },
    ],
  },
  {
    chave: "vip",
    nome: "Grupo VIP",
    faixas: [
      { nome: "abriram a página", quando: "visita" },
      { nome: "deixaram o WhatsApp", quando: "contato" },
      { nome: "foram para o grupo", quando: "grupo" },
      { nome: "entraram no grupo", quando: "grupo_entrada" },
      { nome: "compraram", quando: "pago" },
    ],
  },
  {
    chave: "x1",
    nome: "WhatsApp 1 a 1",
    faixas: [
      { nome: "abriram a página", quando: "visita" },
      { nome: "falaram com o chat", quando: "chat" },
      { nome: "chamaram no WhatsApp", quando: "whatsapp" },
      { nome: "abriram pedido", quando: "pedido" },
      { nome: "pagaram", quando: "pago" },
    ],
  },
  {
    chave: "loja",
    nome: "Loja com checkout",
    faixas: [
      { nome: "abriram a loja", quando: "visita" },
      { nome: "viram um produto", quando: "produto" },
      { nome: "puseram na sacola", quando: "sacola" },
      { nome: "foram para o pagamento", quando: "checkout" },
      { nome: "pagaram", quando: "pago" },
    ],
  },
  {
    chave: "catalogo",
    nome: "Catálogo",
    faixas: [
      { nome: "abriram o catálogo", quando: "visita" },
      { nome: "viram um produto", quando: "produto" },
      { nome: "tocaram no WhatsApp", quando: "whatsapp" },
      { nome: "deixaram contato", quando: "contato" },
      { nome: "compraram", quando: "pago" },
    ],
  },
  {
    chave: "quiz",
    nome: "Quiz",
    faixas: [
      { nome: "abriram o quiz", quando: "visita" },
      { nome: "responderam tudo", quando: "form" },
      { nome: "deixaram o WhatsApp", quando: "contato" },
      { nome: "fizeram pedido", quando: "pedido" },
      { nome: "pagaram", quando: "pago" },
    ],
  },
  {
    chave: "bio",
    nome: "Link da bio",
    faixas: [
      { nome: "abriram a bio", quando: "visita" },
      { nome: "tocaram num botão", quando: "clique" },
      { nome: "deixaram contato", quando: "contato" },
      { nome: "fizeram pedido", quando: "pedido" },
      { nome: "pagaram", quando: "pago" },
    ],
  },
];

/** Da mais certeira à mais genérica: "loja" aparece no nome de muita loja. */
const PALAVRAS: readonly (readonly [string, FunilPronto])[] = [
  ["vip", "vip"],
  ["atendimento", "x1"],
  ["quiz", "quiz"],
  ["catalogo", "catalogo"],
  ["links", "bio"],
  ["bio", "bio"],
  ["checkout", "loja"],
  ["comprar", "loja"],
  ["produto", "loja"],
  ["loja", "loja"],
];

/**
 * Palpite; a loja corrige na tela. Primeiro um pedaço do caminho que seja a palavra ("/comprar/kit-vip" é da loja),
 * depois a palavra dentro de um nome ("/grupo-vip").
 */
export function funilDoCaminho(caminho: string): FunilPronto | null {
  let legivel = caminho;
  try {
    legivel = decodeURIComponent(caminho);
  } catch {
    // Escape torto: fica o texto como veio.
  }
  const pedacos = legivel.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split("/");
  for (const pedaco of pedacos) {
    const achado = PALAVRAS.find(([palavra]) => palavra === pedaco);
    if (achado) return achado[1];
  }
  const palavras = pedacos.flatMap((p) => p.split(/[^a-z0-9]+/));
  return PALAVRAS.find(([palavra]) => palavras.includes(palavra))?.[1] ?? null;
}
