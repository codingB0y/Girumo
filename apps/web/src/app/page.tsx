import type { Metadata } from "next";
import { DUVIDAS, TAMANHOS } from "@/components/home/conteudo";
import { PaginaPrincipal } from "@/components/home/pagina-principal";
import { BRAND, getBrandAssetUrl, getPublicSiteUrl } from "@/lib/brand";

/* ============================== SEO ============================== */

const SITE_URL = getPublicSiteUrl();
const TITULO = "Girumo: posta nos seus grupos de WhatsApp e mostra quanto cada um vendeu";
const DESCRICAO =
  "Encheu o grupo. Vendeu quanto? Você escreve a novidade uma vez, a Girumo posta nos seus grupos de WhatsApp e mostra quanto cada um vendeu. A partir de R$ 197 por mês.";
/** O que aparece quando mandam o link no WhatsApp: a pergunta e a lista do topo da página. */
const IMAGEM_DO_LINK = "/principal/compartilhar.png";
const ALT_DA_IMAGEM =
  "Encheu o grupo. Vendeu quanto? Tela da Girumo com quanto cada grupo vendeu: VIP Atacado 12, R$ 12.456. Números de exemplo.";

const JSON_LD_FAQ = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: DUVIDAS.map(({ pergunta, resposta }) => ({
    "@type": "Question",
    name: pergunta,
    acceptedAnswer: { "@type": "Answer", text: resposta },
  })),
};

const PRECOS = TAMANHOS.map(({ preco }) => preco);

const JSON_LD_SOFTWARE = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: BRAND.name,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description: DESCRICAO,
  url: SITE_URL,
  offers: {
    "@type": "AggregateOffer",
    priceCurrency: "BRL",
    lowPrice: String(Math.min(...PRECOS)),
    highPrice: String(Math.max(...PRECOS)),
    // Sem este campo o AggregateOffer fica incompleto e o Google costuma descartar o bloco inteiro.
    offerCount: String(PRECOS.length),
  },
};

/**
 * Entidade da marca. Fica AQUI e não no root layout de propósito: o root
 * envolve todas as rotas, inclusive `/p/[slug]` — as landing pages dos
 * LOJISTAS. Declarar ali faria cada página de outra marca afirmar que a
 * organização dona do conteúdo é a Girumo. A home é onde o Google ancora a
 * entidade de um site, então é onde ela pertence.
 *
 * Sem `sameAs`: não há perfil de rede social declarado no contrato de marca, e
 * inventar URL de perfil em dado estruturado é pior que omitir o campo.
 */
const JSON_LD_ORGANIZATION = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: BRAND.name,
  url: SITE_URL,
  logo: getBrandAssetUrl(BRAND.symbolAsset),
  description: DESCRICAO,
};

/** A folha da montagem mostra uma semana que ainda vem: a página é refeita uma vez por dia. */
export const revalidate = 86400;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { absolute: TITULO },
  description: DESCRICAO,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: "/",
    siteName: BRAND.name,
    title: TITULO,
    description: DESCRICAO,
    images: [{ url: IMAGEM_DO_LINK, width: 1200, height: 630, alt: ALT_DA_IMAGEM }],
  },
  twitter: { card: "summary_large_image", title: TITULO, description: DESCRICAO, images: [IMAGEM_DO_LINK] },
};

export default function HomePage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD_ORGANIZATION) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD_FAQ) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD_SOFTWARE) }} />
      <PaginaPrincipal />
    </>
  );
}
