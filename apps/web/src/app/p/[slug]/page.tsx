import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { unstable_cache } from "next/cache";
import { getPublishedPageBySlug } from "@/lib/pages/store";
import { hostnameFromHostHeader } from "@/lib/custom-domains/host";
import { hostServesTenant } from "@/lib/custom-domains/serves-tenant";
import { avisoDaLoja, chaveDaEtiqueta, permissaoDaPagina } from "@/lib/jornada/servidor";
import type { ReactNode } from "react";
import { noticeTextFor, pageSummary, resolveTargetUrl } from "@/lib/pages/schema";
import { isLpContentV2, isLpContentV3 } from "@/lib/pages/render";
import { createRenderContextToken } from "@/lib/pages/render-context";
import { derivePalette, type AccessiblePalette } from "@/lib/pages/palette";
import { resolveTemplate, resolveStructure } from "@/components/pages/templates";
import { SectionsPage } from "@/components/pages/templates/v3/sections-page";
import { TrackingScripts } from "@/components/pages/tracking-scripts";

export const runtime = "nodejs";
/**
 * Explícito de propósito: a página só é dinâmica hoje porque lê `headers()` pra
 * pegar o nonce. Se alguém trocar essa leitura por outra coisa, ela voltaria a
 * ser pré-renderizada em silêncio — e aí o nonce do HTML cacheado nunca mais
 * bateria com o do header, derrubando todos os scripts da LP.
 */
export const dynamic = "force-dynamic";

/** Paleta de segurança se brand_color for inválido (não deve ocorrer em v2 publicado). */
const FALLBACK_PALETTE: AccessiblePalette = {
  brand: "#6e2233",
  accent: "#6e2233",
  onBrand: "#ffffff",
  adjusted: false,
  reason: null,
};

const SLUG_RE = /^[a-z0-9-]{3,60}$/;

/**
 * Cache ISR por slug com tag — o publish/edit no painel chama
 * revalidateTag(`lp:${slug}`) e a mudança reflete em segundos.
 * revalidate 300s cobre mudanças feitas fora do fluxo normal.
 */
function getCachedPage(slug: string) {
  return unstable_cache(
    () => getPublishedPageBySlug(slug),
    ["lp-public", slug],
    { tags: [`lp:${slug}`], revalidate: 300 },
  )();
}

type PageProps = { params: Promise<{ slug: string }>; searchParams?: Promise<{ gv?: string | string[] }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  if (!SLUG_RE.test(slug)) return { title: "Página não encontrada" };

  const page = await getCachedPage(slug);
  if (!page) return { title: "Página não encontrada" };
  if (!(await hostServesTenant(hostnameFromHostHeader((await headers()).get("host")), page.tenant_id))) {
    return { title: "Página não encontrada" };
  }

  const content = page.content;
  const summary = pageSummary(content);

  return {
    title: `${summary.headline} · ${content.store_name}`,
    description: summary.description,
    openGraph: {
      title: summary.headline,
      description: summary.description,
      images: [{ url: summary.ogImage }],
      locale: "pt_BR",
      type: "website",
    },
    // As LPs dos lojistas ficam FORA do índice (Fase 2 do SEO, item C1).
    // São centenas de páginas de terceiros, com conteúdo que não é nosso e que
    // muda quando o lojista quiser: indexá-las diluiria o portfólio finito de
    // 22 páginas que o plano constrói, e faria o Google julgar o domínio pela
    // qualidade média de conteúdo sobre o qual não temos controle nenhum.
    // `follow: false` já estava certo e continua: não passamos autoridade para
    // o destino do lojista.
    robots: { index: false, follow: false },
  };
}

export default async function PublicLandingPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  if (!SLUG_RE.test(slug)) notFound();

  const page = await getCachedPage(slug);
  if (!page) notFound();

  // Domínio próprio: o host do lojista só mostra página do próprio lojista.
  const requestHeaders = await headers();
  const [daLoja, aviso, noPrazo] = await Promise.all([
    hostServesTenant(hostnameFromHostHeader(requestHeaders.get("host")), page.tenant_id),
    avisoDaLoja(page.tenant_id),
    chaveDaEtiqueta(page.tenant_id),
  ]);
  // Com aviso, a etiqueta é quem o mostra: `avisoDaLoja` esperou a leitura, e agora a chave está no cache.
  const etiqueta = noPrazo ?? (aviso ? await chaveDaEtiqueta(page.tenant_id) : null);
  if (!daLoja) notFound();
  // Loja desligada: nenhuma prop a mais no HTML.
  const daJornada = etiqueta ? { etiqueta } : null;

  // Guarda de integridade (server-only, não vaza no HTML): página publicada sem
  // destino não existe. O destino NUNCA vai pro client — só o POST /api/p/lead o
  // resolve e devolve como redirect_url após a captura bem-sucedida.
  if (!resolveTargetUrl(page)) notFound();

  // Nonce da CSP desta request (middleware). O tracking cria os scripts dos
  // vendors em runtime via createElement — sem o nonce neles o browser bloqueia
  // e o lojista perde Pixel/GA4 sem nenhum erro visível.
  const nonce = requestHeaders.get("x-nonce");

  // O `?gv=` de outro visitante derruba o "pode" guardado aqui.
  const gv = (await searchParams)?.gv;
  const url = `https://girumo.invalid/p/${slug}${typeof gv === "string" ? `?gv=${encodeURIComponent(gv)}` : ""}`;
  const permissao = permissaoDaPagina({ headers: requestHeaders, url }, page.tenant_id, aviso);

  const content = page.content;
  const noticeText = noticeTextFor(content);
  const renderContext = createRenderContextToken({
    slug,
    publishedVersion: page.published_version ?? 0,
    structure: page.structure ?? "conversion",
    visualDirection: page.visual_direction ?? "premium",
    modelVersion: page.model_version ?? 1,
    noticeVersion: page.notice_version ?? "v1",
    noticeText,
  });
  let body: ReactNode;
  if (isLpContentV2(content)) {
    // Conteúdo v2 → estrutura editorial; paleta acessível derivada da marca.
    const Structure = resolveStructure();
    const palette = derivePalette(content.brand_color) ?? FALLBACK_PALETTE;
    body = (
      <Structure
        slug={slug}
        content={content}
        palette={palette}
        noticeText={noticeText}
        renderContext={renderContext}
      />
    );
  } else if (isLpContentV3(content)) {
    // Conteúdo v3 → página de seções (direção do template).
    body = (
      <SectionsPage
        slug={slug}
        content={content}
        noticeText={noticeText}
        renderContext={renderContext}
      />
    );
  } else {
    // Conteúdo legado → BasicTemplate (fallback), sem targetUrl no contrato.
    const Template = resolveTemplate(page.component_key);
    body = (
      <Template
        slug={slug}
        content={content}
        copy={page.template_copy}
        consentText={noticeText}
        renderContext={renderContext}
      />
    );
  }

  return (
    <>
      {body}
      <TrackingScripts
        slug={slug}
        renderContext={renderContext}
        metaPixelId={page.meta_pixel_id}
        ga4Id={page.ga4_id}
        nonce={nonce}
        {...daJornada}
        {...(permissao ? { aviso: permissao } : null)}
      />
    </>
  );
}
