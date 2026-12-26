import type { Metadata } from "next";
import { PaginaEncarte } from "@/components/encarte/pagina-encarte";
import { ENDERECO, TAMANHOS } from "@/components/home/conteudo";
import { BRAND } from "@/lib/brand";

const TITULO = "Girumo: 1 post, 50 grupos de WhatsApp, 0 copia e cola";
const DESCRICAO = `A Girumo posta pelo seu número nos seus grupos de WhatsApp, abre outro quando um lota e mostra quanto cada um vendeu. A partir de R$ ${TAMANHOS[0].preco} por mês.`;
/** O que aparece quando mandam o link no WhatsApp: a manchete da capa. */
const IMAGEM_DO_LINK = "/encarte/compartilhar.png";
const ALT_DA_IMAGEM = `1 post, 50 grupos, 0 copia e cola. Painel da Girumo no celular, postando em 12 grupos. A partir de R$ ${TAMANHOS[0].preco} por mês.`;

/* Fora do índice, como as páginas de anúncio: disputaria busca com a home. */
export const metadata: Metadata = {
  title: { absolute: TITULO },
  description: DESCRICAO,
  robots: { index: false, follow: true },
  alternates: { canonical: ENDERECO },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: ENDERECO,
    siteName: BRAND.name,
    title: TITULO,
    description: DESCRICAO,
    images: [{ url: IMAGEM_DO_LINK, width: 1200, height: 630, alt: ALT_DA_IMAGEM }],
  },
  twitter: { card: "summary_large_image", title: TITULO, description: DESCRICAO, images: [IMAGEM_DO_LINK] },
};

export default function Lp2Page() {
  return <PaginaEncarte />;
}
