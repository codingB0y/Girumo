// apps/web/src/lib/bio/rota-publica.ts
import "server-only";
import { after } from "next/server";

import { paginaPublicaDaLoja, paginaPublicaPorSlug, type DadosDaPagina } from "@/lib/bio/cache";
import { SLUG_BIO } from "@/lib/bio/documento";
import { pedidoDaBio, trechoDaVisita } from "@/lib/bio/jornada";
import { renderPaginaBio, renderPaginaNaoEncontrada } from "@/lib/bio/render";
import { BIO_DOMINIO, LINK_NAO_ENCONTRADO, hostnameFromHostHeader, isFirstPartyHost } from "@/lib/custom-domains/host";
import {
  avisoDaLoja,
  chaveDaEtiqueta,
  comCookies,
  permissaoDaPagina,
  visitaDoServidor,
  type Aviso,
  type VisitaDoServidor,
} from "@/lib/jornada/servidor";
import { isBotUserAgent, isRateLimited } from "@/lib/pages/analytics";
import { contarBio } from "@/lib/stores/bio-pages";
import { getActiveDomainTenant } from "@/lib/stores/custom-domains";

/**
 * `GET|HEAD /bio/<slug>` — página pública do link da bio (spec link-da-bio §6 e §7).
 *
 * O HTML sai do renderizador com o nonce que o middleware pôs em `x-nonce`; o
 * dado vem do cache (5 min). A CSP sai do middleware e o 308 de `app.`/apex do
 * next.config: aqui só a decisão da resposta e a contagem da visita.
 *
 * Cache e banco entram por parâmetro para o teste trocá-los sem rede (o desenho
 * de `renomearSlugCampanha`).
 */
const DEPS = {
  porSlug: paginaPublicaPorSlug,
  daLoja: paginaPublicaDaLoja,
  donoDoHost: getActiveDomainTenant,
  contar: contarBio,
  visita: visitaDoServidor,
  aviso: avisoDaLoja,
  etiqueta: chaveDaEtiqueta,
};
export type DepsBio = typeof DEPS;

/** O teto do `/api/p/track`: por IP e página, por minuto (spec §7). */
const VISITAS_POR_MINUTO = 30;
const CABECALHO_HTML = {
  "content-type": "text/html; charset=utf-8",
  "x-robots-tag": "noindex",
  // O HTML leva o nonce desta request: guardado num cache compartilhado, valeria para todo mundo.
  "cache-control": "private, no-store",
};
const CABECALHO_TEXTO = { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" };

export async function responderBio(req: Request, slug: string, deps: DepsBio = DEPS): Promise<Response> {
  try {
    if (slug === BIO_DOMINIO) return await raizDoDominio(req, deps);
    // Fora do formato nem consulta: slug inventado não vira chave de cache.
    if (!SLUG_BIO.test(slug)) return naoEncontrada(req); // o SLUG_BIO do PR 2 já conta 3–40
    let visita: Promise<VisitaDoServidor | null> | null = null;
    let avisando: Promise<Aviso> | null = null;
    const busca = await deps.porSlug(slug, (a) => {
      visita = deps.visita(req, pedidoDaBio(a.tenantId, `/bio/${a.slug}`));
      avisando = deps.aviso(a.tenantId);
    });
    if (!busca) return naoEncontrada(req);
    if (busca.tipo === "mudou") return paraOSlugAtual(req, busca.slugAtual);
    return await pagina(req, busca.dados, visita, avisando, deps);
  } catch (e) {
    console.error(`[bio] ${slug}: página não abriu`, e);
    return new Response("Não conseguimos abrir agora. Tente de novo em instantes.", {
      status: 503,
      headers: { ...CABECALHO_TEXTO, "cache-control": "no-store" },
    });
  }
}

/**
 * Raiz do domínio do lojista: o middleware reescreve `/` para `/bio/_dominio`
 * (spec §6). Em host do Girumo esse caminho não existe. No domínio, só a página
 * da loja DONA do host ativo, com a origem dele; sem dono ou sem página, o mesmo
 * 404 de texto do middleware.
 */
async function raizDoDominio(req: Request, deps: DepsBio): Promise<Response> {
  const host = hostnameFromHostHeader(req.headers.get("host"));
  if (isFirstPartyHost(host)) return naoEncontrada(req);
  const tenantId = await deps.donoDoHost(host);
  const visita = tenantId ? deps.visita(req, pedidoDaBio(tenantId, "/")) : null;
  const avisando = tenantId ? deps.aviso(tenantId) : null;
  const dados = tenantId ? await deps.daLoja(tenantId, `https://${host}`) : null;
  if (!dados) return new Response(LINK_NAO_ENCONTRADO, { status: 404, headers: CABECALHO_TEXTO });
  return pagina(req, dados, visita, avisando, deps);
}

async function pagina(
  req: Request,
  dados: DadosDaPagina,
  aberta: Promise<VisitaDoServidor | null> | null,
  avisando: Promise<Aviso> | null,
  deps: DepsBio,
): Promise<Response> {
  const visita = await aberta;
  const aviso = await (avisando ?? deps.aviso(dados.tenantId));
  // Depois do aviso, que já leu a loja: a chave sai do cache. Robô não ganha a etiqueta.
  const etiqueta = aviso && !isBotUserAgent(req.headers.get("user-agent")) ? await deps.etiqueta(dados.tenantId) : null;
  const html = renderPaginaBio(dados, {
    modo: "publica",
    nonce: req.headers.get("x-nonce"),
    animarEntrada: dados.documento.animar,
    jornada: trechoDaVisita(dados, visita, new Date(), req.url),
    aviso: permissaoDaPagina(req, dados.tenantId, aviso),
    etiqueta,
  });
  if (ehVisita(req)) {
    // Depois da resposta: a contagem nunca segura a página, e falha aqui só vai pro log.
    after(async () => {
      try {
        if (await isRateLimited("bio-visita", req, VISITAS_POR_MINUTO, dados.paginaId)) return;
        await deps.contar(dados.paginaId, "visita");
      } catch (e) {
        console.error(`[bio] ${dados.paginaId}: visita não contada`, e);
      }
    });
  }
  visita?.registrar([{ tipo: "pagina" }]);
  return comCookies(new Response(html, { status: 200, headers: CABECALHO_HTML }), visita);
}

/** Visita = GET de gente. HEAD, prefetch do navegador e robô de prévia de link não contam. */
function ehVisita(req: Request): boolean {
  if (req.method !== "GET") return false;
  const proposito = `${req.headers.get("sec-purpose") ?? ""} ${req.headers.get("purpose") ?? ""}`;
  if (/prefetch/i.test(proposito)) return false;
  return !isBotUserAgent(req.headers.get("user-agent"));
}

/**
 * Slug antigo → o atual. `no-store`: a loja pode voltar ao slug antigo, e um 301
 * guardado no navegador viraria laço. A query vai junto (utm do anúncio, do QR).
 */
function paraOSlugAtual(req: Request, slugAtual: string): Response {
  // O slug vem do banco, mas vira Location: fora do formato (`//evil.com`) seria redirect aberto.
  if (!SLUG_BIO.test(slugAtual)) return naoEncontrada(req);
  return new Response(null, {
    status: 301,
    headers: { location: `/bio/${slugAtual}${new URL(req.url).search}`, "cache-control": "no-store" },
  });
}

function naoEncontrada(req: Request): Response {
  return new Response(renderPaginaNaoEncontrada(req.headers.get("x-nonce")), { status: 404, headers: CABECALHO_HTML });
}
