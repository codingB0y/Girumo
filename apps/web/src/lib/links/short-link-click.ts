import { USE_SUPABASE } from "@/lib/stores/use-supabase";
import * as linksStore from "@/lib/stores/tracked-links";
import * as campaignsStore from "@/lib/stores/campaign-groups";
import { listCampaignGroupStates } from "@/lib/stores/campaign-group-states";
import { resolveClickTarget, toResolvableGroup, type BlockedReason, type ClickTarget } from "@/lib/links/resolve-click-target";
import { getLink, recordClick, clickCounts, type ClickEvent } from "@/lib/store";
import { findCampanhaBySlug } from "@/lib/campanhas-store";
import { listGroups as listLegacyGroups, nextAvailableGroup as legacyNextGroup } from "@/lib/groups-store";
import { after } from "next/server";
import {
  ENTRADA_DEFAULTS,
  INTEGRACOES_DEFAULTS,
  hasIntegracao,
  readEntrada,
  readIntegracoes,
} from "@/lib/campaigns/settings";
import { buildCapiPayload, firstForwardedIp } from "@/lib/campaigns/meta-capi";
import { lotadoRedirect, renderBlockedPage, renderEntryPage } from "@/lib/campaigns/entry-page";
import { isMobileUa, readCookie, rememberCookieHeader, rememberCookieName, whatsappDeepLink } from "@/lib/links/deep-link";
import { hostnameFromHostHeader, isFirstPartyHost } from "@/lib/custom-domains/host";
import { hostServesTenant } from "@/lib/custom-domains/serves-tenant";
import { BOT_UA } from "@/lib/links/bot-ua";
import { cidDaUrl } from "@/lib/links/cid";
import { refDaUrl, trazGv, urlSemRef } from "@/lib/links/ig-ref";
import { markClicked } from "@/lib/stores/ig-runs";
import { portaDoCadastro } from "@/lib/stores/site-captures";
import { leadDoLink } from "@/lib/jornada/conversoes/link";
import { lerLink } from "@/lib/jornada/medidor/links";
import { avisoDaLoja, comCookies, destinoComVisita, navegadorNoCookie, semPermissao, visitaDoServidor, type EventoDoServidor, type VisitaDoServidor } from "@/lib/jornada/servidor";
import { capiEnvio, pixelDaTela } from "./decisao";

// Mensagem por motivo de bloqueio. "Sem convite"/"sem grupo" NÃO podem dizer
// "cheio": o grupo pode estar vazio e só faltar configuração no painel — mentir
// pro visitante esconde justamente o que o lojista precisa arrumar.
const BLOCKED_MESSAGE: Record<BlockedReason, string> = {
  "cap-reached": "Este grupo já está cheio. Em breve abriremos um novo lote. 💛",
  "all-full": "Todos os grupos desta campanha estão cheios. Em breve abriremos um novo. 💛",
  "no-invite": "Esta campanha ainda não está aberta. Volte daqui a pouco. 💛",
  "no-admin": "Esta campanha ainda não está aberta. Volte daqui a pouco. 💛",
  "empty-pool": "Esta campanha ainda não está aberta. Volte daqui a pouco. 💛",
  closed: "Esta campanha já encerrou. Fique de olho: em breve tem novidade. 💛",
};

/**
 * Resolve um clique em `/r/:slug` ou `/c/:slug` para um redirecionamento de
 * grupo. Extraído do route handler porque `/c/[slug]` precisa da MESMA lógica
 * com tracking próprio — o prefixo da URL da requisição decide o `Path` do
 * cookie de "grupo lembrado", nada mais muda por prefixo.
 *
 * Dois tipos de link:
 *  1) link MESTRE de campanha (`campaign_group_id` preenchido) → grupo lembrado
 *     pelo cookie ou o grupo `enchendo` da campanha, que o banco escolhe
 *     (`campaign_group_states`: nunca um lotado; o reaberto tem prioridade),
 *     obedecendo às configurações de entrada da campanha (deep link, encerramento, lotado).
 *  2) link comum → destino fixo, respeitando clickCap ("grupo cheio").
 *
 * Banco fora (ou soluço de rede) não vira o 500 vazio do Next: o convite mora no
 * banco, então não há grupo para onde mandar, mas quem clicou é cliente da loja e
 * vê uma página dizendo para tentar de novo. O erro vai para o log.
 */
export async function handleShortLinkClick(req: Request, slug: string): Promise<Response> {
  try {
    return await resolveShortLinkClick(req, slug);
  } catch (e) {
    console.error(`[short-link] ${slug}: link não abriu`, e);
    return html(
      renderBlockedPage({ loja: "", title: "Link indisponível", message: "Não conseguimos abrir agora. Tente de novo em instantes." }),
      503,
    );
  }
}

async function resolveShortLinkClick(req: Request, slug: string): Promise<Response> {
  const ua = req.headers.get("user-agent") ?? "";
  // Só conta clique de gente real — bot/preview/crawler redireciona mas não conta.
  const human = !BOT_UA.test(ua);

  const host = hostnameFromHostHeader(req.headers.get("host"));
  // Modo JSON (dev) não conhece domínio próprio: host de lojista não abre nada.
  if (!USE_SUPABASE) return isFirstPartyHost(host) ? legacyGet(req, slug, ua, human) : notFoundPage();

  const link = await linksStore.getTrackedLinkBySlug(slug);
  if (!link) return notFoundPage();
  // Sem `await`: a Jornada corre junto com as leituras abaixo, tem prazo próprio e nunca lança.
  const visitando = human
    ? visitaDoServidor(req, { tenantId: link.tenant_id, superficie: "link", funil: "vip", caminho: new URL(req.url).pathname })
    : null;
  // Também sem `await`. Robô não manda cookie nem cria visita: só se pergunta o aviso se houver tag para tirar.
  const avisando = human ? avisoDaLoja(link.tenant_id) : null;
  // Domínio próprio: o host do lojista só abre link do próprio lojista. O slug
  // é global, então sem isto qualquer loja abriria o link de outra no endereço dela.
  if (!(await hostServesTenant(host, link.tenant_id))) return notFoundPage();

  // Daqui pra baixo o tenant sai da PRÓPRIA linha do link: toda query seguinte
  // filtra por ele (service-role bypassa RLS — o filtro é que isola o tenant).
  // Os grupos são só os DESTA campanha, já com o estado calculado no banco: o link
  // não recalcula lotado/enchendo em TS (spec §4).
  const reqUrl = new URL(req.url);
  // O `?cid=` é conferido junto da campanha: cadastro feito numa página-modelo já mandou o Lead, e este clique cala.
  const cid = human ? cidDaUrl(reqUrl) : null;
  const [[campaign, estados], doCid] = await Promise.all([
    link.campaign_group_id
      ? Promise.all([
          campaignsStore.getCampaignGroupById(link.tenant_id, link.campaign_group_id),
          listCampaignGroupStates(link.tenant_id, link.campaign_group_id),
        ])
      : ([null, []] as const),
    cid ? portaDoClique(link.tenant_id, cid) : null,
  ]);
  // Só cala o clique que o próprio cadastro abriu: o mesmo link, há pouco. Um `cid` repassado não vale para sempre.
  const cidRecente = Date.now() - Date.parse(doCid?.criadoEm ?? "") < CID_CALA_MS;
  const leadJaMandado = cidRecente && doCid?.porta === "pagina" && doCid.linkId === link.id;
  const groups = estados.map(toResolvableGroup);

  const entrada = campaign ? readEntrada(campaign.metadata) : ENTRADA_DEFAULTS;
  const integracoes = campaign ? readIntegracoes(campaign.metadata) : INTEGRACOES_DEFAULTS;
  const loja = campaign ? String(campaign.metadata?.loja ?? "") : "";
  const cookieName = campaign ? rememberCookieName(campaign.id) : null;
  const rememberedGroupId = cookieName ? readCookie(req.headers.get("cookie"), cookieName) : null;
  // Deriva o prefixo do cookie da URL real: quem clicou em /c/ tem o cookie
  // escopado a /c/, quem clicou em /r/ tem o escopado a /r/ — sem isso o
  // "grupo lembrado" nunca volta na visita seguinte (paths diferentes).
  const prefix = reqUrl.pathname.startsWith("/c/") ? "/c/" : "/r/";
  // Domínio do lojista só serve links: lá o cookie vale no host inteiro, e
  // `/<slug>`, `/r/<slug>` e `/c/<slug>` lembram o mesmo grupo — senão quem
  // abre duas formas do link entra em dois grupos. O nome já é por campanha.
  const cookiePath = isFirstPartyHost(host) ? `${prefix}${slug}` : "/";

  // Link que saiu num direct: ela clicou, mesmo que a campanha esteja cheia e ela só veja o aviso.
  const ref = human ? refDaUrl(reqUrl) : null;
  let marcacao: Promise<string | null> | undefined;
  const marcar = (r: string) => (marcacao ??= markClicked(link.tenant_id, r));
  if (ref) {
    after(() => marcar(ref).catch((e) => console.error(`[short-link] ${slug}: clique do direct não gravado`, e)));
  }

  const target = resolveClickTarget({ link, campaign, groups, entrada, rememberedGroupId });
  const visita = await visitando;
  visita?.registrar([eventoDaJornada(target, visita, req.url)], async () => {
    // A falha já vai para o log na marcação acima.
    const valor = ref ? await marcar(ref).catch(() => null) : null;
    return valor ? { chaves: [{ tipo: "instagram", valor }], via: "instagram" } : null;
  });
  if (target.kind === "blocked") {
    // Lotado/encerrada pode ir para a lista de espera; campanha não configurada
    // mostra a mensagem honesta (ver lotadoRedirect).
    const destino = lotadoRedirect(target.reason, entrada.lotado, reqUrl.origin);
    if (destino) return comCookies(Response.redirect(destinoComVisita(destino, host, visita), 302), visita);
    return comCookies(html(renderBlockedPage({ loja, title: "Grupo cheio", message: BLOCKED_MESSAGE[target.reason] }), 200), visita);
  }

  if (human) {
    // Duas gravações independentes: o contador (total) e o evento com data
    // (histórico). `allSettled` porque uma falhar não pode cancelar a outra.
    // `after()`: rodam DEPOIS da resposta — métrica nunca segura o visitante, e
    // falha aqui não muda o redirect (mas fica no log, não some).
    // O evento leva o cadastro que trouxe a pessoa (?cid= da MESMA loja, conferido
    // no banco) e o grupo escolhido: é o degrau "foi pro grupo" do funil de anúncios.
    after(async () => {
      const gravacoes = await Promise.allSettled([
        linksStore.incrementTrackedLinkClicks(link.id),
        linksStore.recordTrackedLinkClick(link, { captureId: doCid ? cid : null, whatsappGroupId: target.groupId ?? null }),
      ]);
      for (const g of gravacoes) {
        if (g.status === "rejected") console.error(`[short-link] ${slug}: clique não gravado`, g.reason);
      }
    });
  }

  const headers = new Headers();
  // Grupo lembrado: só gente real, só campanha, só quando a opção está ligada.
  if (human && cookieName && target.groupId && entrada.um_grupo_por_pessoa) {
    headers.append("set-cookie", rememberCookieHeader(cookieName, target.groupId, cookiePath, reqUrl.protocol === "https:"));
  }

  const deepLinkUrl = campaign && entrada.deep_link && isMobileUa(ua) ? whatsappDeepLink(target.url) : null;
  const pixelId = leadJaMandado ? undefined : pixelDaTela(integracoes, target.pixelId);
  // UM id por clique: o mesmo vai no fbq do HTML e no CAPI. É ele que faz a
  // Meta juntar navegador e servidor num Lead só, em vez de contar dois.
  const eventId = crypto.randomUUID();
  // Aviso ligado e sem "pode": a tela é a mesma, sem pixel, GA4 nem Google Ads, e nada vai ao CAPI. Sem tag, nem espera.
  const negado =
    (pixelId !== undefined || hasIntegracao(integracoes)) &&
    semPermissao(req, link.tenant_id, await (avisando ?? avisoDaLoja(link.tenant_id)), host);

  if (capiEnvio(integracoes, human) && !leadJaMandado && !negado) {
    // O pedido já não é nosso depois da resposta.
    const doPedido = { headers: new Headers(req.headers), url: req.url };
    // `after()`: roda DEPOIS da resposta sair. O visitante nunca espera a Meta, nem a leitura da permissão dela.
    after(() =>
      leadDoLink({
        tenantId: link.tenant_id,
        slug,
        navegador: visita?.visitante ?? null,
        noCookie: navegadorNoCookie(doPedido, link.tenant_id, host),
        podeNoCookie: (versao) => !semPermissao(doPedido, link.tenant_id, { versao }, host),
        cadastroId: cidRecente ? cid : null,
        pixelId: integracoes.meta.pixel_id,
        token: integracoes.meta.capi_token,
        payload: buildCapiPayload({
          eventName: integracoes.meta.evento,
          eventId,
          eventTimeMs: Date.now(),
          sourceUrl: urlSemRef(reqUrl),
          clientIp: firstForwardedIp(req.headers.get("x-forwarded-for")),
          userAgent: ua,
          fbclid: reqUrl.searchParams.get("fbclid"),
          fbp: readCookie(req.headers.get("cookie"), "_fbp"),
          campaignName: campaign?.name ?? "",
          groupId: target.groupId ?? null,
          testCode: integracoes.meta.test_code || undefined,
        }),
      }),
    );
  }

  if (pixelId || hasIntegracao(integracoes) || deepLinkUrl) {
    // Tela de entrada: dispara as tags e/ou tenta o app. Nonce da CSP desta
    // request, posto pelo middleware — sem ele os scripts inline morrem.
    headers.set("content-type", "text/html; charset=utf-8");
    const tela = new Response(
      renderEntryPage({
        loja,
        campaignName: campaign?.name ?? "",
        groupName: target.groupName ?? null,
        httpsUrl: destinoComVisita(target.url, host, visita),
        deepLinkUrl,
        nonce: req.headers.get("x-nonce"),
        pixelId: negado ? undefined : pixelId,
        evento: integracoes.meta.evento,
        eventId,
        ga4Id: (!negado && integracoes.ga4.id) || undefined,
        googleAds: !negado && integracoes.google_ads.id ? integracoes.google_ads : undefined,
        comGv: trazGv(reqUrl),
      }),
      { headers },
    );
    return comCookies(tela, visita);
  }
  headers.set("location", destinoComVisita(target.url, host, visita));
  return comCookies(new Response(null, { status: 302, headers }), visita);
}

/** Grupo com o nome, nunca o JID: os antigos levam o telefone de quem criou. */
function eventoDaJornada(target: ClickTarget, visita: VisitaDoServidor, pagina: string): EventoDoServidor {
  if (target.kind === "blocked") return { tipo: "pagina" };
  if (target.groupId) return { tipo: "grupo", rotulo: target.groupName };
  return { tipo: lerLink(target.url, { ...visita.enderecos, base: pagina, aqui: "", visitante: "", gv: "" })?.tipo ?? "clique" };
}

/** Por quanto tempo depois do cadastro o `cid` dele cala o Lead do link. */
const CID_CALA_MS = 24 * 3_600_000;

/** O cadastro do `?cid=`; null = não é desta loja, ou não deu para conferir (o clique segue como sem cid). */
async function portaDoClique(tenantId: string, cid: string): ReturnType<typeof portaDoCadastro> {
  try {
    return await portaDoCadastro(tenantId, cid);
  } catch (e) {
    console.warn(`[short-link/cid] conferência falhou: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/**
 * Caminho JSON legado (HUBFLOW_USE_SUPABASE=0, só emergência/dev local).
 * Mantido intacto de propósito — some junto com os stores de arquivo. As
 * configurações de entrada não existem aqui. Sempre serve como se fosse /r/:
 * o legado nunca teve conceito de comunidade, então não precisa do prefixo.
 */
async function legacyGet(req: Request, slug: string, ua: string, human: boolean): Promise<Response> {
  const url = new URL(req.url);
  const click = (target?: string): ClickEvent => ({
    slug,
    ts: new Date().toISOString(),
    utmSource: url.searchParams.get("utm_source") ?? undefined,
    utmCampaign: url.searchParams.get("utm_campaign") ?? undefined,
    ref: req.headers.get("referer") ?? undefined,
    ua,
    target,
  });

  const link = await getLink(slug);
  if (link) {
    if (link.clickCap) {
      const counts = await clickCounts();
      if ((counts[slug] ?? 0) >= link.clickCap) {
        return fullPage(BLOCKED_MESSAGE["cap-reached"]);
      }
    }
    if (human) await recordClick(click());
    if (link.pixelId && /^\d{5,20}$/.test(link.pixelId)) {
      return html(
        renderEntryPage({
          loja: "",
          campaignName: "",
          groupName: null,
          httpsUrl: link.destinationUrl,
          deepLinkUrl: null,
          nonce: req.headers.get("x-nonce"),
          pixelId: link.pixelId,
        }),
        200,
      );
    }
    return Response.redirect(link.destinationUrl, 302);
  }

  const campanha = await findCampanhaBySlug(slug);
  if (campanha) {
    if (!campanha.tenantId) return notFoundPage();
    const groups = await listLegacyGroups(campanha.tenantId);
    const target = legacyNextGroup(campanha.groupIds, groups);
    if (!target) return fullPage(BLOCKED_MESSAGE["all-full"]);
    if (human) await recordClick(click(target.whatsappGroupId));
    return Response.redirect(target.inviteUrl!, 302);
  }

  return notFoundPage();
}

function html(body: string, status: number): Response {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}

/** 404 amigável — quem clicou é cliente da loja, não deve ver erro cru. */
function notFoundPage(): Response {
  return html(renderBlockedPage({ loja: "", title: "Link não encontrado", message: "Este link não existe ou foi desativado." }), 404);
}

/** Página amigável de "grupo cheio" (200 p/ o visitante ver a mensagem, não um erro). */
function fullPage(message: string): Response {
  return html(renderBlockedPage({ loja: "", title: "Grupo cheio", message }), 200);
}
