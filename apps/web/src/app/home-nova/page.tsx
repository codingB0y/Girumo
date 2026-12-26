import type { Metadata } from "next";
import { PaginaPrincipal } from "@/components/home/pagina-principal";

/* A home nova (tamanhos P, M e G), para conferir no celular antes de ir para "/". Fora do índice e sem link de lugar
   nenhum: o que ela promete só vale depois que os planos trocarem. O PR que a puser em "/" apaga esta rota. Abre sem
   sessão porque está em PUBLIC_PAGES (lib/public-pages.ts). */
export const metadata: Metadata = {
  title: { absolute: "Girumo: a página principal nova" },
  robots: { index: false, follow: false },
};

/** A folha da montagem mostra uma semana que ainda vem: a página é refeita uma vez por dia. */
export const revalidate = 86400;

export default function HomeNovaPage() {
  return <PaginaPrincipal />;
}
