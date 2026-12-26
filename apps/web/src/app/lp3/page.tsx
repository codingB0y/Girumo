import type { Metadata } from "next";
import { IMAGEM_DO_LINK } from "@/components/experimente/imagens";
import { PaginaExperimente } from "@/components/experimente/pagina-experimente";
import { ALT_DA_IMAGEM, DESCRICAO, TITULO } from "@/components/experimente/textos";
import { BRAND } from "@/lib/brand";

/* Fora do índice, como as páginas de anúncio: disputaria busca com a home. */
export const metadata: Metadata = {
  title: { absolute: TITULO },
  description: DESCRICAO,
  robots: { index: false, follow: true },
  alternates: { canonical: "/lp3" },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: "/lp3",
    siteName: BRAND.name,
    title: TITULO,
    description: DESCRICAO,
    images: [{ url: IMAGEM_DO_LINK, width: 1200, height: 630, alt: ALT_DA_IMAGEM }],
  },
  twitter: { card: "summary_large_image", title: TITULO, description: DESCRICAO, images: [IMAGEM_DO_LINK] },
};

export default function Lp3Page() {
  return <PaginaExperimente />;
}
