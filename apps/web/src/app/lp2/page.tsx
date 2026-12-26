import type { Metadata } from "next";
import { ENDERECO } from "@/components/home/conteudo";
import { PaginaPrincipal } from "@/components/home/pagina-principal";
import { BRAND } from "@/lib/brand";

const TITULO = "Girumo: posta nos seus grupos de WhatsApp e mostra quanto cada um vendeu";
const DESCRICAO =
  "Encheu o grupo. Vendeu quanto? Você escreve a novidade uma vez, a Girumo posta nos seus grupos de WhatsApp e mostra quanto cada um vendeu. A partir de R$ 197 por mês.";
/** O que aparece quando mandam o link no WhatsApp: a pergunta e a lista do topo da página. */
const IMAGEM_DO_LINK = "/principal/compartilhar.png";
const ALT_DA_IMAGEM =
  "Encheu o grupo. Vendeu quanto? Tela da Girumo com quanto cada grupo vendeu: VIP Atacado 12, R$ 12.456. Números de exemplo.";

/** A folha da montagem mostra uma semana que ainda vem: a página é refeita uma vez por dia. */
export const revalidate = 86400;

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
  return <PaginaPrincipal />;
}
