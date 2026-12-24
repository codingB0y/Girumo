import type { MetadataRoute } from "next";
import { getPublicSiteUrl } from "@/lib/brand";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getPublicSiteUrl();

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Área logada e rotas internas não devem ser indexadas.
      //
      // `/p/` (LPs), `/r/` e `/c/` (links), `/bio/` (link da bio) e `/rastreio/`
      // (pedido da compradora) entram pelo
      // mesmo motivo: são páginas de terceiros, em volume, cujo conteúdo
      // não controlamos. O `index: false` no metadata da própria página é o
      // gate real — o Disallow aqui apenas evita gastar orçamento de rastreio.
      // Os dois juntos são de propósito: Disallow sozinho impediria o robô de
      // LER o noindex de uma URL que ele já conhecesse por link externo.
      //
      // `/s/` são as páginas-modelo das lojas: em girumo.com.br são sempre `noindex`; o Google acha a do domínio da loja.
      //
      // `/chat/` é o chat do site (documento do iframe e arquivos do widget): não é
      // página para busca, e o documento também responde `X-Robots-Tag: noindex`.
      disallow: ["/painel", "/api", "/p/", "/r/", "/c/", "/bio/", "/rastreio/", "/chat/", "/s/"],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
